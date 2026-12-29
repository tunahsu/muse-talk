// Preset lines: the short things she says when poked, dragged, dropped or
// left alone, galgame-style. The pool lives in preset-lines.json. Each line
// is synthesized by Fish Audio in the chosen language on first use and
// cached under shared/voice/preset-<lang>-<key>.mp3, so it follows the
// voice language setting like a reply does.
import { api } from "../api";
import type { Emotion } from "../../../server/src/talk";
import { decodeAudio } from "./audio";
import linesJson from "./preset-lines.json";
import type { TtsLang } from "./voice";


/** A one-shot gesture the rig plays. Each preset line carries its own, so
 * the body matches what the line actually says instead of every poke in a
 * zone sharing one reaction. */
export type GestureName =
  | "pat" | "melt" | "nod" | "startle" | "cheeks" | "pushaway" | "tickle"
  | "flail" | "dangle" | "balance" | "heartbeat" | "scold"
  | "stretch" | "yawn" | "braid" | "think" | "sway" | "ask"
  | "point" | "clasp" | "shush" | "tidy"
  // Silent idle actions (no preset line; the engine delegates these to
  // the matching body-action tracks).
  | "cat_paw" | "proud" | "peek" | "head_tilt"
  // Zone fallbacks when a poke lands on cooldown and no line is said.
  | "face" | "body" | "grab" | "land" | "rapid" | "look" | "hum";

export type PresetLine = {
  key: string;
  emotion: Emotion;
  /** The gesture that fits this line's words. */
  gesture: GestureName;
  /** Traditional Chinese subtitle. */
  text: string;
  /** Japanese read aloud by the Japanese voice. */
  spoken: string;
};

export const PRESET_LINES = linesJson as PresetLine[];


export function presetLine(key: string): PresetLine | undefined {
  return PRESET_LINES.find((l) => l.key === key);
}

/** A random line from a category ("head", "face", ...), avoiding a repeat. */
export function pickLine(category: string, avoidKey?: string | null): PresetLine {
  const pool = PRESET_LINES.filter((l) => l.key.startsWith(`${category}-`));
  const fresh = pool.filter((l) => l.key !== avoidKey);
  const list = fresh.length ? fresh : pool;
  return list[Math.floor(Math.random() * list.length)] ?? PRESET_LINES[0]!;
}

const bufferCache = new Map<string, AudioBuffer>();
/** Lines whose Fish Audio synthesis has been requested this session, per
 * language, so one line is never asked for twice. */
const requested = new Set<string>();


/** Ask the agent to synthesize these lines with Fish Audio. The server
 * skips files that already exist, so warming is cheap after the first
 * time; the session set keeps it to once per page load. Requests go in
 * batches of eight (the action's limit), so warming the whole pool —
 * idle and room lines included, not just the poke lines — fills every
 * missing recording ahead of time instead of on first use. */
export async function warmPresetVoices(
  lines: PresetLine[],
  lang: TtsLang,
): Promise<void> {
  let wanted = lines.filter((l) => !requested.has(`${lang}:${l.key}`));
  if (!wanted.length) return;
  // Only ask for lines whose cached file is actually missing, so opening
  // the page does not spawn an agent task once the cache is warm.
  const missing = await Promise.all(
    wanted.map(async (l) => {
      try {
        const file = await api.readVoice({ name: `preset-${lang}-${l.key}` });
        return file.found ? null : l;
      } catch {
        return l;
      }
    }),
  );
  wanted = missing.filter((l): l is PresetLine => !!l);
  if (!wanted.length) return;
  for (const l of wanted) requested.add(`${lang}:${l.key}`);
  for (let i = 0; i < wanted.length; i += 8) {
    const batch = wanted.slice(i, i + 8);
    try {
      await api.requestPresetVoices({
        lines: batch.map((l) => ({ key: l.key, emotion: l.emotion, text: l.text, spoken: l.spoken })),
      });
    } catch {
      // A preset line without its voice is shown as text; the next
      // page load asks again.
      for (const l of batch) requested.delete(`${lang}:${l.key}`);
    }
  }
}

/** The voice for one preset line in the current voice language, or null
 * to show it as text. The cached file is polled for up to `waitMs` while
 * the first synthesis runs; `live` abandons the wait when superseded. */
export async function presetBuffer(
  line: PresetLine,
  lang: TtsLang,
  waitMs: number,
  live: () => boolean,
): Promise<AudioBuffer | null> {
  const cacheKey = `${lang}:${line.key}`;
  const cached = bufferCache.get(cacheKey);
  if (cached) return cached;
  void warmPresetVoices([line], lang);
  const name = `preset-${lang}-${line.key}`;
  const deadline = Date.now() + waitMs;
  while (live()) {
    try {
      const file = await api.readVoice({ name });
      if (file.found && file.format) {
        const buffer = await decodeAudio(file.audio);
        bufferCache.set(cacheKey, buffer);
        return buffer;
      }
    } catch {
      // asked again until the deadline
    }
    if (Date.now() > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}
