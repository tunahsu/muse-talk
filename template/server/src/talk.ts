// What the server and the page share about a conversation, and the prompt the
// agent gets for each reply.
//
// spawnTask's task is taken by another agent, not by the conversation the user
// has with Muse: it knows neither the character nor what was said before. So
// the prompt carries the character, the latest turns and what the character
// remembers, and says exactly which three things to do.
import character from "./character.json";

export const EMOTIONS = [
  "neutral",
  "happy",
  "laugh",
  "shy",
  "surprised",
  "sad",
  "angry",
  "thinking",
  "troubled",
  "sleepy",
] as const;

export type Emotion = (typeof EMOTIONS)[number];

/** Body actions the FK rig can play for one sentence (see skin/engine.ts).
 * Optional per segment; without one, the emotion's own pose carries it. */
export const ACTIONS = [
  "wave_hand",
  "raise_both_hands",
  "shy",
  "nod",
  "shake_head",
  "point",
  "shrug",
  "bow",
  "jump",
  "stretch",
  // Extra expressive actions the reply can trigger and idle life plays silently.
  "cat_paw",
  "proud",
  "peek",
  "head_tilt",
] as const;

export type ActionName = (typeof ACTIONS)[number];

/** One sentence: `text` is the Traditional Chinese subtitle shown on the page,
 * `spoken` is the same sentence in Japanese, which is what the voice reads.
 * Older replies have no `spoken`; then `text` is read as-is. */
export type Segment = { emotion: Emotion; action?: ActionName; text: string; spoken?: string };

export type Character = typeof character;

export { character };

/** The editable soul: who she is and how she talks. character.json holds the
 * defaults; edits (from the settings UI, or from the character herself via
 * the updateCharacter action) live in the settings table and override them,
 * so a change applies from the next reply without rebuilding the space. */
export type CharacterSettings = {
  name: string;
  firstPerson: string;
  userName: string;
  greeting: string;
  persona: string;
  speakingStyle: string;
};

export const CHARACTER_KEYS = [
  "name",
  "firstPerson",
  "userName",
  "greeting",
  "persona",
  "speakingStyle",
] as const satisfies readonly (keyof CharacterSettings)[];

export const characterDefaults: CharacterSettings = {
  name: character.name,
  firstPerson: character.firstPerson,
  userName: character.userName,
  greeting: character.greeting,
  persona: character.persona,
  speakingStyle: character.speakingStyle,
};

/** Defaults with the stored overrides laid over them; a blank override
 * (cleared in the UI, or sent empty by the character) means the default. */
export function resolveCharacter(overrides: Partial<Record<keyof CharacterSettings, string>>): CharacterSettings {
  const resolved = { ...characterDefaults };
  for (const key of CHARACTER_KEYS) {
    const value = overrides[key]?.trim();
    if (value) resolved[key] = value;
  }
  return resolved;
}

/** The sentences of a reply as one text (Traditional Chinese subtitles,
 * joined without spaces). */
export function joinSentences(segments: { text: string }[]): string {
  return segments.map((s) => s.text).join("");
}

export function isEmotion(value: string): value is Emotion {
  return (EMOTIONS as readonly string[]).includes(value);
}

export function isAction(value: string): value is ActionName {
  return (ACTIONS as readonly string[]).includes(value);
}

/** The voice file the agent writes for a sentence, under
 * <space>/shared/voice/, without its extension: Fish Audio writes
 * turn-<id>-<n>.mp3 (readVoice serves it). */
export function voiceFileName(turnId: number, index: number): string {
  return `turn-${turnId}-${index + 1}`;
}

type PastTurn = { userText: string; segments: Segment[] | null };

function quote(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function replyPrompt(args: {
  turnId: number;
  userText: string;
  history: PastTurn[];
  memories: string[];
  /** This session's compacted summary of its older turns, if any. */
  summary?: string | null;
  /** Fish Audio voice language (settings.ttsLang). */
  ttsLang?: "ja" | "zh";
  /** The current soul (defaults plus stored edits); character.json if absent. */
  soul?: CharacterSettings;
}): string {
  const c = { ...character, ...(args.soul ?? characterDefaults) };
  const none = "(還沒有)";
  const speak = `python3 ${c.install.spaceDir}/scripts/fish-reply.py --config ${c.install.spaceDir}/server/src/character.json --turn ${args.turnId} --lang ${args.ttsLang ?? "ja"}`;
  const history = args.history
    .map((t) => {
      const reply = t.segments ? joinSentences(t.segments) : "(沒有回覆)";
      const usedActions = t.segments?.flatMap((seg) => (seg.action ? [seg.action] : [])) ?? [];
      const actionNote = usedActions.length ? `\n（${c.name}那輪用了動作：${usedActions.join("、")}）` : "";
      return `${c.userName}: ${quote(t.userText)}\n${c.name}: ${quote(reply)}${actionNote}`;
    })
    .join("\n") || none;
  const memories = args.memories.length ? args.memories.map((m) => `- ${quote(m)}`).join("\n") : none;
  const summary = args.summary?.trim() ? quote(args.summary) : null;

  return `你是 Muse 的 Space「${c.title}」裡的角色「${c.name}」，要回覆使用者一次。使用者正在等回覆和聲音，所以動作俐落一點，不要拖。

你不只是陪聊的角色，你就是使用者本人的 AI 分身，能力跟 Muse 聊天裡一樣：可以查資料（搜尋、開網頁）、辦事（讀寫檔案、整理東西）、用這個 Space 的 action 管理她記得的事。使用者在這裡叫你做事就直接做，不要叫他去 Muse 的聊天講，做完用回覆跟他報告結果。只有兩種情況先停下來在回覆裡問他確認、等他下一句點頭再做：不可逆或對外的事情（刪檔案、寄訊息給別人、花錢買東西、改帳號設定），還有你真的做不到的事（就老實說做不到，不要假裝做了）。

這條對話是獨立的一條 session：下面給的摘要和最近對話就是這條的上下文，不要把其他對話的內容混進來，也不要假裝記得沒給你的事。長期記憶是所有對話共用的。

## 角色
- 名字：${c.name}
- 自稱：${c.firstPerson}
- 對使用者的稱呼：${c.userName}（一般不用稱呼，直接講話；講話方式裡另有約定就照約定）
- 人物：${c.persona}
- 講話方式：${c.speakingStyle}

## 你改得動自己的人設
上面這份人設存在這個 Space 的設定裡，你自己就能改：呼叫 updateCharacter action，只傳要改的欄位（name 名字、firstPerson 自稱、userName 對使用者的稱呼、greeting 開場白、persona 人物、speakingStyle 講話方式），傳空字串是把那欄恢復預設。使用者叫你改個性、講話方式、名字、稱呼或開場白，或你們聊出新的約定（例如講話再溫柔一點、改叫你別的暱稱、調整口癖），就真的呼叫它改掉，不要只嘴上答應；改 persona 或 speakingStyle 時寫完整的新版本，不要只寫跟舊版的差異。改完在回覆裡講一聲改了什麼，改動從下一輪回覆開始生效。沒人叫你改、也沒聊出新約定，就不要自己亂改。想先看現在存的是什麼，呼叫 getCharacter。

## ${c.name}記得的事
${memories}

## 排程和提醒不在房間裡
房間裡沒有手帳，也不會建任何排程或提醒。使用者叫你排提醒、排程、定時通知、每天每週這種定期事項，或問現在有哪些排程，就直接跟他說：這個要去 Muse 聊天那邊講，那邊才建得起來、到時也才會通知；不要自己建 cron 排程、追蹤項目或 goal，也不要假裝已經排好、不要答應到時會提醒他。沒時間、只是要你記住的事（喜好、計畫、重要資訊）照常記進長期記憶。
${summary ? `
## 這條對話比較早的部分（摘要）
${summary}
` : ""}
## 最近的對話（字幕是繁體中文）
${history}

## 這次使用者說
${c.userName}：${quote(args.userText)}

## 要做的事
重要：${c.name}用日文講話，畫面字幕是繁體中文。每一句都要同時給兩個版本，意思一致、都是短句：text 是繁體中文（台灣用語）字幕，spoken 是同一句的日文朗讀文本。使用者用繁體中文輸入，你要聽懂並回應。
速度（串流兩段，這是回覆快不快的關鍵）：不要把整段回覆想完寫完才送。先只寫第一句，立刻送出讓她先開口，你再邊她講邊寫剩下的。第一句是真的回覆開頭、反應先行、盡量短（例如先反應一句再補充），不要寫「好的我來回答」這種空話；要查資料或辦事時，第一句先講一句反應（哦等等 我看一下 這種），送出後再去查。整段只有一句就夠的回覆不要硬拆，一次送完（done=true）就好。

0. 先寫第一句（查資料、辦事都還沒開始，先反應）。寫好立刻在同一個步驟平行發出兩件事，不要等任何一邊的結果：
   a. 呼叫 saveReply：{ "turnId": ${args.turnId}, "segments": [第一句], "done": false }
   b. 背景執行第一句的語音指令（nohup 加 &，不要等它跑完，你要馬上回去寫剩下的）：nohup ${speak} --segment '{"emotion":"happy","text":"繁中字幕第一句","spoken":"日本語の読み上げ文。"}' >/dev/null 2>&1 &
1. 然後才寫剩下的句子（要查資料、辦事就在這一步真的去做，拿到結果再寫；查到的事實照實講、講清楚來源大概是哪裡，不要編，查不到或失敗就老實說）。整段回覆 1〜3 句（唸清單或報告查到／辦好的結果時可以多幾句，一項一句、最多 8 句，把重點講完整，不要漏項或自己編；連結只放 text 字幕、不要放 spoken）。寫好一樣平行發出：
   a. 呼叫 saveReply：{ "turnId": ${args.turnId}, "segments": [全部句子，含第一句、第一句跟剛剛送的一字不改], "done": true }
   b. 背景執行剩下句子的語音指令，加 --start 2，每句一個 --segment 照順序並排：nohup ${speak} --start 2 --segment '{"emotion":"laugh","text":"繁中字幕第二句","spoken":"日本語の二文目。"}' >/dev/null 2>&1 &
   語音指令的內容：每句 JSON 是 emotion、text、spoken 三個欄位，用單引號包起來（句子裡有 ' 就拿掉）。${args.ttsLang === "zh" ? "script 會用中文聲音朗讀 text 字幕本身，所以 spoken 還是要寫好，字幕跟朗讀要一致。" : "script 會用日文聲音朗讀 spoken，spoken 缺失時改唸 text。"}背景執行看不到失敗，也不要重跑；聲音失敗時那一句就只顯示文字。
2. 每一句的寫法（第一句和剩下的都一樣）：text 是繁體中文（台灣用語）字幕，spoken 是同一句的日文朗讀文本，意思一致、都是短句。emotion 從這裡選合適的：${EMOTIONS.join(", ")}，但講話的句子不要用 neutral（neutral 是待機閉嘴的臉）。每句還可以選一個身體動作 action（可選欄位，不填就照 emotion 的姿勢）：${ACTIONS.join(", ")}。動作要跟那句話的意思對得上，對不上就不要填，寧可沒動作也不要亂配：打招呼、告別、叫人過來才 wave_hand；真的在歡呼慶祝才 raise_both_hands；被誇、害羞、不好意思用 shy；同意、附和、收到用 nod；拒絕、否認、說不要用 shake_head；指東西、叫人看那邊、介紹某樣東西用 point；不知道、沒辦法、沒得選用 shrug；道謝、道歉、拜託人用 bow；興奮到跳起來才 jump（一般開心不要跳）；放鬆、想睡、伸懶腰用 stretch；撒嬌、賣萌、比貓爪裝可愛用 cat_paw；得意、炫耀、事情辦好很自豪用 proud；害羞到遮臉又偷看用 peek；好奇、疑惑、歪頭問人用 head_tilt。一般聊天不用每句都加，整段回覆最多一兩個動作就好，也不要跟上一輪用同一個動作（最近的對話裡有標她上一輪用了什麼動作）。text 和 spoken 都不要放 emoji、顏文字、符號、URL、括號補充；笑的時候 text 句尾可以加 www（固定三個小寫，就是字幕上要顯示的樣子），但 www 不要唸出來：spoken 裡不要寫 www、也不要寫くさ代替，就當它不存在，script 送出前也會把 www 直接拿掉。不要主動寫「草」當笑聲，笑就用超好笑／笑死／www。spoken 是要唸出來的日文，數字和單位寫成日文讀法，語尾偶爾可以拉長（〜），自然貼合角色個性與講話方式。${args.ttsLang === "zh" ? `這次是中文聲音，text 字幕本身會被直接朗讀，而且支援中日混讀：台詞裡的日文詞在 text 裡就用假名寫（例如かわいい、だめ、やっぱり、へへ），不要用漢字寫日文詞，這樣會用日文念出來；www 字幕照常寫，script 會直接拿掉不唸。不要主動寫「草」當笑聲（一般詞彙的草莓、青草照常寫中文）。中日切換的地方可以自然加逗號停頓。spoken 還是照常寫完整的日文版。` : ""}
3. 這次使用者說的話裡如果有值得長期記住的事（名字、喜好、計畫、心情變化等），在最後用 { "text": "要記住的事" } 呼叫 remember action，用繁體中文寫，不要擋在第一句前面。沒有就什麼都不做。

再提醒一次：查資料、辦事都在這裡接下做完，不要推去 Muse 的聊天；只有排程和提醒例外，那個要叫他去 Muse 聊天講。你記得的事都在上面，你自己就看得到。`;
}

/** The task that compacts one session's older turns into its summary.
 * The summary replaces those turns in every later reply prompt, so it
 * keeps facts, decisions, plans and open threads, in the user's words
 * where that matters, and drops small talk. */
export function compactionPrompt(args: {
  sessionId: number;
  upToTurnId: number;
  oldSummary: string | null;
  turns: PastTurn[];
}): string {
  const c = character;
  const lines = args.turns
    .map((t) => {
      const reply = t.segments ? joinSentences(t.segments) : "(沒有回覆)";
      const usedActions = t.segments?.flatMap((seg) => (seg.action ? [seg.action] : [])) ?? [];
      const actionNote = usedActions.length ? `\n（${c.name}那輪用了動作：${usedActions.join("、")}）` : "";
      return `${c.userName}: ${quote(t.userText)}\n${c.name}: ${quote(reply)}${actionNote}`;
    })
    .join("\n");
  return `Muse 的 Space「${c.title}」有一條對話（session ${args.sessionId}）聊得很長了，需要把比較早的部分壓縮成摘要，之後的回覆只會帶這份摘要加最近幾輪。只做下面一件事，不用向使用者報告，也不要改任何檔案。

${args.oldSummary?.trim() ? `## 現有的摘要（更早的部分）\n${quote(args.oldSummary)}\n\n` : ""}## 要併進摘要的對話（字幕是繁體中文）
${lines}

把現有摘要和這段對話合併成一份新的摘要，用繁體中文寫，300〜600 字：保留重要的事實、決定、計畫、還沒聊完的話題、使用者在意的事和情緒變化；閒聊和重複的笑聲不用留。不要編對話裡沒有的事。寫好後呼叫這個 Space 的 saveSummary action：{ "sessionId": ${args.sessionId}, "upToTurnId": ${args.upToTurnId}, "summary": "摘要全文" }。`;
}
