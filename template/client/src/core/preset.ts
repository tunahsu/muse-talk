// Preset lines: the short things she says when poked, dragged, dropped or
// left alone, galgame-style. The pool lives in preset-lines.json (the local
// voice recordings under assets/preset/ are synthesized from it with the
// local voice before building — none ship with the repo; see
// client/assets-required.json — so a poke answers instantly in local mode). In
// cloud mode the same line is synthesized by Fish Audio in the chosen
// language on first use and cached under shared/voice/preset-<lang>-<key>,
// so it follows the voice source/language settings like a reply does.
import { api } from "../api";
import type { Emotion } from "../../../server/src/talk";
import { decodeAudio, decodeAudioData } from "./audio";
import linesJson from "./preset-lines.json";
import type { TtsEngine, TtsLang } from "./voice";

import head1 from "./assets/preset/head-1.mp3";
import head2 from "./assets/preset/head-2.mp3";
import head3 from "./assets/preset/head-3.mp3";
import face1 from "./assets/preset/face-1.mp3";
import face2 from "./assets/preset/face-2.mp3";
import face3 from "./assets/preset/face-3.mp3";
import body1 from "./assets/preset/body-1.mp3";
import body2 from "./assets/preset/body-2.mp3";
import body3 from "./assets/preset/body-3.mp3";
import drag1 from "./assets/preset/drag-1.mp3";
import drag2 from "./assets/preset/drag-2.mp3";
import hold1 from "./assets/preset/hold-1.mp3";
import land1 from "./assets/preset/land-1.mp3";
import land2 from "./assets/preset/land-2.mp3";
import land3 from "./assets/preset/land-3.mp3";
import idleBraid from "./assets/preset/idle-braid.mp3";
import idleYawn from "./assets/preset/idle-yawn.mp3";
import idleStretch from "./assets/preset/idle-stretch.mp3";
import idleQuiet from "./assets/preset/idle-quiet.mp3";
import idleHum from "./assets/preset/idle-hum.mp3";
import idleAsk from "./assets/preset/idle-ask.mp3";
import rapid1 from "./assets/preset/rapid-1.mp3";
import rapid2 from "./assets/preset/rapid-2.mp3";

export type PresetLine = {
  key: string;
  emotion: Emotion;
  /** Traditional Chinese subtitle. */
  text: string;
  /** Japanese read aloud by the local / cloud-Japanese voice. */
  spoken: string;
};

export const PRESET_LINES = linesJson as PresetLine[];

const LOCAL_AUDIO: Record<string, string> = {
  "head-1": head1, "head-2": head2, "head-3": head3,
  "face-1": face1, "face-2": face2, "face-3": face3,
  "body-1": body1, "body-2": body2, "body-3": body3,
  "drag-1": drag1, "drag-2": drag2, "hold-1": hold1,
  "land-1": land1, "land-2": land2, "land-3": land3,
  "idle-braid": idleBraid, "idle-yawn": idleYawn, "idle-stretch": idleStretch,
  "idle-quiet": idleQuiet, "idle-hum": idleHum, "idle-ask": idleAsk,
  "rapid-1": rapid1, "rapid-2": rapid2,
};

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
/** Lines whose cloud synthesis has been requested this session, per
 * engine/language, so one line is never asked for twice. */
const requested = new Set<string>();

async function localBuffer(key: string): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(key);
  if (cached) return cached;
  const url = LOCAL_AUDIO[key];
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const buffer = await decodeAudioData(await response.arrayBuffer());
    bufferCache.set(key, buffer);
    return buffer;
  } catch {
    return null;
  }
}

/** Ask the agent to synthesize these lines in the cloud voice (one task,
 * sequential). No-op in local mode, where the recordings were generated
 * before the build and bundled with it.
 * The server skips files that already exist, so warming is cheap after
 * the first time; the session set keeps it to once per page load. */
export async function warmPresetVoices(
  lines: PresetLine[],
  engine: TtsEngine,
  lang: TtsLang,
): Promise<void> {
  if (engine !== "cloud") return;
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
  try {
    await api.requestPresetVoices({
      lines: wanted.map((l) => ({ key: l.key, emotion: l.emotion, text: l.text, spoken: l.spoken })),
    });
  } catch {
    // A preset line without its cloud voice is shown as text; the next
    // page load asks again.
    for (const l of wanted) requested.delete(`${lang}:${l.key}`);
  }
}

/** The voice for one preset line under the current settings, or null to
 * show it as text. Cloud lines are polled for up to `waitMs` while the
 * first synthesis runs; `live` abandons the wait when superseded. */
export async function presetBuffer(
  line: PresetLine,
  engine: TtsEngine,
  lang: TtsLang,
  waitMs: number,
  live: () => boolean,
): Promise<AudioBuffer | null> {
  if (engine === "local") return localBuffer(line.key);
  const cacheKey = `${lang}:${line.key}`;
  const cached = bufferCache.get(cacheKey);
  if (cached) return cached;
  void warmPresetVoices([line], engine, lang);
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
