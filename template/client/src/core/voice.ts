// The voice of one reply, sentence by sentence.
//
// The agent synthesizes each sentence with Fish Audio in its VM
// (scripts/fish-reply.py) and leaves it under shared/voice/ as
// turn-<id>-<n>.mp3; the page polls readVoice and plays each sentence as
// its file lands. A sentence whose voice does not come in time — Fish
// failed, or is not connected yet — is shown as text.
import { api } from "../api";
import { voiceFileName, type Segment } from "../../../server/src/talk";
import { decodeAudio } from "./audio";

export type VoiceSource = "cloud" | "text";
/** Fish Audio voice language. */
export type TtsLang = "ja" | "zh";
/** A sentence ready to be said; without a buffer it is only shown. */
export type Voice = { buffer: AudioBuffer | null; source: VoiceSource };

const POLL_MS = 300;
const SILENT: Voice = { buffer: null, source: "text" };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The Fish Audio voice for a sentence, or null if it does not come
 * within `wait` ms. */
async function agentVoice(name: string, wait: number, live: () => boolean): Promise<AudioBuffer | null> {
  const deadline = Date.now() + wait;
  while (live()) {
    try {
      const file = await api.readVoice({ name });
      if (file.found && file.format) return await decodeAudio(file.audio);
    } catch {
      // asked again until the deadline
    }
    if (Date.now() > deadline) return null;
    await sleep(POLL_MS);
  }
  return null;
}

/** Poll for one sentence's voice file before its text is known — while
 * the previous sentence plays and the agent is still writing the rest
 * of a streamed reply, the next file can land before the final
 * saveReply does. Bounded by capMs: readVoice starts a privileged
 * handler per call, so polling it through the whole reply wait (the
 * previous attempt at "first sentence first") only added load while
 * the file could not possibly exist yet. Resolves null when the cap
 * runs out; the caller then falls back to the ordinary per-sentence
 * fetch. */
export async function prefetchVoice(
  turnId: number,
  index: number,
  live: () => boolean,
  capMs = 25_000,
): Promise<Voice | null> {
  const deadline = Date.now() + capMs;
  while (live() && Date.now() < deadline) {
    try {
      const file = await api.readVoice({ name: voiceFileName(turnId, index) });
      if (file.found && file.format) {
        return { buffer: await decodeAudio(file.audio), source: "cloud" };
      }
    } catch {
      // asked again until the deadline
    }
    await sleep(POLL_MS);
  }
  return null;
}

/** Gets a reply's sentences one at a time. `live` says whether they are
 * still wanted. A sentence whose Fish Audio voice does not arrive
 * within the wait is shown as text. */
export function replyVoice(turnId: number, segments: Segment[], live: () => boolean) {
  return async (index: number, wait: number): Promise<Voice> => {
    const segment = segments[index];
    if (!segment) return SILENT;
    const buffer = await agentVoice(voiceFileName(turnId, index), wait, live);
    return buffer ? { buffer, source: "cloud" } : SILENT;
  };
}
