// The voice of one reply, sentence by sentence.
//
// The agent makes each sentence's voice in its VM and leaves it under
// shared/voice/: turn-<id>-<n>.wav from the local voice (speak-reply.py),
// .mp3 from the cloud voice (Fish Audio, scripts/fish-reply.py — the
// server action and the privileged handler have no route to Fish, so the
// agent synthesizes either way and the page just polls readVoice). When
// Fish fails, fish-reply.py falls back to the local voice itself, so in
// cloud mode a .wav file means the fallback happened. When a sentence's
// voice is late, or the local voice server is starting or has failed,
// chibi-tts reads that sentence and the rest of the reply, so that one
// reply never goes back and forth between two voices. chibi-tts reads
// Japanese only: in another language such a sentence is shown without a
// voice.
import { api } from "../api";
import { engine, language, voiceFileName, type Segment } from "../../../server/src/talk";
import { decodeAudio, decodePcm } from "./audio";

export type VoiceSource = "irodori" | "koneko" | "chibi" | "cloud" | "text";
/** Which voice speaks: the local one, or Fish Audio in the cloud. */
export type TtsEngine = "local" | "cloud";
/** Cloud voice language; the local voice is Japanese only. */
export type TtsLang = "ja" | "zh";
/** A sentence ready to be said; without a buffer it is only shown. */
export type Voice = { buffer: AudioBuffer | null; source: VoiceSource };

const POLL_MS = 450;
const HAS_SPARE = language === "ja";
const SILENT: Voice = { buffer: null, source: "text" };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Whether not to wait for the voice server any more, from speak-reply.py's status.json. */
function serverIsAway(status: string | null): boolean {
  if (!status) return false;
  try {
    const { state } = JSON.parse(status) as { state?: string };
    return state === "error" || (state === "starting" && HAS_SPARE);
  } catch {
    return false;
  }
}

type AgentVoice = { buffer: AudioBuffer; format: "wav" | "mp3" };

/** The agent's voice for a sentence, or null if it does not come within
 * `wait` ms. In cloud mode the local server's status says nothing about
 * Fish, so it is ignored and the full wait is given. */
async function agentVoice(
  name: string,
  wait: number,
  live: () => boolean,
  cloud: boolean,
): Promise<AgentVoice | null> {
  const deadline = Date.now() + wait;
  while (live()) {
    try {
      const file = await api.readVoice({ name });
      if (file.found && file.format) return { buffer: await decodeAudio(file.audio), format: file.format };
      if (!cloud && serverIsAway(file.status)) return null;
    } catch {
      // asked again until the deadline
    }
    if (Date.now() > deadline) return null;
    await sleep(POLL_MS);
  }
  return null;
}

async function spareVoice(text: string): Promise<Voice> {
  try {
    const speech = await api.chibiSpeak({ text });
    if (speech.ok) return { buffer: decodePcm(speech.audio, speech.sampleRate), source: "chibi" };
  } catch {
    // shown without a voice
  }
  return SILENT;
}

/** Gets a reply's sentences one at a time. `live` says whether they are
 * still wanted. `tts` is the setting in effect for this reply: in cloud
 * mode a sentence that arrives as .wav fell back to the local voice, and
 * that is reported once through `onCloudFail`. */
export function replyVoice(
  turnId: number,
  segments: Segment[],
  live: () => boolean,
  tts: TtsEngine = "local",
  onCloudFail?: () => void,
) {
  let spare = false;
  let reported = false;
  return async (index: number, wait: number): Promise<Voice> => {
    const segment = segments[index];
    if (!segment) return SILENT;
    if (!spare) {
      const voice = await agentVoice(voiceFileName(turnId, index), wait, live, tts === "cloud");
      if (voice) {
        if (tts === "cloud" && voice.format === "wav" && !reported) {
          reported = true;
          onCloudFail?.();
        }
        return { buffer: voice.buffer, source: voice.format === "mp3" ? "cloud" : engine };
      }
      spare = HAS_SPARE;
    }
    return spare && live() ? spareVoice(segment.spoken ?? segment.text) : SILENT;
  };
}
