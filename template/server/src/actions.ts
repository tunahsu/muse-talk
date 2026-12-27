// muse-talk: server actions.
//
// The page sends what the user said (talk). Muse's agent answers in a task:
// it sends the sentences with an emotion each (saveReply), speaks them with
// irodori-cpu in its own VM into <space>/shared/voice/turn-<id>-<n>.wav, and
// keeps what is worth remembering (remember). The page polls the turn, reads
// each sentence's voice through readVoice as it lands, and falls back to
// chibi-tts (chibiSpeak) for a sentence whose voice does not come in time.
//
// Actions the agent calls (saveReply, remember, voiceReady, saveSummary)
// must not call ctx.invalidateQueries(): the host would reload the page as
// each reply lands. The page polls instead.
//
// Conversations are sessions: each keeps its own turns and a rolling
// summary of its older turns. A reply prompt carries that session's
// summary plus its latest turns — never another session's — while
// memories are shared across sessions. Once a session's uncompacted tail
// passes COMPACT_AFTER turns, a second task compacts the older part into
// the summary (saveSummary).
//
// There is no journal and the room creates no schedules or reminders:
// scheduling belongs to the Muse chat, and the reply prompt says so.
//
// The soul (name, persona, speaking style, ...) defaults to character.json
// and is editable: the settings UI and the character herself (updateCharacter,
// when the user asks her to change) write overrides into the settings table,
// and each reply prompt carries the resolved current version.
import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { contracts } from "@space/privileged";
import * as schema from "./schema";
import {
  CHARACTER_KEYS,
  character,
  characterDefaults,
  compactionPrompt,
  EMOTIONS,
  hasVoice,
  isEmotion,
  replyPrompt,
  resolveCharacter,
  warmPrompt,
  type CharacterSettings,
  type Segment,
} from "./talk";

const HISTORY_TURNS = 10;
const MEMORY_LIMIT = 40;
// Compact when more than this many replied turns sit past the summary;
// the latest HISTORY_TURNS always stay verbatim.
const COMPACT_AFTER = 24;
// One compaction per session at a time; a stale guard expires after this.
const COMPACT_GUARD_MS = 15 * 60_000;
const NEW_SESSION_TITLE = "新的對話";
// Muse's VM restarts now and then (twice in an hour, once), and irodori-cpu serve with it.
const WARM_AFTER_MS = 10 * 60_000;

const segmentSchema = z.object({ emotion: z.string(), text: z.string(), spoken: z.string().optional() });
const turnSchema = z.object({
  id: z.number(),
  sessionId: z.number(),
  userText: z.string(),
  createdAt: z.string(),
  dispatched: z.boolean(),
  segments: z.array(segmentSchema).nullable(),
  repliedAt: z.string().nullable(),
  error: z.string().nullable(),
});
const sessionSchema = z.object({
  id: z.number(),
  title: z.string(),
  summary: z.string().nullable(),
  turnCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
type TurnRow = typeof schema.turns.$inferSelect;
type SessionRow = typeof schema.sessions.$inferSelect;

/** The editable soul, as the page and the character see it. Edits live in
 * the settings table under char:<field>; character.json is the default. */
const characterSchema = z.object({
  name: z.string(),
  firstPerson: z.string(),
  userName: z.string(),
  greeting: z.string(),
  persona: z.string(),
  speakingStyle: z.string(),
});

function soulFromSettings(rows: { key: string; value: string }[]): CharacterSettings {
  const overrides: Partial<Record<keyof CharacterSettings, string>> = {};
  for (const row of rows) {
    if (!row.key.startsWith("char:")) continue;
    const field = row.key.slice("char:".length) as keyof CharacterSettings;
    if ((CHARACTER_KEYS as readonly string[]).includes(field)) overrides[field] = row.value;
  }
  return resolveCharacter(overrides);
}

async function loadSoul(ctx: Ctx): Promise<CharacterSettings> {
  const db = ctx.db<typeof schema>();
  return soulFromSettings(await db.select().from(schema.settings));
}

function parseSegments(json: string | null): Segment[] | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as Segment[];
  } catch {
    return null;
  }
}

function toTurn(row: TurnRow) {
  return {
    id: row.id,
    sessionId: row.sessionId,
    userText: row.userText,
    createdAt: row.createdAt.toISOString(),
    dispatched: row.dispatched === 1,
    segments: parseSegments(row.segments),
    repliedAt: row.repliedAt ? row.repliedAt.toISOString() : null,
    error: row.error,
  };
}

function toSession(row: SessionRow, turnCount: number) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    turnCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Every session, most recently active first, with its turn count.
 * Guarantees at least one session exists. */
async function listSessions(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  let rows = await db.select().from(schema.sessions).orderBy(desc(schema.sessions.updatedAt), desc(schema.sessions.id));
  if (rows.length === 0) {
    const now = new Date();
    const [created] = await db
      .insert(schema.sessions)
      .values({ title: NEW_SESSION_TITLE, createdAt: now, updatedAt: now })
      .returning();
    if (created) rows = [created];
  }
  const counts = new Map<number, number>();
  for (const t of await db.select({ sessionId: schema.turns.sessionId }).from(schema.turns)) {
    counts.set(t.sessionId, (counts.get(t.sessionId) ?? 0) + 1);
  }
  return rows.map((r) => toSession(r, counts.get(r.id) ?? 0));
}

/** Sentences as the page will show and speak them: known emotions, no empty text.
 * `text` is the Traditional Chinese subtitle, `spoken` the Japanese that is read
 * aloud. A speaking sentence never uses neutral (the idle, closed-mouth face),
 * so neutral or an unknown emotion becomes happy. */
function normalize(segments: { emotion: string; text: string; spoken?: string }[]): Segment[] {
  return segments
    .map((s) => {
      const spoken = s.spoken?.trim();
      return {
        emotion: isEmotion(s.emotion) && s.emotion !== "neutral" ? s.emotion : "happy",
        text: s.text.trim(),
        ...(spoken ? { spoken } : {}),
      };
    })
    .filter((s) => s.text.length > 0) as Segment[];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const Actions = {
  getState: defineAction({
    description: "對話列表、目前這條對話的最近紀錄、設定、目前的人設。",
    request: z.object({ sessionId: z.number().int().optional() }),
    response: z.object({
      sessions: z.array(sessionSchema),
      sessionId: z.number(),
      turns: z.array(turnSchema),
      settings: z.record(z.string(), z.string()),
      character: characterSchema,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const sessions = await listSessions(ctx);
      const active = sessions.find((s) => s.id === args.sessionId) ?? sessions[0];
      if (!active) throw new Error("對話讀不到");
      const rows = await db
        .select()
        .from(schema.turns)
        .where(eq(schema.turns.sessionId, active.id))
        .orderBy(desc(schema.turns.id))
        .limit(60);
      const settings = await db.select().from(schema.settings);
      return {
        sessions,
        sessionId: active.id,
        turns: rows.reverse().map(toTurn),
        settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
        character: soulFromSettings(settings),
      };
    },
  }),

  createSession: defineAction({
    description: "開一條新的對話（獨立的 session，記憶共用）。",
    request: z.object({ title: z.string().trim().min(1).max(40).optional() }),
    response: z.object({ session: sessionSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const [row] = await db
        .insert(schema.sessions)
        .values({ title: args.title ?? NEW_SESSION_TITLE, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new Error("新對話開不起來");
      return { session: toSession(row, 0) };
    },
  }),

  renameSession: defineAction({
    description: "幫一條對話改名。",
    request: z.object({ id: z.number().int(), title: z.string().trim().min(1).max(40) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.sessions).set({ title: args.title }).where(eq(schema.sessions.id, args.id));
      return { ok: true };
    },
  }),

  deleteSession: defineAction({
    description: "刪掉一條對話和它的紀錄（記憶不受影響）。",
    request: z.object({ id: z.number().int() }),
    response: z.object({ sessions: z.array(sessionSchema), sessionId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.turns).where(eq(schema.turns.sessionId, args.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.id, args.id));
      await db.delete(schema.settings).where(eq(schema.settings.key, `compacting:${args.id}`));
      const sessions = await listSessions(ctx);
      return { sessions, sessionId: sessions[0]?.id ?? 0 };
    },
  }),

  saveSummary: defineAction({
    description: "Muse 的 agent 把一條對話比較早的部分壓縮成摘要後傳回來存。",
    request: z.object({
      sessionId: z.number().int(),
      upToTurnId: z.number().int(),
      summary: z.string().trim().min(1).max(4000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [session] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, args.sessionId)).limit(1);
      if (!session) return { ok: false };
      // Never move the summary backwards over turns it already covers.
      if (args.upToTurnId > session.summaryUpToTurnId) {
        await db
          .update(schema.sessions)
          .set({ summary: args.summary, summaryUpToTurnId: args.upToTurnId })
          .where(eq(schema.sessions.id, args.sessionId));
      }
      await db.delete(schema.settings).where(eq(schema.settings.key, `compacting:${args.sessionId}`));
      return { ok: true };
    },
  }),

  talk: defineAction({
    description: "在目前這條對話裡送一句話，Muse 的 agent 會回覆（也能查資料、辦事；排程提醒不在房間裡建，會叫使用者去 Muse 聊天講），回覆用 saveReply 傳回。",
    request: z.object({ text: z.string().trim().min(1).max(500), sessionId: z.number().int().optional() }),
    response: z.object({ turn: turnSchema, session: sessionSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const sessions = await listSessions(ctx);
      const active = sessions.find((s) => s.id === args.sessionId) ?? sessions[0];
      if (!active) throw new Error("對話讀不到");
      const [sessionRow] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, active.id)).limit(1);
      if (!sessionRow) throw new Error("對話讀不到");
      // Only this session's turns: its summary covers the older part, the
      // latest turns go verbatim. Other sessions never enter the prompt.
      const history = await db
        .select()
        .from(schema.turns)
        .where(eq(schema.turns.sessionId, active.id))
        .orderBy(desc(schema.turns.id))
        .limit(HISTORY_TURNS);
      const memories = await db.select().from(schema.memories).orderBy(asc(schema.memories.id)).limit(MEMORY_LIMIT);
      const settings = await db.select().from(schema.settings);
      const ttsEngine = settings.find((s) => s.key === "ttsEngine")?.value === "cloud" ? "cloud" : "local";
      const ttsLang = settings.find((s) => s.key === "ttsLang")?.value === "zh" ? "zh" : "ja";
      const [row] = await db
        .insert(schema.turns)
        .values({ sessionId: active.id, userText: args.text, createdAt: new Date() })
        .returning();
      if (!row) throw new Error("訊息存不起來");
      // A fresh session takes its title from the first thing said in it.
      const title =
        sessionRow.title === NEW_SESSION_TITLE && active.turnCount === 0
          ? args.text.replace(/\s+/g, " ").slice(0, 18)
          : sessionRow.title;
      const now = new Date();
      await db
        .update(schema.sessions)
        .set({ title, updatedAt: now })
        .where(eq(schema.sessions.id, active.id));
      const prompt = replyPrompt({
        turnId: row.id,
        userText: args.text,
        history: history.reverse().map((t) => ({ userText: t.userText, segments: parseSegments(t.segments) })),
        memories: memories.map((m) => m.text),
        summary: sessionRow.summary,
        ttsEngine,
        ttsLang,
        soul: soulFromSettings(settings),
      });
      let dispatched = false;
      let error: string | null = null;
      try {
        const result = await ctx.agent.spawnTask(prompt, { expectsAction: "saveReply", allowParallel: true });
        dispatched = result.ok;
        if (!result.ok) error = "spawnTask";
      } catch (e) {
        error = errorText(e);
      }
      const [updated] = await db
        .update(schema.turns)
        .set({ dispatched: dispatched ? 1 : 0, error })
        .where(eq(schema.turns.id, row.id))
        .returning();
      // Context management: once this session's uncompacted tail grows
      // past the threshold, a parallel task folds the older part into
      // the session summary, leaving the latest turns verbatim.
      try {
        const guardKey = `compacting:${active.id}`;
        const guardAt = Number(settings.find((s) => s.key === guardKey)?.value ?? 0);
        if (Date.now() - guardAt > COMPACT_GUARD_MS) {
          const tail = await db
            .select()
            .from(schema.turns)
            .where(and(eq(schema.turns.sessionId, active.id), gt(schema.turns.id, sessionRow.summaryUpToTurnId)))
            .orderBy(asc(schema.turns.id));
          const replied = tail.filter((t) => t.segments);
          if (replied.length > COMPACT_AFTER) {
            const fold = replied.slice(0, replied.length - HISTORY_TURNS);
            const lastFold = fold.at(-1);
            if (lastFold) {
              const value = String(Date.now());
              await db
                .insert(schema.settings)
                .values({ key: guardKey, value })
                .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
              await ctx.agent.spawnTask(
                compactionPrompt({
                  sessionId: active.id,
                  upToTurnId: lastFold.id,
                  oldSummary: sessionRow.summary,
                  turns: fold.map((t) => ({ userText: t.userText, segments: parseSegments(t.segments) })),
                }),
                { expectsAction: "saveSummary", allowParallel: true },
              );
            }
          }
        }
      } catch {
        // Compaction is housekeeping; the reply above is what matters.
      }
      return {
        turn: toTurn(updated ?? row),
        session: { ...active, title, turnCount: active.turnCount + 1, updatedAt: now.toISOString() },
      };
    },
  }),

  warmVoice: defineAction({
    description: "ページを開いたときに、しばらく話していなければ、声の準備(speak-reply.py --setup)を Muse に頼む。",
    request: z.object({}),
    response: z.object({ started: z.boolean() }),
    async handler(ctx) {
      if (!hasVoice) return { started: false };
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.settings);
      const saved = new Map<string, string>(rows.map((r) => [r.key, r.value]));
      if (saved.get("voice") === "off") return { started: false };
      // The cloud voice needs no local server warmed up.
      if (saved.get("ttsEngine") === "cloud") return { started: false };
      const [last] = await db.select().from(schema.turns).orderBy(desc(schema.turns.id)).limit(1);
      const usedAt = Math.max(last ? last.createdAt.getTime() : 0, Number(saved.get("warmedAt") ?? 0));
      if (Date.now() - usedAt < WARM_AFTER_MS) return { started: false };
      // Written before the task starts, so that opening the page twice asks once.
      const value = String(Date.now());
      await db
        .insert(schema.settings)
        .values({ key: "warmedAt", value })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      const result = await ctx.agent.spawnTask(warmPrompt(), { expectsAction: "voiceReady", allowParallel: true });
      return { started: result.ok };
    },
  }),

  voiceReady: defineAction({
    description: "Muse のエージェントが、声の準備が終わったことを知らせる。",
    request: z.object({ ok: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler() {
      // The page reads the voice's state from shared/voice/status.json; this
      // only gives the task an action to end with.
      return { ok: true };
    },
  }),

  saveReply: defineAction({
    description: `Muse 的 agent 傳回${character.name}回覆的 action。segments 每句一個 { emotion, text, spoken }：text 是繁體中文字幕，spoken 是同一句的日文朗讀文本。emotion 是 ${EMOTIONS.join(", ")} 之一，講話的句子不要用 neutral。`,
    request: z.object({
      turnId: z.number().int(),
      segments: z.array(segmentSchema).min(1).max(8),
    }),
    response: z.object({ ok: z.boolean(), segments: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const segments = normalize(args.segments);
      if (segments.length === 0) throw new Error("segments 裡沒有句子");
      await db
        .update(schema.turns)
        .set({ segments: JSON.stringify(segments), repliedAt: new Date(), error: null })
        .where(eq(schema.turns.id, args.turnId));
      return { ok: true, segments: segments.length };
    },
  }),

  getTurn: defineAction({
    description: "1つのやりとりの今の状態を返す(ページが返事を待つあいだに呼ぶ)。",
    request: z.object({ turnId: z.number().int() }),
    response: z.object({ turn: turnSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.turns).where(eq(schema.turns.id, args.turnId)).limit(1);
      return { turn: row ? toTurn(row) : null };
    },
  }),

  remember: defineAction({
    description: `${character.name}がユーザーについて覚えておくことを1つ足す。Muse のエージェントが呼ぶ。`,
    request: z.object({ text: z.string().trim().min(1).max(300) }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.insert(schema.memories).values({ text: args.text, createdAt: new Date() }).returning();
      return { id: row?.id ?? 0 };
    },
  }),

  listMemories: defineAction({
    description: `${character.name}が覚えていることの一覧。`,
    request: z.object({}),
    response: z.object({ memories: z.array(z.object({ id: z.number(), text: z.string(), createdAt: z.string() })) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.memories).orderBy(desc(schema.memories.id));
      return { memories: rows.map((r) => ({ id: r.id, text: r.text, createdAt: r.createdAt.toISOString() })) };
    },
  }),

  forget: defineAction({
    description: "覚えていることを1つ消す。",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.memories).where(eq(schema.memories.id, args.id));
      return { ok: true };
    },
  }),

  clearHistory: defineAction({
    description: "清掉目前這條對話的紀錄和摘要（其他對話、記憶都留著）。",
    request: z.object({ sessionId: z.number().int().optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const sessions = await listSessions(ctx);
      const active = sessions.find((s) => s.id === args.sessionId) ?? sessions[0];
      if (!active) return { ok: false };
      await db.delete(schema.turns).where(eq(schema.turns.sessionId, active.id));
      await db
        .update(schema.sessions)
        .set({ summary: null, summaryUpToTurnId: 0, updatedAt: new Date() })
        .where(eq(schema.sessions.id, active.id));
      return { ok: true };
    },
  }),

  setSetting: defineAction({
    description: "設定を1つ保存する。",
    request: z.object({ key: z.enum(["voice", "ttsEngine", "ttsLang", "idle"]), value: z.string().max(20) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.settings)
        .values({ key: args.key, value: args.value })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: args.value } });
      return { ok: true };
    },
  }),

  getCharacter: defineAction({
    description: `${character.name}目前的人設（靈魂）：名字、自稱、對使用者的稱呼、開場白、人物、講話方式，外加設定檔的預設值。改之前先看現在存的是什麼。`,
    request: z.object({}),
    response: z.object({ character: characterSchema, defaults: characterSchema }),
    async handler(ctx) {
      return { character: await loadSoul(ctx), defaults: characterDefaults };
    },
  }),

  updateCharacter: defineAction({
    description: `改${character.name}自己的人設（靈魂），只傳要改的欄位：name 名字、firstPerson 自稱、userName 對使用者的稱呼、greeting 開場白、persona 人物、speakingStyle 講話方式。persona 和 speakingStyle 要寫完整的新版本，不要只寫差異；傳空字串是把那欄恢復預設。改完下一輪回覆就照新的人設講。使用者在設定 UI 裡改的也是同一份。`,
    request: z.object({
      name: z.string().max(20).optional(),
      firstPerson: z.string().max(10).optional(),
      userName: z.string().max(20).optional(),
      greeting: z.string().max(120).optional(),
      persona: z.string().max(2000).optional(),
      speakingStyle: z.string().max(2000).optional(),
    }),
    response: z.object({ character: characterSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      for (const field of CHARACTER_KEYS) {
        const raw = args[field];
        if (raw === undefined) continue;
        const key = `char:${field}`;
        const value = raw.trim();
        if (!value) {
          await db.delete(schema.settings).where(eq(schema.settings.key, key));
        } else {
          await db
            .insert(schema.settings)
            .values({ key, value })
            .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
        }
      }
      return { character: await loadSoul(ctx) };
    },
  }),

  requestPresetVoices: defineAction({
    description: "預設台詞（被點、被拖、待機時講的短句）在雲端模式下請 agent 用 Fish 合成並快取；本地模式台詞已內建，不用合成。",
    request: z.object({
      lines: z
        .array(
          z.object({
            key: z.string().regex(/^[a-z0-9-]+$/).max(30),
            emotion: z.string().max(20),
            text: z.string().trim().min(1).max(80),
            spoken: z.string().trim().min(1).max(120),
          }),
        )
        .min(1)
        .max(8),
    }),
    response: z.object({ started: z.boolean(), engine: z.enum(["local", "cloud"]), lang: z.enum(["ja", "zh"]) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const settings = await db.select().from(schema.settings);
      const engine: "local" | "cloud" = settings.find((s) => s.key === "ttsEngine")?.value === "cloud" ? "cloud" : "local";
      const lang: "ja" | "zh" = settings.find((s) => s.key === "ttsLang")?.value === "zh" ? "zh" : "ja";
      if (engine === "local") return { started: false, engine, lang };
      const commands = args.lines
        .map((l) => {
          const segment = JSON.stringify({ emotion: l.emotion, text: l.text, spoken: l.spoken }).replace(/'/g, "");
          return `python3 ${character.install.spaceDir}/scripts/preset-voice.py --config ${character.install.spaceDir}/server/src/character.json --lang ${lang} --key ${l.key} --segment '${segment}'`;
        })
        .join("\n");
      const prompt = `Muse 的 Space「${character.title}」需要預設台詞的雲端聲音。只做下面兩件事，不用向使用者報告，也不要改任何檔案內容。

1. 依序執行這些指令（已經合成過的台詞 script 會自己跳過；某一句失敗就繼續下一句，不要重跑）：
${commands}
2. 用 { "ok": true } 呼叫這個 Space 的 voiceReady action；全部失敗時用 { "ok": false }。`;
      const result = await ctx.agent.spawnTask(prompt, { expectsAction: "voiceReady", allowParallel: true });
      return { started: result.ok, engine, lang };
    },
  }),

  readVoice: defineAction({
    description: "エージェントが作った1文の声を読む（本地 .wav／雲端 .mp3）。まだなければ found=false と、声の準備の状態を返す。",
    request: z.object({ name: z.string().regex(/^(turn-\d+-\d+|preset-(ja|zh)-[a-z0-9-]+)$/) }),
    response: z.object({
      found: z.boolean(),
      audio: z.string(),
      format: z.enum(["wav", "mp3"]).nullable(),
      status: z.string().nullable(),
    }),
    privileged: [contracts.readVoice],
    async handler(ctx, args) {
      return ctx.executePrivileged(contracts.readVoice, { name: args.name });
    },
  }),

  chibiSpeak: defineAction({
    description: "用備用聲音（chibi-tts）唸一句日文（spoken）。",
    request: z.object({ text: z.string().trim().min(1).max(400) }),
    response: z.object({
      ok: z.boolean(),
      audio: z.string(),
      sampleRate: z.number(),
      error: z.string().nullable(),
      ms: z.number(),
    }),
    privileged: [contracts.chibiSpeak],
    async handler(ctx, args) {
      // Same reading fix as the other voices: www is not read at all;
      // only a 草 written as its own word is read くさ, and her
      // example teasing word 雜魚～ is read ざこ〜. A sentence that was
      // only www becomes a pause so the spare voice still answers.
      const text =
        args.text
          .replace(/(?<![A-Za-z])[wｗ]+(?![A-Za-z]|\.[A-Za-z])/gi, "")
          .replace(/(?<![㐀-鿿])草+(?![㐀-鿿])/g, "くさ")
          .replace(/(?:雜魚|雑魚)[〜～~]?/g, "ざこ〜")
          .replace(/\s+/g, " ")
          .replace(/^[\s、,，]+|[\s、,，]+$/g, "") || "…";
      return ctx.executePrivileged(contracts.chibiSpeak, { text, voice: character.voice.chibi.voice });
    },
  }),

} satisfies ActionsModule;
