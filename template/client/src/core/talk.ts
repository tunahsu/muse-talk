// The conversation, as the skin sees it: one store that sends what the user
// says, waits for the character's reply, and says it sentence by sentence with
// the face following each sentence's emotion.
//
// The skin reads the state with useTalk() and calls the methods of `talk`.
import { useSyncExternalStore } from "react";
import { api } from "../api";
import {
  characterDefaults,
  EMOTIONS,
  type ActionName,
  type CharacterSettings,
  type Emotion,
  type Segment,
} from "../../../server/src/talk";
import { audioLevel, audioProgress, audioReady, playBuffer, stopAudio, unlockAudio } from "./audio";
import { text as words, withReason } from "./text";
import { PRESET_LINES, presetBuffer, warmPresetVoices, type GestureName, type PresetLine } from "./preset";
import { prefetchVoice, replyVoice, sleep, type TtsLang, type Voice, type VoiceSource } from "./voice";

export type { GestureName, PresetLine };

export { audioLevel, audioProgress, EMOTIONS };
export type { ActionName, CharacterSettings, Emotion, Segment, TtsLang, VoiceSource };

export type Turn = {
  id: number;
  sessionId: number;
  userText: string;
  createdAt: string;
  dispatched: boolean;
  segments: Segment[] | null;
  repliedAt: string | null;
  error: string | null;
};

/** One conversation thread; turns and summary are its own, memories are
 * shared. */
export type SessionInfo = {
  id: number;
  title: string;
  summary: string | null;
  turnCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Mood = "idle" | "waiting" | "speaking";

export type TalkState = {
  loaded: boolean;
  /** Every conversation, most recently active first. */
  sessions: SessionInfo[];
  /** The conversation on screen; turns belong to it alone. */
  sessionId: number | null;
  turns: Turn[];
  mood: Mood;
  emotion: Emotion;
  /** The sentence being said, or the last one said. */
  line: string | null;
  /** The Japanese being read aloud for that sentence, for mouth shapes. */
  spoken: string | null;
  /** The turn being said. */
  speakingTurn: number | null;
  /** The voice saying it: Fish Audio, or none (text only). */
  voiceSource: VoiceSource | null;
  /** What went wrong, for the user to read. */
  notice: string | null;
  /** A reply is ready, but the browser allows sound only after a tap. */
  needsTap: boolean;
  voiceOn: boolean;
  /** Fish Audio voice language. Applies from the next reply. */
  ttsLang: TtsLang;
  /** The preset line being said, if any. */
  presetKey: string | null;
  /** Latest one-shot gesture for the rig; seq counts up per gesture.
   * durationMs, when present, is the voice length the gesture track
   * should span (fired again as the voice starts; see sayPreset). */
  gesture: { name: GestureName; seq: number; durationMs?: number } | null;
  /** Latest body action from a reply segment; seq counts up per action.
   * durationMs is that sentence's voice length, as above. */
  action: { name: ActionName; seq: number; durationMs?: number } | null;
  /** Idle actions and occasional idle lines (settings.idle). */
  idleOn: boolean;
  /** The current soul: name, greeting, persona, speaking style, ... The
   * settings UI edits it, and she can edit it herself mid-conversation. */
  character: CharacterSettings;
};

const FIRST_WAIT = 22_000; // ms for the first sentence's voice, from the reply's arrival; Fish usually answers in ~5s, sometimes much slower
const NEXT_WAIT = 15_000; // ms for each later sentence's
const SHOW_AFTER = 500; // ms without the voice until the subtitle is shown ahead of it
const REPLAY_WAIT = 1_500; // ms when saying an old reply again: its files are there or gone
const POLL_REPLY = 400; // the first sentence's text gates everything, so ask often
const STREAM_STALL = 10 * 60_000; // no new sentence for this long: the agent died mid-stream (research gaps are minutes, so this matches REPLY_TIMEOUT)
// She may be off researching or doing a task before she answers, so the
// wait is minutes, not seconds.
const REPLY_TIMEOUT = 10 * 60_000;
const RESUME_WITHIN = 10 * 60_000; // a reply still due when the page opens is waited for if this recent
const SESSION_KEY = "muse-talk-session";
const REST_AFTER = 5_000; // ms after a reply until the face is neutral again

// ms to read one character of the Traditional Chinese subtitle
const READING_MS = 160;

/** How long to show a sentence that has no voice. */
function readingTime(text: string): number {
  return 600 + text.length * READING_MS;
}

class TalkStore {
  private state: TalkState = {
    loaded: false,
    sessions: [],
    sessionId: null,
    turns: [],
    mood: "idle",
    emotion: "neutral",
    line: null,
    spoken: null,
    speakingTurn: null,
    voiceSource: null,
    notice: null,
    needsTap: false,
    voiceOn: true,
    ttsLang: "ja",
    presetKey: null,
    gesture: null,
    action: null,
    idleOn: true,
    character: characterDefaults,
  };
  private listeners = new Set<() => void>();
  private opened = false;
  /** Counts what the character is asked to do; only the latest run goes on. */
  private run = 0;
  private onTap: (() => void) | null = null;
  private restTimer: ReturnType<typeof setTimeout> | undefined;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = () => this.state;

  private set(patch: Partial<TalkState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private putTurn(turn: Turn) {
    const { turns } = this.state;
    const known = turns.some((t) => t.id === turn.id);
    this.set({ turns: known ? turns.map((t) => (t.id === turn.id ? turn : t)) : [...turns, turn] });
  }

  /** End whatever is going on, and start a new run. Returns whether it is still the latest. */
  private begin(): () => boolean {
    const run = ++this.run;
    clearTimeout(this.restTimer);
    stopAudio();
    this.onTap?.();
    return () => run === this.run;
  }

  private fail(notice: string) {
    this.set({ mood: "idle", emotion: "troubled", notice });
  }

  // ----- opening -----

  /** Call once, when the skin mounts. */
  async load() {
    if (this.opened) return;
    this.opened = true;
    try {
      const stored = Number(localStorage.getItem(SESSION_KEY) ?? 0) || undefined;
      const { sessions, sessionId, turns, settings, character } = await api.getState({ sessionId: stored });
      localStorage.setItem(SESSION_KEY, String(sessionId));
      this.set({
        loaded: true,
        sessions: sessions as SessionInfo[],
        sessionId,
        turns: turns as Turn[],
        voiceOn: settings.voice !== "off",
        ttsLang: settings.ttsLang === "zh" ? "zh" : "ja",
        idleOn: settings.idle !== "off",
        character,
      });
      this.warmPresets();
    } catch (error) {
      this.fail(withReason(words.loadFailed, String(error)));
      return;
    }
    await this.resumeDue();
  }

  /** If this session's last reply is still on its way — nothing yet, or
   * only the streamed first sentence — wait for it. */
  private async resumeDue() {
    const last = this.state.turns.at(-1);
    const due = last && last.dispatched && (!last.segments || !last.repliedAt);
    if (due && this.state.mood === "idle" && Date.now() - Date.parse(last.createdAt) < RESUME_WITHIN) {
      const live = this.begin();
      this.set({ mood: "waiting", emotion: "thinking" });
      await this.waitForReply(last.id, live);
    }
  }

  // ----- sessions -----

  /** Switch the conversation on screen. A reply still being made in the
   * old session keeps going server-side; coming back resumes waiting. */
  async switchSession(sessionId: number) {
    if (sessionId === this.state.sessionId) return;
    this.begin();
    this.rest(0);
    this.set({ line: null, spoken: null, emotion: "neutral", notice: null });
    try {
      const { sessions, sessionId: activeId, turns, character } = await api.getState({ sessionId });
      localStorage.setItem(SESSION_KEY, String(activeId));
      this.set({ sessions: sessions as SessionInfo[], sessionId: activeId, turns: turns as Turn[], character });
    } catch (error) {
      this.fail(withReason(words.loadFailed, String(error)));
      return;
    }
    await this.resumeDue();
  }

  /** Start a fresh conversation and switch to it. */
  async newSession() {
    try {
      const { session } = await api.createSession({});
      this.set({ sessions: [session as SessionInfo, ...this.state.sessions] });
      await this.switchSession(session.id);
    } catch (error) {
      this.fail(withReason(words.sendFailed, String(error)));
    }
  }

  async renameSession(sessionId: number, title: string) {
    const value = title.trim();
    if (!value) return;
    this.set({ sessions: this.state.sessions.map((s) => (s.id === sessionId ? { ...s, title: value } : s)) });
    await api.renameSession({ id: sessionId, title: value }).catch(() => {});
  }

  /** Delete a conversation; if it was on screen, land on the most recent
   * remaining one. */
  async deleteSession(sessionId: number) {
    const wasActive = sessionId === this.state.sessionId;
    if (wasActive) {
      this.begin();
      this.rest(0);
      this.set({ line: null, spoken: null, emotion: "neutral", notice: null });
    }
    try {
      const { sessions, sessionId: nextId } = await api.deleteSession({ id: sessionId });
      this.set({ sessions: sessions as SessionInfo[] });
      if (wasActive) {
        // Force the switch even if the id matches a stale value.
        this.set({ sessionId: null, turns: [] });
        await this.switchSession(nextId);
      }
    } catch (error) {
      this.fail(withReason(words.sendFailed, String(error)));
    }
  }


  // ----- talking -----

  /** Call from a tap or a key press, so that sound is unlocked too. */
  async send(text: string) {
    const userText = text.trim();
    if (!userText || this.state.mood === "waiting") return;
    void this.unlock();
    const live = this.begin();
    this.set({ mood: "waiting", emotion: "thinking", line: null, spoken: null, speakingTurn: null, notice: null, presetKey: null });
    try {
      const { turn: sent, session } = await api.talk({ text: userText, sessionId: this.state.sessionId ?? undefined });
      const turn = sent as Turn;
      if (!live()) return;
      // The session may have just taken its title from this message.
      this.set({
        sessions: [session as SessionInfo, ...this.state.sessions.filter((s) => s.id !== session.id)],
      });
      this.putTurn(turn);
      if (turn.dispatched) await this.waitForReply(turn.id, live);
      else this.fail(turn.error ? withReason(words.notDelivered, turn.error) : words.notDelivered);
    } catch (error) {
      if (live()) this.fail(withReason(words.sendFailed, String(error)));
    }
  }

  private async waitForReply(turnId: number, live: () => boolean) {
    // The agent streams the reply: it saves just the first sentence
    // (done=false, repliedAt null) and starts that sentence's voice in
    // parallel, then writes the rest while sentence one plays. So the
    // first segments to arrive start the speaking at once; say() keeps
    // polling for the rest. Polling readVoice from here instead — the
    // previous attempt — only spun up a privileged handler every
    // 450ms through the whole wait for a file that cannot exist
    // before the agent writes anything.
    const deadline = Date.now() + REPLY_TIMEOUT;
    while (Date.now() < deadline) {
      await sleep(POLL_REPLY);
      const reply = await api.getTurn({ turnId }).catch(() => null); // a missed poll is asked again
      if (!live()) return;
      if (!reply) continue;
      const turn = reply.turn as Turn | null;
      if (!turn) break;
      if (turn.segments?.length) {
        this.putTurn(turn);
        // She may have edited her own soul while answering; pick it up so
        // the nameplate and greeting follow without a reload.
        void this.refreshCharacter();
        await this.say(turn, FIRST_WAIT, live);
        return;
      }
    }
    this.fail(words.noAnswer);
  }

  /** Say an old reply again. */
  replay(turnId: number) {
    const turn = this.state.turns.find((t) => t.id === turnId);
    if (!turn?.segments || this.state.mood === "waiting") return;
    void this.unlock();
    void this.say(turn, REPLAY_WAIT);
  }

  /** Stop saying the reply. */
  stop() {
    if (this.state.mood !== "speaking") return;
    this.begin();
    this.rest();
  }

  /** Call from a tap: allows sound, and lets a reply that waits for it go on. */
  async unlock() {
    if (await unlockAudio()) this.onTap?.();
  }

  async setVoice(on: boolean) {
    this.set({ voiceOn: on });
    if (!on) stopAudio();
    await api.setSetting({ key: "voice", value: on ? "on" : "off" });
  }


  /** Fish Audio voice language. */
  async setTtsLang(lang: TtsLang) {
    this.set({ ttsLang: lang });
    await api.setSetting({ key: "ttsLang", value: lang });
    this.warmPresets();
  }

  /** Idle actions / occasional idle lines on or off. */
  async setIdle(on: boolean) {
    this.set({ idleOn: on });
    await api.setSetting({ key: "idle", value: on ? "on" : "off" });
  }

  /** Re-read the soul (she may have changed it herself in conversation). */
  async refreshCharacter() {
    const { character } = await api.getCharacter({}).catch(() => ({ character: this.state.character }));
    this.set({ character });
    return character;
  }

  /** Save soul edits from the settings UI; an empty field restores its
   * default. Applies from the next reply, and to the nameplate at once. */
  async updateCharacter(patch: Partial<CharacterSettings>) {
    const { character } = await api.updateCharacter(patch);
    this.set({ character });
    return character;
  }

  /** Synthesize every preset line ahead of time — poke, idle and room
   * lines alike — so no line is voiceless on first use (cached files
   * make later warms free). */
  private warmPresets() {
    if (!this.state.voiceOn) return;
    void warmPresetVoices(PRESET_LINES, this.state.ttsLang);
  }

  /** Fire a gesture alone (a poke while she is mid-reply, or on voice
   * cooldown): the body reacts even when no line is said. */
  pokeGesture(name: GestureName) {
    this.fireGesture(name);
  }

  private gestureSeq = 0;
  private actionSeq = 0;
  private fireGesture(name: GestureName, durationMs?: number) {
    this.set({ gesture: { name, seq: ++this.gestureSeq, ...(durationMs ? { durationMs } : {}) } });
  }

  /** Whether a preset line may start now: never over a reply. */
  private presetFree(): boolean {
    return this.state.mood === "idle" || (this.state.mood === "speaking" && this.state.speakingTurn === null);
  }

  /** Say a preset line (poke / drag / land / idle) with the gesture that
   * fits its words (the line's own, unless the caller overrides it).
   * The subtitle shows at once; the voice follows the
   * current voice language. Returns whether it started. */
  sayPreset(line: PresetLine, gesture: GestureName = line.gesture): boolean {
    if (!this.presetFree()) return false;
    void this.unlock();
    const live = this.begin();
    this.set({
      mood: "speaking",
      emotion: line.emotion,
      presetKey: line.key,
      line: line.text,
      spoken: this.state.ttsLang === "zh" ? null : line.spoken,
      speakingTurn: null,
      voiceSource: null,
      notice: null,
    });
    // The body reacts at once, before the voice length is known. As the
    // voice starts, the gesture fires again carrying its length: the
    // engine re-warps the playing track so what is left of it spans the
    // sentence (or restarts it warped when the voice was slow to arrive,
    // e.g. a line synthesizing for the first time), so the
    // movement neither ends mid-line nor lingers after it.
    this.fireGesture(gesture);
    void (async () => {
      const buffer = this.state.voiceOn
        ? await presetBuffer(line, this.state.ttsLang, 14_000, live)
        : null;
      if (!live()) return;
      if (buffer && audioReady()) {
        this.set({ voiceSource: "cloud" });
        await playBuffer(buffer, () => {
          if (live()) this.fireGesture(gesture, buffer.duration * 1000);
        });
      } else {
        this.set({ voiceSource: "text" });
        const readingMs = Math.max(1500, readingTime(line.text));
        this.fireGesture(gesture, readingMs);
        await sleep(readingMs);
      }
      if (live()) this.rest(1400);
    })();
    return true;
  }

  /** An idle action without a line: emotion and gesture for a few
   * seconds, then back to rest. The last subtitle stays in the bubble. */
  gestureOnly(args: { emotion: Emotion; gesture: GestureName; durationMs: number }): boolean {
    if (!this.presetFree()) return false;
    const live = this.begin();
    this.set({ mood: "idle", emotion: args.emotion, presetKey: null, voiceSource: null });
    // The track spans the whole idle window, so the pose and the emotion
    // hold end together instead of the body settling early.
    this.fireGesture(args.gesture, args.durationMs);
    void (async () => {
      await sleep(args.durationMs);
      if (live()) this.rest(400);
    })();
    return true;
  }

  async clearHistory() {
    this.begin();
    this.rest();
    this.set({ line: null, spoken: null, emotion: "neutral", notice: null });
    await api.clearHistory({ sessionId: this.state.sessionId ?? undefined });
    this.set({
      turns: [],
      sessions: this.state.sessions.map((s) =>
        s.id === this.state.sessionId ? { ...s, summary: null, turnCount: 0 } : s,
      ),
    });
  }

  // ----- saying a reply -----

  private async say(
    turn: Turn,
    firstWait: number,
    // A fresh reply continues the waiting run; a replay begins anew.
    waitingLive?: () => boolean,
  ) {
    // A streamed reply arrives in two batches: the first sentence
    // alone (repliedAt still null), then the whole reply. `known`
    // grows as batches land; the loop below says each sentence as
    // soon as its text and voice are both here, and waits — thinking
    // face, last subtitle up — for the rest instead of holding the
    // first sentence hostage to the whole reply. A reply saved in
    // one batch (repliedAt set) plays exactly as before.
    const known: Segment[] = [...(turn.segments ?? [])];
    let done = turn.repliedAt !== null;
    let lastBatchAt = Date.now();
    const live = waitingLive ?? this.begin();
    this.set({ presetKey: null });
    // replyVoice reads known[index] when called, so it sees batches
    // appended after it was created.
    const voiceOf = replyVoice(turn.id, known, live);
    const nextWait = NEXT_WAIT;
    const fetch = (index: number, wait: number): Promise<Voice | null> =>
      this.state.voiceOn ? voiceOf(index, wait) : Promise.resolve(null);

    if (!done) {
      void (async () => {
        while (live() && !done) {
          await sleep(POLL_REPLY);
          const reply = await api.getTurn({ turnId: turn.id }).catch(() => null);
          if (!live()) return;
          const fresh = reply?.turn as Turn | null | undefined;
          if (!fresh) continue;
          this.putTurn(fresh);
          const segments = fresh.segments ?? [];
          if (segments.length > known.length) {
            known.push(...segments.slice(known.length));
            lastBatchAt = Date.now();
          }
          if (fresh.repliedAt) done = true;
        }
      })();
    }

    let next: Promise<Voice | null> | null = fetch(0, firstWait);
    let lastSource: VoiceSource | null = null;
    for (let index = 0; ; index++) {
      while (index >= known.length) {
        if (done || !live()) break;
        if (Date.now() - lastBatchAt > STREAM_STALL) {
          done = true; // the agent died mid-stream; what was said stands
          break;
        }
        // Between batches she is still writing (or researching):
        // thinking face over the last subtitle, not a frozen smile.
        if (index > 0) this.set({ mood: "speaking", emotion: "thinking", speakingTurn: turn.id });
        await sleep(250);
      }
      if (!live()) return;
      const segment = known[index];
      if (!segment) break;
      const show = (source: VoiceSource | null, durationMs?: number) => {
        // Body action starts with the voice, like the emotion, and its
        // track time-warps to span this sentence's voice length.
        if (segment.action) {
          this.set({
            action: {
              name: segment.action,
              seq: ++this.actionSeq,
              ...(durationMs ? { durationMs } : {}),
            },
          });
        }
        this.set({
          mood: "speaking",
          emotion: segment.emotion,
          line: segment.text,
          // Chinese speech reads the subtitle, so the Japanese
          // kana mouth shapes would be wrong; the mouth follows volume.
          spoken: this.state.ttsLang === "zh" ? null : (segment.spoken ?? null),
          speakingTurn: turn.id,
          voiceSource: source,
          notice: null,
        });
      };
      // While the voice is still being made, only the subtitle may appear
      // early; the emotion/gesture wait for the audio itself, holding the
      // previous sentence's emotion (or the waiting face) meanwhile.
      const early = setTimeout(
        () => live() && this.set({ line: segment.text, speakingTurn: turn.id, notice: null }),
        SHOW_AFTER,
      );
      let voice = await next;
      clearTimeout(early);
      if (!live()) return;
      // A prefetch that came back empty (cap ran out before the file
      // landed) falls through to the ordinary fetch.
      if (!voice && this.state.voiceOn && index > 0) voice = await fetch(index, nextWait);
      if (!live()) return;
      lastSource = voice?.source ?? null;
      // The next sentence's voice is fetched while this one plays. If
      // its text has not landed yet, poll for the file itself — the
      // agent starts the rest's voice in parallel with saving it, so
      // the file can beat the text here. Once a sentence has gone to
      // text (its voice did not come), later sentences are still
      // fetched when their turn comes.
      if (this.state.voiceOn && lastSource !== "text") {
        next =
          index + 1 < known.length
            ? fetch(index + 1, nextWait)
            : done
              ? null
              : prefetchVoice(turn.id, index + 1, live, 25_000);
      } else {
        // No prefetch on the text path; if the next text has not
        // landed, leave next empty and fetch it when its turn comes
        // (fetching now would read a segment that does not exist yet).
        next = index + 1 < known.length ? fetch(index + 1, nextWait) : null;
      }
      if (voice?.buffer && !audioReady()) await this.tap();
      if (!live()) return;
      const buffer = this.state.voiceOn ? (voice?.buffer ?? null) : null;
      if (buffer) {
        // Emotion, subtitle and mouth shapes all start from the audio's
        // scheduled start (minus a 100ms anticipation), so a late voice
        // never leaves the gesture ahead of or behind the speech.
        await playBuffer(buffer, () => live() && show(voice?.source ?? null, buffer.duration * 1000));
      } else {
        const readingMs = readingTime(segment.text);
        show("text", readingMs);
        await sleep(readingMs);
      }
      if (!live()) return;
    }
    done = true; // stop the batch poller
    this.rest();
  }

  /** Wait until the user taps, or something else begins. */
  private async tap() {
    this.set({ needsTap: true });
    await new Promise<void>((resolve) => {
      this.onTap = resolve;
    });
    this.onTap = null;
    this.set({ needsTap: false });
  }

  private rest(afterMs: number = REST_AFTER) {
    this.set({ mood: "idle", speakingTurn: null, voiceSource: null, presetKey: null });
    this.restTimer = setTimeout(() => this.set({ emotion: "neutral" }), afterMs);
  }
}

export const talk = new TalkStore();

export function useTalk(): TalkState {
  return useSyncExternalStore(talk.subscribe, talk.get, talk.get);
}
