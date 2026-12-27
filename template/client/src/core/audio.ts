// Playing the character's voice.
//
// One AudioContext for the page, made on the first tap: a browser lets a
// context made during a tap keep playing later, when a reply arrives while
// nobody touches the page. Everything plays through an analyser, so the skin
// can read how loud the voice is (level) and move with it.

let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let current: AudioBufferSourceNode | null = null;
let currentStartAt = 0;
let currentDuration = 0;
let startTimer: ReturnType<typeof setTimeout> | undefined;
// Audio is scheduled this far ahead so the emotion/gesture can be fired
// ~100ms before the first audible sample (anticipation), landing with the
// voice instead of trailing it.
const LEAD_MS = 120;
const ANTICIPATION_MS = 100;
const samples = new Float32Array(1024);

function graph(): { ctx: AudioContext; out: AnalyserNode } {
  if (!context || !analyser) {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.connect(context.destination);
  }
  return { ctx: context, out: analyser };
}

/** Call from a tap. Returns whether sound can play now. */
export async function unlockAudio(): Promise<boolean> {
  const { ctx } = graph();
  if (ctx.state !== "running") {
    try {
      await ctx.resume();
    } catch {
      // stays suspended until a tap
    }
  }
  return ctx.state === "running";
}

export function audioReady(): boolean {
  return context?.state === "running";
}

function bytesOf(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** An encoded audio file (base64 WAVE from the local voice, MP3 from the
 * cloud voice) as an AudioBuffer. */
export async function decodeAudio(base64: string): Promise<AudioBuffer> {
  const bytes = bytesOf(base64);
  return graph().ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
}

/** Encoded audio bytes (a bundled preset-line MP3) as an AudioBuffer. */
export async function decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> {
  return graph().ctx.decodeAudioData(data);
}

/** A tiny synthesized sound effect: the soft thump when she lands, the
 * chirp when she is grabbed. Quiet and short, through the same analyser
 * as the voice so she moves with it a little. Silent until the context
 * has been unlocked by a tap. */
export function playSfx(kind: "land" | "grab" | "poke"): void {
  if (!context || context.state !== "running" || !analyser) return;
  const ctx = context;
  const now = ctx.currentTime;
  const gain = ctx.createGain();
  gain.connect(analyser);
  if (kind === "land") {
    // A low sine thump dropping in pitch, with a breath of noise.
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.22);
    const noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.07), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 700;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.06;
    noise.connect(filter).connect(noiseGain).connect(analyser);
    noise.start(now);
    return;
  }
  // Grab / poke: a short rising chirp, like a squeak.
  const osc = ctx.createOscillator();
  osc.type = "sine";
  const [from, to, dur, vol] = kind === "grab" ? [620, 980, 0.13, 0.07] : [840, 1180, 0.09, 0.05];
  osc.frequency.setValueAtTime(from, now);
  osc.frequency.exponentialRampToValueAtTime(to, now + dur);
  gain.gain.setValueAtTime(vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.03);
  osc.connect(gain);
  osc.start(now);
  osc.stop(now + dur + 0.05);
}

/** Little-endian 16-bit mono PCM (base64) as an AudioBuffer. */
export function decodePcm(base64: string, sampleRate: number): AudioBuffer {
  const bytes = bytesOf(base64);
  const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const buffer = graph().ctx.createBuffer(1, Math.max(1, pcm.length), sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) data[i] = (pcm[i] ?? 0) / 32768;
  return buffer;
}

/** Play a buffer to its end, or until stopAudio(). `onStart` fires
 * ANTICIPATION_MS before the scheduled audible start, so the sentence's
 * emotion and gesture begin with the voice — never when the segment or
 * subtitle merely arrives, and never halfway through the sentence. */
export function playBuffer(buffer: AudioBuffer, onStart?: () => void): Promise<void> {
  const { ctx, out } = graph();
  stopAudio();
  return new Promise((resolve) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(out);
    source.onended = () => {
      if (current === source) current = null;
      resolve();
    };
    current = source;
    currentStartAt = ctx.currentTime + LEAD_MS / 1000;
    currentDuration = buffer.duration;
    if (onStart) startTimer = setTimeout(onStart, Math.max(0, LEAD_MS - ANTICIPATION_MS));
    source.start(currentStartAt);
  });
}

/** Progress 0..1 of the playing voice on the audio clock, or null. */
export function audioProgress(): number | null {
  if (!context || !current || currentDuration <= 0) return null;
  const elapsed = context.currentTime - currentStartAt;
  if (elapsed <= 0) return 0;
  return Math.min(1, elapsed / currentDuration);
}

export function stopAudio(): void {
  clearTimeout(startTimer);
  if (current) {
    const source = current;
    current = null;
    try {
      source.stop();
    } catch {
      // already ended
    }
  }
}

/** How loud the voice is right now, from 0 to about 1. */
export function audioLevel(): number {
  if (!analyser || !current) return 0;
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}
