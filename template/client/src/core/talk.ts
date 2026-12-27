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
  hasVoice,
  language,
  type CharacterSettings,
  type Emotion,
  type Segment,
} from "../../../server/src/talk";
import { audioLevel, audioProgress, audioReady, playBuffer, stopAudio, unlockAudio } from "./audio";
import { text as words, withReason } from "./text";
import { presetBuffer, presetLine, warmPresetVoices, type PresetLine } from "./preset";
import { replyVoice, sleep, type TtsEngine, type TtsLang, type VoiceSource } from "./voice";

export type { PresetLine };
/** A one-shot gesture the rig plays (poke reactions, idle actions). */
export type GestureName =
  | "pat" | "face" | "body" | "grab" | "land" | "rapid"
  | "stretch" | "yawn" | "braid" | "look" | "hum";

export { audioLevel, audioProgress, EMOTIONS };
export type { CharacterSettings, Emotion, Segment, TtsEngine, TtsLang, VoiceSource };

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
  /** The voice saying it: the character's own, the spare one, or none. */
  voiceSource: VoiceSource | null;
  /** What went wrong, for the user to read. */
  notice: string | null;
  /** A reply is ready, but the browser allows sound only after a tap. */
  needsTap: boolean;
  voiceOn: boolean;
  /** Local voice, or Fish Audio in the cloud. Applies from the next reply. */
  ttsEngine: TtsEngine;
  /** Cloud voice language; the local voice is Japanese only. */
  ttsLang: TtsLang;
  /** Shown once when the cloud voice fails and the local one takes over. */
  fallbackNotice: string | null;
  /** The preset line being said, if any. */
  presetKey: string | null;
  /** Latest one-shot gesture for the rig; seq counts up per gesture. */
  gesture: { name: GestureName; seq: number } | null;
  /** Idle actions and occasional idle lines (settings.idle). */
  idleOn: boolean;
  /** The current soul: name, greeting, persona, speaking style, ... The
   * settings UI edits it, and she can edit it herself mid-conversation. */
  character: CharacterSettings;
};

const FIRST_WAIT = language === "ja" ? 10_000 : 25_000; // ms for the first sentence's voice, from the reply's arrival
const NEXT_WAIT = 8_000; // ms for each later sentence's
const FIRST_WAIT_CLOUD = 22_000; // Fish usually answers in ~5s, sometimes much slower
const NEXT_WAIT_CLOUD = 15_000;
const SHOW_AFTER = 1_500; // ms without the voice until the sentence is shown ahead of it
const REPLAY_WAIT = 1_500; // ms when saying an old reply again: its files are there or gone
const POLL_REPLY = 1_500;
// She may be off researching or doing a task before she answers, so the
// wait is minutes, not seconds.
const REPLY_TIMEOUT = 10 * 60_000;
const RESUME_WITHIN = 10 * 60_000; // a reply still due when the page opens is waited for if this recent
const SESSION_KEY = "muse-talk-session";
const REST_AFTER = 5_000; // ms after a reply until the face is neutral again

// ms to read one character
const READING_MS = { ja: 160, "zh-Hans": 160, en: 55, es: 55, ko: 120 }; // ja here: the subtitle is Traditional Chinese

/** How long to show a sentence that has no voice. */
function readingTime(text: string): number {
  return 600 + text.length * READING_MS[language];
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
    voiceOn: hasVoice,
    ttsEngine: "local",
    ttsLang: "ja",
    fallbackNotice: null,
    presetKey: null,
    gesture: null,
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
    this.warm();
    document.addEventListener("visibilitychange", this.warm);
    try {
      const stored = Number(localStorage.getItem(SESSION_KEY) ?? 0) || undefined;
      const { sessions, sessionId, turns, settings, character } = await api.getState({ sessionId: stored });
      localStorage.setItem(SESSION_KEY, String(sessionId));
      this.set({
        loaded: true,
        sessions: sessions as SessionInfo[],
        sessionId,
        turns: turns as Turn[],
        voiceOn: hasVoice && settings.voice !== "off",
        ttsEngine: settings.ttsEngine === "cloud" ? "cloud" : "local",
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

  /** If this session's last reply is still on its way, wait for it. */
  private async resumeDue() {
    const last = this.state.turns.at(-1);
    const due = last && last.dispatched && !last.segments;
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

  /** Ask for the voice to be made ready; the server decides whether it is due. */
  private warm = () => {
    if (!hasVoice || document.visibilityState !== "visible") return;
    api.warmVoice({}).catch(() => {
      // Only a head start: without it, the first reply uses the spare voice.
    });
  };

  // ----- talking -----

  /** Call from a tap or a key press, so that sound is unlocked too. */
  async send(text: string) {
    const userText = text.trim();
    if (!userText || this.state.mood === "waiting") return;
    void this.unlock();
    const live = this.begin();
    this.set({ mood: "waiting", emotion: "thinking", line: null, spoken: null, speakingTurn: null, notice: null, fallbackNotice: null, presetKey: null });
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
    const deadline = Date.now() + REPLY_TIMEOUT;
    while (Date.now() < deadline) {
      await sleep(POLL_REPLY);
      const reply = await api.getTurn({ turnId }).catch(() => null); // a missed poll is asked again
      if (!live()) return;
      if (!reply) continue;
      const turn = reply.turn as Turn | null;
      if (!turn) break;
      if (turn.segments) {
        this.putTurn(turn);
        // She may have edited her own soul while answering; pick it up so
        // the nameplate and greeting follow without a reload.
        void this.refreshCharacter();
        await this.say(turn, this.state.ttsEngine === "cloud" ? FIRST_WAIT_CLOUD : FIRST_WAIT);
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
    this.set({ fallbackNotice: null });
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

  /** Switch between the local voice and the cloud one. The agent reads
   * the setting when a reply starts, so it applies from the next reply;
   * no reload needed. */
  async setTtsEngine(engine: TtsEngine) {
    this.set({ ttsEngine: engine, fallbackNotice: null });
    await api.setSetting({ key: "ttsEngine", value: engine });
    this.warmPresets();
  }

  /** Cloud voice language (the local voice stays Japanese). */
  async setTtsLang(lang: TtsLang) {
    this.set({ ttsLang: lang, fallbackNotice: null });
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

  /** In cloud mode, synthesize the most-used preset lines ahead of time
   * (cached files make later warms free). Local lines are bundled. */
  private warmPresets() {
    if (this.state.ttsEngine !== "cloud" || !this.state.voiceOn) return;
    const core = ["head-1", "face-1", "body-1", "drag-1", "land-1", "idle-braid", "idle-yawn", "rapid-1"]
      .map((key) => presetLine(key))
      .filter((l): l is PresetLine => !!l);
    void warmPresetVoices(core, this.state.ttsEngine, this.state.ttsLang);
  }

  /** Fire a gesture alone (a poke while she is mid-reply, or on voice
   * cooldown): the body reacts even when no line is said. */
  pokeGesture(name: GestureName) {
    this.fireGesture(name);
  }

  private gestureSeq = 0;
  private fireGesture(name: GestureName) {
    this.set({ gesture: { name, seq: ++this.gestureSeq } });
  }

  /** Whether a preset line may start now: never over a reply. */
  private presetFree(): boolean {
    return this.state.mood === "idle" || (this.state.mood === "speaking" && this.state.speakingTurn === null);
  }

  /** Say a preset line (poke / drag / land / idle) with its gesture.
   * The subtitle shows at once; the voice follows the
   * current source/language settings. Returns whether it started. */
  sayPreset(line: PresetLine, gesture?: GestureName): boolean {
    if (!this.presetFree()) return false;
    void this.unlock();
    const live = this.begin();
    this.set({
      mood: "speaking",
      emotion: line.emotion,
      presetKey: line.key,
      line: line.text,
      spoken: this.state.ttsEngine === "cloud" && this.state.ttsLang === "zh" ? null : line.spoken,
      speakingTurn: null,
      voiceSource: null,
      notice: null,
    });
    if (gesture) this.fireGesture(gesture);
    void (async () => {
      const buffer = this.state.voiceOn
        ? await presetBuffer(line, this.state.ttsEngine, this.state.ttsLang, 14_000, live)
        : null;
      if (!live()) return;
      if (buffer && audioReady()) {
        this.set({ voiceSource: this.state.ttsEngine === "cloud" ? "cloud" : "irodori" });
        await playBuffer(buffer);
      } else {
        this.set({ voiceSource: "text" });
        await sleep(Math.max(1500, readingTime(line.text)));
      }
      if (live()) this.rest(2600);
    })();
    return true;
  }

  /** An idle action without a line: emotion and gesture for a few
   * seconds, then back to rest. The last subtitle stays in the bubble. */
  gestureOnly(args: { emotion: Emotion; gesture: GestureName; durationMs: number }): boolean {
    if (!this.presetFree()) return false;
    const live = this.begin();
    this.set({ mood: "idle", emotion: args.emotion, presetKey: null, voiceSource: null });
    this.fireGesture(args.gesture);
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

  private async say(turn: Turn, firstWait: number) {
    const segments = turn.segments ?? [];
    const live = this.begin();
    this.set({ presetKey: null });
    const voiceOf = replyVoice(turn.id, segments, live, this.state.ttsEngine, () =>
      live() && this.set({ fallbackNotice: words.cloudFailed }),
    );
    const fetch = (index: number, wait: number) => (this.state.voiceOn ? voiceOf(index, wait) : null);

    let next = fetch(0, firstWait);
    for (const [index, segment] of segments.entries()) {
      const show = (source: VoiceSource | null) =>
        this.set({
          mood: "speaking",
          emotion: segment.emotion,
          line: segment.text,
          // Chinese cloud speech reads the subtitle, so the Japanese
          // kana mouth shapes would be wrong; the mouth follows volume.
          spoken: this.state.ttsEngine === "cloud" && this.state.ttsLang === "zh" ? null : (segment.spoken ?? null),
          speakingTurn: turn.id,
          voiceSource: source,
          notice: null,
        });
      // While the voice is still being made, only the subtitle may appear
      // early; the emotion/gesture wait for the audio itself, holding the
      // previous sentence's emotion (or the waiting face) meanwhile.
      const early = setTimeout(
        () => live() && this.set({ line: segment.text, speakingTurn: turn.id, notice: null }),
        SHOW_AFTER,
      );
      const voice = await next;
      clearTimeout(early);
      if (!live()) return;
      // The next sentence's voice is fetched while this one plays.
      next = index + 1 < segments.length ? fetch(index + 1, this.state.ttsEngine === "cloud" ? NEXT_WAIT_CLOUD : NEXT_WAIT) : null;
      if (voice?.buffer && !audioReady()) await this.tap();
      if (!live()) return;
      const buffer = this.state.voiceOn ? (voice?.buffer ?? null) : null;
      if (buffer) {
        // Emotion, subtitle and mouth shapes all start from the audio's
        // scheduled start (minus a 100ms anticipation), so a late voice
        // never leaves the gesture ahead of or behind the speech.
        await playBuffer(buffer, () => live() && show(voice?.source ?? null));
      } else {
        show("text");
        await sleep(readingTime(segment.text));
      }
      if (!live()) return;
    }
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
