// The character as a layered 2.5D rig. No layer ships with this repo:
// each one is generated for the character (Gemini / Nano Banana or the
// built-in image model) on the master image's own canvas — one part per
// full-canvas layer, face parts on a square head crop — keyed from the
// solid background, verified by stacking back onto the master, and placed
// at the assets/rig/ paths in client/assets-required.json before building
// (see skills/muse-talk/references/live2d.md). Stacking the approved
// layers reproduces the master pixel-for-pixel. Watch for enclosed
// background holes keying cannot reach (e.g. between braid knots): scan
// for opaque near-background components on a dark backdrop and recolor or
// clear them, keeping size/bbox unchanged. No mesh warping and no face
// deformation. The head may tilt as one rigid piece by a few degrees
// around the neck pivot (thinking, shy, sleepy, a poke), with every head
// layer translated/rotated by the same rigid transform so the neck seam
// stays covered by the neck plug; it never deforms against the body.
// Emotion poses use complete arm layers generated on the master's canvas
// (sleeves included to the shoulders, verified by stacking each one back
// onto the rig), uniformly scaled about the shoulder center until sleeve
// and hand areas match the original A-pose arms, so cuffs do not change
// size between poses (see POSES). The pose layer crossfades in while the
// original arms fade out at their A-pose angle, so returning to neutral
// is a pure crossfade and sleeves never sweep the shoulder seam open.
// Neutral uses the original arms; drag uses the dangling-arms pose layer.
// Never use pose layers that are not complete arms including sleeves —
// color-extracted arms lose the sleeves and break every pose.
//
// Motion borrows control-parameter ideas from Live2D-style rigs: damped
// pendulum chains for hair/braids/tail/ears (tips lag roots), asymmetric
// auto-blink with occasional double blinks, sine breathing, mouth shapes
// driven by the real voice level, exponential smoothing between emotions.
// Emotion is a parameter set, not a picture swap: eyes, brows, mouth,
// arms, ears and tail carry it — never the head or neck.
import { useEffect, useRef, type RefObject } from "react";
import { audioLevel, audioProgress, type Emotion, type GestureName, type Mood } from "../core/talk";
import armL from "./assets/rig/arm_l.webp";
import armR from "./assets/rig/arm_r.webp";
import backHair from "./assets/rig/back_hair.webp";
import body from "./assets/rig/body.webp";
import braidL from "./assets/rig/braid_l.webp";
import braidR from "./assets/rig/braid_r.webp";
import browsAngry from "./assets/rig/brows_angry.webp";
import browsNeutral from "./assets/rig/brows_neutral.webp";
import browsSad from "./assets/rig/brows_sad.webp";
import earL from "./assets/rig/ear_l.webp";
import earR from "./assets/rig/ear_r.webp";
import eyesClosed from "./assets/rig/eyes_closed.webp";
import eyesHappy from "./assets/rig/eyes_happy.webp";
import eyesOpen from "./assets/rig/eyes_open.webp";
import face from "./assets/rig/face.webp";
import frontHair from "./assets/rig/front_hair.webp";
import glasses from "./assets/rig/glasses.webp";
import hairclip from "./assets/rig/hairclip.webp";
import mouthClosed from "./assets/rig/mouth_closed.webp";
import mouthPout from "./assets/rig/mouth_pout.webp";
import mouthSmall from "./assets/rig/mouth_small.webp";
import mouthWide from "./assets/rig/mouth_wide.webp";
import neck from "./assets/rig/neck.webp";
import poseAngry from "./assets/rig/pose_angry.webp";
import poseDrag from "./assets/rig/pose_drag.webp";
import poseHappy from "./assets/rig/pose_happy.webp";
import poseLaugh from "./assets/rig/pose_laugh.webp";
import poseSad from "./assets/rig/pose_sad.webp";
import poseShy from "./assets/rig/pose_shy.webp";
import poseSleepy from "./assets/rig/pose_sleepy.webp";
import poseStretch from "./assets/rig/pose_stretch.webp";
import poseSurprised from "./assets/rig/pose_surprised.webp";
import poseThinking from "./assets/rig/pose_thinking.webp";
import poseTroubled from "./assets/rig/pose_troubled.webp";
import shoulderL from "./assets/rig/shoulder_l.webp";
import shoulderR from "./assets/rig/shoulder_r.webp";
import tail from "./assets/rig/tail.webp";
import whiskers from "./assets/rig/whiskers.webp";

// Placement on the 1328x2004 rig canvas (master 1536x2048 cropped at
// 104,44): [centerX, topY, width], measured from each layer's keyed bbox.
// Every layer was generated on the master's own canvas, so these are the
// original pixel positions, not hand-tuned guesses.
type Part = { src: string; cx: number; y: number; w: number; h?: number; pivot?: string };
const PARTS = {
  tail: { src: tail, cx: 1006, y: 670, w: 350, pivot: "4% 97%" },
  backHair: { src: backHair, cx: 664, y: 64, w: 484, h: 427, pivot: "50% 4%" },
  body: { src: body, cx: 664, y: 347, w: 870 },
  // Neck plug: the body's own neck column, duplicated under the body.
  // It never transforms — head, neck and body are one locked stack.
  neck: { src: neck, cx: 664, y: 347, w: 88, pivot: "50% 100%" },
  // Shoulder caps: each sleeve root duplicated with a feathered lower edge,
  // turning at a fraction of the arm angle so the sleeve seam never opens.
  shoulderL: { src: shoulderL, cx: 456, y: 511, w: 192, pivot: "83% 22%" },
  shoulderR: { src: shoulderR, cx: 872, y: 511, w: 192, pivot: "17% 22%" },
  armL: { src: armL, cx: 324, y: 511, w: 460, pivot: "94% 5%" },
  armR: { src: armR, cx: 1006, y: 511, w: 456, pivot: "6% 5%" },
  earL: { src: earL, cx: 488, y: 93, w: 189, h: 157, pivot: "89% 50%" },
  earR: { src: earR, cx: 838, y: 93, w: 194, h: 198, pivot: "11% 39%" },
  braidL: { src: braidL, cx: 523, y: 236, w: 202, h: 415, pivot: "57% 3%" },
  braidR: { src: braidR, cx: 791, y: 297, w: 182, h: 350, pivot: "53% 4%" },
  face: { src: face, cx: 664, y: 185, w: 252, h: 295 },
  eyesOpen: { src: eyesOpen, cx: 664, y: 301, w: 264, h: 63 },
  eyesClosed: { src: eyesClosed, cx: 664, y: 324, w: 249, h: 33 },
  eyesHappy: { src: eyesHappy, cx: 664, y: 308, w: 266, h: 41 },
  browsNeutral: { src: browsNeutral, cx: 664, y: 256, w: 240, h: 29 },
  browsAngry: { src: browsAngry, cx: 664, y: 265, w: 222, h: 38 },
  browsSad: { src: browsSad, cx: 664, y: 245, w: 237, h: 34 },
  mouthClosed: { src: mouthClosed, cx: 664, y: 411, w: 62, h: 16 },
  mouthSmall: { src: mouthSmall, cx: 664, y: 400, w: 62, h: 41 },
  mouthWide: { src: mouthWide, cx: 664, y: 393, w: 83, h: 59 },
  mouthPout: { src: mouthPout, cx: 664, y: 400, w: 62, h: 41 },
  frontHair: { src: frontHair, cx: 664, y: 64, w: 484, h: 436, pivot: "50% 5%" },
  whiskers: { src: whiskers, cx: 664, y: 366, w: 288, h: 64 },
  glasses: { src: glasses, cx: 664, y: 310, w: 307, h: 121 },
  hairclip: { src: hairclip, cx: 766, y: 191, w: 108, h: 55, pivot: "30% 50%" },
} satisfies Record<string, Part>;
type PartName = keyof typeof PARTS;

// Emotion arm poses, same placement convention as PARTS. Each was
// generated full-canvas, scaled to the master (1536x2048), cropped to
// the rig canvas and keyed from white; cx/y/w are the keyed bbox. The
// pivot is the shoulder center (664,545) in the layer's own percent,
// so the small sway rotation turns around the sleeve roots.
//
// Size normalization: the generated layers were not all drawn at the
// master's scale — measured by mint-plaid sleeve area (original A
// arms: 24101px) happy's sleeves were +43%, surprised +17%, stretch
// -18%, so the cuff visibly grew/shrank between poses. Each pose is
// therefore uniformly scaled about the shoulder center (664,545) by
// s = (sleeve-area scale)^0.7 * (paw-area scale)^0.3 against the
// original arms (paw area 50213px), which keeps the sleeve roots
// registered on the shoulders while bringing every cuff to the same
// size; cx/y/w below already include s (happy 0.866, laugh 0.971,
// shy 1.047, surprised 0.930, angry 0.982, troubled 0.985, stretch
// 1.070, drag 1.019; sleepy/sad measured within 1% and are unscaled;
// thinking was regenerated separately, see its entry below).
// Verified by compositing each
// scaled pose back onto the rig: no shoulder gap, no paw over face.
const POSES = {
  happy: { src: poseHappy, cx: 664, y: 173, w: 1068, pivot: "50% 74.3%" },
  laugh: { src: poseLaugh, cx: 751, y: 473, w: 784, pivot: "38.9% 13%" },
  shy: { src: poseShy, cx: 664, y: 514, w: 648, pivot: "50.1% 8.3%" },
  surprised: { src: poseSurprised, cx: 664, y: 153, w: 1073, pivot: "50% 79.6%" },
  angry: { src: poseAngry, cx: 664, y: 508, w: 726, pivot: "49.9% 6.4%" },
  troubled: { src: poseTroubled, cx: 664, y: 429, w: 1010, pivot: "50% 27.3%" },
  sleepy: { src: poseSleepy, cx: 758, y: 291, w: 956, pivot: "40.2% 29.3%" },
  sad: { src: poseSad, cx: 664, y: 511, w: 754, pivot: "50% 4.4%" },
  stretch: { src: poseStretch, cx: 664, y: 14, w: 1093, pivot: "50% 79.4%" },
  // Banana-regenerated chin-rest layer (second regeneration): the
  // first one's paw sat center-front covering her neck and bow and
  // its vertical puff sleeves plus the shoulder caps read as a short
  // neck and wide shoulders. This one rests the paw under the left
  // side of her jaw with neck and bow visible and the sleeves
  // sloping close to the torso; keyed from white and scaled as one
  // piece to w=580, paw top at y=460 touching her jaw, elbow
  // resting on the folded paw. The shoulder caps fade out once it
  // is established (see POSE_SHOULDER_CAPS): the right cap's cuff
  // peeked out beside this layer's narrower sleeve as a second
  // cuff, and the sleeve roots stay covered without it. Verified by
  // compositing at head tilt -2.5 degrees (toward the paw) and at
  // the crossfade midpoint back to the A-pose arms.
  thinking: { src: poseThinking, cx: 632, y: 460, w: 580, pivot: "55.5% 16.3%" },
  // Banana-regenerated dangling arms for being carried: sleeves point
  // down at the shoulders, forearms hang vertical in front of the
  // skirt. Scaled 0.94 as one piece, then 1.019 by the size
  // normalization above; sleeve roots already registered on the
  // shoulders, and the caps stay off once the pose is established
  // (their lace peeked out beside these sleeves as detached bits).
  drag: { src: poseDrag, cx: 664, y: 520, w: 581, pivot: "50% 2.9%" },
} satisfies Record<string, Part>;
type PoseName = keyof typeof POSES;
const POSE_NAMES = Object.keys(POSES) as PoseName[];
// Neutral keeps the original arms; every other emotion has a pose.
const EMOTION_POSE: Partial<Record<Emotion, PoseName>> = {
  happy: "happy", laugh: "laugh", shy: "shy", surprised: "surprised",
  sad: "sad", angry: "angry", thinking: "thinking",
  troubled: "troubled", sleepy: "sleepy",
};
// Shoulder caps under the pose layer. The generated pose sleeves are
// narrow vertical tubes; where the arm hangs or folds (sad) the
// sleeve detached from the shoulder and the upper-arm skin column
// showed. Keeping the original sleeve-root caps visible under those
// poses widens the sleeve back to the shoulder (verified per pose at
// shoulder zoom). Where the sleeves point sideways/up (happy,
// surprised, stretch, drag) the caps would peek out below as a ghost
// sleeve, so they fade out there; thinking too — its regenerated
// sleeves are narrow and sit inside the caps, so the right cap's
// cuff and lace showed beside the pose cuff as an overlapping
// second cuff, while the sleeve roots stay covered without caps
// (verified by compositing with and without them). The caps fade
// out only once that pose is fully established. During any
// transition the caps stay fully opaque and
// registered on the shoulder, so the sleeve root/cuff area is always
// solid instead of a semi-transparent double cuff.
const POSE_SHOULDER_CAPS: Record<PoseName, number> = {
  happy: 0, laugh: 1, shy: 1, surprised: 0, angry: 1,
  troubled: 1, sleepy: 1, sad: 1, stretch: 0, thinking: 0, drag: 0,
};

// Head layers tilt as one rigid piece around this neck pivot (canvas px).
const NECK = { x: 664, y: 525 };

// Emotion as parameters. Angles in degrees. There is deliberately no
// head tilt / head offset / body offset parameter: the neck seam must
// not move, so emotion reads through eyes, brows, mouth, blush, arms,
// ear droop, pendulum sway, breathing rate and tail wag only.
type Params = {
  eyeHappy: number; eyeOpen: number;
  browAngry: number; browSad: number;
  mouth: [number, number, number, number]; // closed, small, wide, pout
  blush: number;
  earDroop: number;
  sway: number; breathHz: number; tailWag: number;
  // Rigid head tilt in degrees (positive = her left / viewer right down).
  headTilt: number;
  // Whole-figure bounce in canvas px at full voice / stomp rhythm.
  bounce: number;
};
const P = (p: Partial<Params>): Params => ({
  eyeHappy: 0, eyeOpen: 1, browAngry: 0, browSad: 0,
  mouth: [1, 0, 0, 0], blush: 0.55,
  earDroop: 0, sway: 1,
  breathHz: 0.24, tailWag: 1, headTilt: 0, bounce: 0, ...p,
});
const EMOTION_PARAMS: Record<Emotion, Params> = {
  neutral: P({}),
  happy: P({ eyeHappy: 1, mouth: [0, 0.25, 0.75, 0], blush: 0.85, earDroop: -5, tailWag: 2.2, headTilt: -3, bounce: 10 }),
  laugh: P({ eyeHappy: 1, mouth: [0, 0, 1, 0], blush: 0.9, earDroop: -6, sway: 1.6, tailWag: 3, headTilt: -4, bounce: 15 }),
  shy: P({ eyeOpen: 0.5, browSad: 0.45, mouth: [0.25, 0.75, 0, 0], blush: 1, earDroop: 8, sway: 0.6, tailWag: 0.5, headTilt: 4.5 }),
  // Surprised does not scale the eye layer: scaling it pushed the irises
  // outward past the glasses and read as wall-eyed. Arms, ears and
  // mouth carry it.
  surprised: P({ mouth: [0, 0.2, 0.8, 0], blush: 0.5, earDroop: -9, sway: 0.4, tailWag: 1.6, bounce: 6 }),
  sad: P({ eyeOpen: 0.68, browSad: 1, mouth: [0, 0, 0.15, 0.85], blush: 0.4, earDroop: 13, sway: 0.45, breathHz: 0.16, tailWag: 0.25, headTilt: 3.5 }),
  angry: P({ browAngry: 1, mouth: [0, 0.15, 0, 0.85], blush: 0.65, earDroop: 15, sway: 0.5, breathHz: 0.42, tailWag: 2.6, headTilt: -2, bounce: 7 }),
  // Thinking: chin-rest pose layer (see POSES), head tilted toward
  // the paw on the viewer's left (negative tilt; +5.5 tilted away
  // from it and left the paw floating), worried brows.
  thinking: P({ eyeOpen: 0.8, browSad: 0.4, mouth: [0.2, 0.3, 0, 0.5], earDroop: 3, sway: 0.7, headTilt: -2.5 }),
  troubled: P({ eyeOpen: 0.8, browSad: 1, mouth: [0.15, 0.85, 0, 0], blush: 0.75, earDroop: 9, sway: 2.3, breathHz: 0.34, tailWag: 0.7, headTilt: -4, bounce: 5 }),
  sleepy: P({ eyeOpen: 0.04, browSad: 0.3, mouth: [0.45, 0.55, 0, 0], blush: 0.5, earDroop: 12, sway: 1.9, breathHz: 0.13, tailWag: 0.3, headTilt: 6 }),
};
// Picked up and carried (Stage.tsx drags the whole figure rigidly): the
// startled face — eyes wide and unblinking, worried brows, open mouth.
// It overrides the sentence emotion until she springs back home.
const DRAG_PARAMS: Params = P({
  browSad: 0.55, mouth: [0, 0.35, 0.65, 0], blush: 0.7,
  // Like a cat picked up: the dangling-arms pose layer (see POSES)
  // hangs limp down her front, ears flatten, tail hangs.
  earDroop: 19, sway: 0.3, breathHz: 0.5, tailWag: 0.4,
});

// Kana -> mouth shape. a: wide, i/e: small, u/o: pout, n/small tsu: closed.
const VISEME: Record<string, number> = {};
for (const [shape, kana] of [
  [2, "あかさたなはまやらわがざだばぱぁゃ"],
  [1, "いきしちにひみりぎじぢびぴぃぇえけせてねへめれげぜでべぺ"],
  [3, "うくすつぬふむゆるぐずづぶぷぅゅおこそとのほもよろをごぞどぼぽぉょ"],
  [0, "んっー、。！？!?・…"],
] as const) for (const k of kana) VISEME[k] = shape;

function visemesOf(spoken: string | null): number[] {
  if (!spoken) return [];
  const out: number[] = [];
  for (const ch of spoken) {
    const code = ch.codePointAt(0) ?? 0;
    const hira = code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
    const v = VISEME[hira];
    if (v !== undefined) out.push(v);
  }
  return out;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
// Eye layers swap, they do not crossfade: a slow blend of the open and
// happy/closed drawings shows two pairs of eyes at once and reads as
// cross-eyed while she talks. Mapping the gliding parameter through this
// steep curve keeps the swap to a frame or two. Eye layers also never get
// a transform — no scale, no translation — so the irises stay registered
// on the face and inside the glasses.
const snap = (v: number, at = 0.5) => clamp((v - at) / 0.08 + 0.5);
// Exponential glide with a fixed time constant, so a large emotion change
// eases over the same ~3*tau as a small one instead of snapping.
const approach = (cur: number, target: number, dt: number, tau: number) => {
  if (!(dt > 0) || !Number.isFinite(target)) return cur;
  return cur + (target - cur) * (1 - Math.exp(-dt / tau));
};
// Damped pendulum/spring chain link.
type Chain = { a: number; v: number };
const chain = (): Chain => ({ a: 0, v: 0 });
function stepChain(c: Chain, target: number, stiffness: number, damping: number, dt: number, max = 16) {
  c.v += ((target - c.a) * stiffness - c.v * damping) * dt;
  c.v = clamp(c.v, -260, 260);
  c.a = clamp(c.a + c.v * dt, -max, max);
  return c.a;
}

export function Rig({
  mood, emotion, spoken, voiceSource, pokeSignal, scared, dragMotion, gesture,
}: {
  mood: Mood;
  emotion: Emotion;
  spoken: string | null;
  voiceSource: string | null;
  pokeSignal: number;
  // Held in the air (or springing back): startled face overrides emotion.
  scared: boolean;
  // Whole-figure drag velocity in px/s, written by Stage's spring.
  dragMotion: RefObject<{ vx: number; vy: number }>;
  // Latest one-shot gesture (pat, land, stretch, ...).
  gesture: { name: GestureName; seq: number } | null;
}) {
  const layers = useRef(new Map<string, HTMLImageElement>());
  const rootRef = useRef<HTMLDivElement | null>(null);
  const live = useRef({ mood, emotion, spoken, voiceSource, scared, gesture });
  live.current = { mood, emotion, spoken, voiceSource, scared, gesture };
  const pokeRef = useRef(pokeSignal);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const img = (n: PartName) => layers.current.get(n);
    const setT = (el: HTMLElement | undefined, t: string) => { if (el) el.style.transform = t; };
    const setO = (el: HTMLElement | undefined, o: number) => { if (el) el.style.opacity = clamp(o).toFixed(3); };

    if (reduced) {
      const apply = () => {
        const p = live.current.scared ? DRAG_PARAMS : EMOTION_PARAMS[live.current.emotion];
        const happy = snap(p.eyeHappy);
        const closed = snap(0.32 - p.eyeOpen, 0);
        setO(img("eyesHappy"), happy);
        setO(img("eyesOpen"), (1 - happy) * (1 - closed));
        setO(img("eyesClosed"), (1 - happy) * closed);
        const browAngry = snap(p.browAngry);
        const browSad = snap(p.browSad) * (1 - browAngry);
        setO(img("browsAngry"), browAngry);
        setO(img("browsSad"), browSad);
        setO(img("browsNeutral"), 1 - browAngry - browSad);
        setO(img("mouthClosed"), p.mouth[0]); setO(img("mouthSmall"), p.mouth[1]);
        setO(img("mouthWide"), p.mouth[2]); setO(img("mouthPout"), p.mouth[3]);
        setO(img("whiskers"), 0.82 + p.blush * 0.18);
        const pose = live.current.scared ? "drag" : EMOTION_POSE[live.current.emotion] ?? null;
        // Original arms stay at the A-pose angle; the pose layer (or
        // neutral) is what shows, so nothing sweeps at the shoulder.
        setT(img("armL"), "rotate(0deg)");
        setT(img("armR"), "rotate(0deg)");
        for (const n of POSE_NAMES) setO(layers.current.get(`pose:${n}`), n === pose ? 1 : 0);
        const armO = pose ? 0 : 1;
        setO(img("armL"), armO); setO(img("armR"), armO);
        // Shoulder caps stay under poses that need them (see
        // POSE_SHOULDER_CAPS), unrotated so they register on the shoulder.
        const capO = pose ? POSE_SHOULDER_CAPS[pose] : 1;
        setO(img("shoulderL"), capO); setO(img("shoulderR"), capO);
        setT(img("shoulderL"), "rotate(0deg)");
        setT(img("shoulderR"), "rotate(0deg)");
        setT(img("earL"), `rotate(${(-p.earDroop).toFixed(2)}deg)`);
        setT(img("earR"), `rotate(${p.earDroop.toFixed(2)}deg)`);
      };
      apply();
      const id = setInterval(apply, 150);
      return () => clearInterval(id);
    }

    // --- state ---
    let params: Params = { ...EMOTION_PARAMS[live.current.emotion], mouth: [...EMOTION_PARAMS[live.current.emotion].mouth] as Params["mouth"] };
    let lastEmotion = live.current.emotion;
    let level = 0, mouthWeights: [number, number, number, number] = [1, 0, 0, 0];
    let visemeList: number[] = [], visemeAt = 0, lastSpoken: string | null = null;
    let breathPhase = Math.random() * 6;
    let nextBlink = performance.now() + 1400 + Math.random() * 2600;
    let blinkStart = -1, blinkAgain = false;
    let nextTwitch = performance.now() + 5000 + Math.random() * 7000;
    const chains = {
      frontHair: chain(), backHair: chain(), braidL: chain(), braidR: chain(),
      tail: chain(), earL: chain(), earR: chain(), armL: chain(), armR: chain(),
    };
    let lastPoke = pokeRef.current;
    let lastScared = live.current.scared;
    // Head tilt and one-shot gesture state. A gesture may hold an arm
    // pose for a moment (stretch, yawn, pat...), overriding the
    // emotion's pose until it expires. The original arms themselves
    // never leave the A-pose angle (see the arm glide below).
    let gesturePose: { name: PoseName; until: number } | null = null;
    const poseWeights = Object.fromEntries(POSE_NAMES.map((n) => [n, 0])) as Record<PoseName, number>;
    // Shoulder-cap opacity, glided separately so the caps can stay
    // solid through transitions (see POSE_SHOULDER_CAPS).
    let capOpacity = 1;
    let headTilt = 0, headImpulse = 0, headImpulseV = 0;
    let bounceY = 0, bounceV = 0, squash = 0, squashV = 0, stretch = 0;
    let patUntil = 0, yawnUntil = 0, lookUntil = 0, lookDir = 1, shakeUntil = 0;
    let lastGestureSeq = live.current.gesture?.seq ?? 0;

    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = clamp((now - prev) / 1000, 0, 0.05);
      prev = now;
      const t = now / 1000;
      const { mood: moodNow, emotion: emoNow, spoken: spokenNow, voiceSource: srcNow, scared: scaredNow, gesture: gestureNow } = live.current;
      const target = scaredNow ? DRAG_PARAMS : EMOTION_PARAMS[emoNow];

      if (scaredNow !== lastScared) {
        lastScared = scaredNow;
        if (scaredNow) {
          // Grabbed: a startle flick through ears, braids, hair and tail.
          chains.earL.v -= 260; chains.earR.v -= 240;
          chains.braidL.v += 80; chains.braidR.v -= 80;
          chains.frontHair.v += 45;
          chains.tail.v += 130;
        } else {
          // Home again: a relieved blink, pendulums settle on their own.
          blinkStart = -1;
          nextBlink = now + 140;
        }
      }

      if (emoNow !== lastEmotion) {
        // Emotion entrance: ears flick, and bright emotions hop a little
        // as the arms glide to the new emotion's angles.
        chains.earL.v -= 60; chains.earR.v -= 60;
        if (emoNow === "surprised" || emoNow === "happy" || emoNow === "laugh") {
          chains.braidL.v += 35; chains.braidR.v -= 35;
          chains.tail.v += 60;
          bounceV -= emoNow === "surprised" ? 260 : 170;
        }
        if (emoNow === "angry") squashV -= 0.9;
        lastEmotion = emoNow;
      }
      if (pokeRef.current !== lastPoke) {
        // A poke flicks ears, braids, front hair and tail; head and body
        // stay locked together and do not jump.
        lastPoke = pokeRef.current;
        chains.earL.v -= 190; chains.earR.v -= 170;
        chains.braidL.v += 55; chains.braidR.v -= 55;
        chains.frontHair.v += 30;
        chains.tail.v += 90;
      }

      if (gestureNow && gestureNow.seq !== lastGestureSeq) {
        lastGestureSeq = gestureNow.seq;
        // One-shot reactions. Everything is an impulse into the springs
        // below, so they compose with breathing, arms and voice.
        switch (gestureNow.name) {
          case "pat":
            patUntil = now + 1600;
            gesturePose = { name: "shy", until: now + 1600 };
            headImpulseV += 26;
            bounceV += 60;
            chains.earL.v += 150; chains.earR.v += 150;
            blinkStart = -1; nextBlink = now + 120;
            break;
          case "face":
            gesturePose = { name: "troubled", until: now + 900 };
            lookDir = -lookDir;
            headImpulseV += lookDir * 90;
            chains.earL.v -= 120; chains.earR.v -= 120;
            chains.braidL.v += lookDir * 60; chains.braidR.v += lookDir * 60;
            break;
          case "body":
            gesturePose = { name: "surprised", until: now + 800 };
            bounceV -= 330;
            chains.earL.v -= 170; chains.earR.v -= 170;
            chains.tail.v += 110;
            break;
          case "grab":
            chains.earL.v -= 220; chains.earR.v -= 220;
            chains.braidL.v += 70; chains.braidR.v -= 70;
            chains.tail.v += 120;
            break;
          case "land":
            gesturePose = { name: "surprised", until: now + 750 };
            squashV -= 2.6;
            bounceV += 90;
            chains.braidL.v += 90; chains.braidR.v -= 90;
            chains.frontHair.v += 70;
            chains.tail.v += 100;
            blinkStart = -1; nextBlink = now + 100;
            break;
          case "rapid":
            gesturePose = { name: "angry", until: now + 900 };
            shakeUntil = now + 700;
            headImpulseV += 70;
            chains.earL.v += 160; chains.earR.v += 160;
            break;
          case "stretch":
            gesturePose = { name: "stretch", until: now + 2600 };
            stretch = 1;
            chains.earL.v -= 60; chains.earR.v -= 60;
            break;
          case "yawn":
            yawnUntil = now + 2100;
            gesturePose = { name: "sleepy", until: now + 2100 };
            break;
          case "braid":
            gesturePose = { name: "sleepy", until: now + 3200 };
            headImpulseV += 30;
            chains.braidR.v -= 50;
            break;
          case "look":
            lookDir = -lookDir;
            lookUntil = now + 2400;
            chains.earL.v -= 90;
            break;
          case "hum":
            gesturePose = { name: "happy", until: now + 3000 };
            bounceV -= 130;
            chains.tail.v += 80;
            break;
        }
      }

      // Glide every emotion parameter. The startle snaps faster.
      const tau = scaredNow ? 0.09 : moodNow === "speaking" ? 0.15 : 0.22;
      // There is deliberately no arm-angle parameter: emotion arms
      // are the pose layers, and the original arms stay at the
      // A-pose angle (breathing swing only, below), showing only in
      // neutral and during the crossfade. Rotating the hidden
      // originals to an emotion angle meant returning to A swept
      // the visible sleeves around the shoulder (cuff seam opening,
      // double cuff) while they rotated back; staying at A makes
      // every transition a pure crossfade between two registered
      // sleeve roots.
      params = {
        eyeHappy: approach(params.eyeHappy, target.eyeHappy, dt, tau),
        eyeOpen: approach(params.eyeOpen, target.eyeOpen, dt, tau),
        browAngry: approach(params.browAngry, target.browAngry, dt, tau),
        browSad: approach(params.browSad, target.browSad, dt, tau),
        mouth: params.mouth,
        blush: approach(params.blush, target.blush, dt, 0.3),
        earDroop: approach(params.earDroop, target.earDroop, dt, tau),
        sway: approach(params.sway, target.sway, dt, 0.4),
        breathHz: approach(params.breathHz, target.breathHz, dt, 0.5),
        tailWag: approach(params.tailWag, target.tailWag, dt, 0.3),
        headTilt: approach(params.headTilt, target.headTilt, dt, 0.28),
        bounce: approach(params.bounce, target.bounce, dt, 0.3),
      };

      // Voice level; a synthetic syllable envelope when she speaks as text.
      const raw = moodNow === "speaking" ? audioLevel() : 0;
      const synthetic = moodNow === "speaking" && srcNow === "text"
        ? 0.32 + 0.3 * Math.max(0, Math.sin(t * 13.5)) * (0.6 + 0.4 * Math.sin(t * 2.7))
        : 0;
      const rawLevel = Math.max(raw, synthetic);
      level += (rawLevel - level) * (rawLevel > level ? 0.6 : 0.16);
      if (level < 0.004) level = 0;

      // Mouth: viseme shape from the Japanese line, openness from the voice.
      if (spokenNow !== lastSpoken) {
        lastSpoken = spokenNow;
        visemeList = visemesOf(spokenNow);
        visemeAt = now;
      }
      let mouthTarget: [number, number, number, number];
      if (moodNow === "speaking") {
        // Mouth shapes follow the audio clock when there is a voice, so a
        // delayed or short clip cannot drift from the visemes; text mode
        // falls back to a fixed syllable pace.
        const progress = audioProgress();
        const idx = progress !== null && visemeList.length
          ? Math.min(visemeList.length - 1, Math.floor(progress * visemeList.length))
          : Math.min(visemeList.length - 1, Math.floor((now - visemeAt) / 118));
        const shape = visemeList.length ? (visemeList[Math.max(0, idx)] ?? 1) : 1;
        const open = clamp(level * 1.9);
        mouthTarget = [0, 0, 0, 0];
        if (open < 0.14 || shape === 0) mouthTarget[0] = 1;
        else if (shape === 2) { mouthTarget[2] = clamp((open - 0.35) / 0.4); mouthTarget[1] = 1 - mouthTarget[2]; }
        else if (shape === 3) { mouthTarget[3] = clamp(open * 1.4); mouthTarget[1] = 1 - mouthTarget[3]; }
        else mouthTarget[1] = 1;
        // Laughing / angry lines keep their character while speaking.
        if (emoNow === "laugh") mouthTarget = [0, 0.15, 0.85, 0];
        if (emoNow === "angry" && open >= 0.14) mouthTarget = [0, 0.35, 0, 0.65];
      } else {
        mouthTarget = target.mouth;
      }
      if (now < yawnUntil && moodNow !== "speaking") {
        // A yawn: mouth opens wide, holds, closes.
        const phase = 1 - (yawnUntil - now) / 2100;
        const open = Math.sin(Math.min(1, phase) * Math.PI);
        mouthTarget = [1 - open, 0, open, 0];
      }
      for (let i = 0; i < 4; i++) {
        mouthWeights[i] = approach(mouthWeights[i] ?? 0, mouthTarget[i] ?? 0, dt, 0.045);
      }
      setO(img("mouthClosed"), mouthWeights[0]);
      setO(img("mouthSmall"), mouthWeights[1]);
      setO(img("mouthWide"), mouthWeights[2]);
      setO(img("mouthPout"), mouthWeights[3]);

      // Blink: asymmetric, ~16% double. The closed layer swaps in for the
      // middle of the blink with only a ~20ms edge, instead of crossfading
      // over the open irises (which ghosted into a second pair of eyes).
      // The emotion's eyeOpen only picks the resting state (sleepy rests
      // closed); it no longer stretches the blink.
      // No blinking while carried — eyes stay wide until she is home.
      if (scaredNow) {
        blinkStart = -1;
        nextBlink = now + 900;
      } else if (blinkStart < 0 && now >= nextBlink) {
        blinkStart = now;
        blinkAgain = Math.random() < 0.16;
      }
      let blinkClosed = 0;
      if (blinkStart >= 0) {
        const phase = (now - blinkStart) / 230;
        if (phase >= 1) {
          if (blinkAgain) { blinkAgain = false; blinkStart = now; }
          else { blinkStart = -1; nextBlink = now + 1700 + Math.random() * 3400; }
        } else {
          blinkClosed = clamp(Math.min((phase - 0.18) / 0.09, (0.82 - phase) / 0.09));
        }
      }
      const happyEyes = now < patUntil ? 1 : snap(params.eyeHappy);
      const closedEyes = Math.max(snap(0.32 - params.eyeOpen, 0), blinkClosed, now < yawnUntil ? 1 : 0);
      setO(img("eyesHappy"), happyEyes);
      setO(img("eyesOpen"), (1 - happyEyes) * (1 - closedEyes));
      setO(img("eyesClosed"), (1 - happyEyes) * closedEyes);
      // Brows swap like the eyes: crossfading three brow drawings at
      // different heights showed all of them at once.
      const browAngry = snap(params.browAngry);
      const browSad = snap(params.browSad) * (1 - browAngry);
      setO(img("browsAngry"), browAngry);
      setO(img("browsSad"), browSad);
      setO(img("browsNeutral"), clamp(1 - browAngry - browSad));
      setO(img("whiskers"), 0.82 + params.blush * 0.18);

      // Idle life: ear twitches and breathing. The head only tilts as
      // one rigid piece by a few degrees (see headT below); it never
      // translates against the body or deforms, so the neck seam and
      // the irises-in-glasses registration hold.
      if (now >= nextTwitch) {
        nextTwitch = now + 4500 + Math.random() * 8000;
        const ear = Math.random() < 0.5 ? chains.earL : chains.earR;
        ear.v -= 120 + Math.random() * 90;
        if (Math.random() < 0.4) chains.tail.v += 70;
      }
      breathPhase += dt * params.breathHz * Math.PI * 2;
      const breath = Math.sin(breathPhase);
      // A gentle idle drift that only drives the hair/braid pendulums.
      const swayAngle = Math.sin(t * 0.55) * 0.55 * params.sway + Math.sin(t * 0.23 + 1.7) * 0.4 * params.sway;
      // Breathing rise/fall (~1.6 canvas px on the 2004-tall rig),
      // applied to the root with the gesture springs below.
      const rootY = breath * 1.6;

      // Pendulum chains: driven by the idle drift and voice level, tips
      // lagging their roots. None of them moves the head or neck. While
      // she is carried, the whole-figure drag velocity (Stage's spring)
      // throws the braids, hair, ears and tail against the motion, and
      // being lifted presses the ears down and makes them tremble. Velocity is normalised by her on-screen height so
      // the feel is the same at any window size.
      const figH = rootRef.current?.clientHeight || 600;
      const dragVx = clamp((dragMotion.current?.vx ?? 0) / figH, -2.5, 2.5);
      const dragVy = clamp((dragMotion.current?.vy ?? 0) / figH, -2.5, 2.5);
      if (scaredNow || Math.abs(dragVx) > 0.02) {
        chains.braidL.v -= dragVx * dt * 300;
        chains.braidR.v -= dragVx * dt * 300;
        chains.frontHair.v -= dragVx * dt * 160;
        chains.backHair.v -= dragVx * dt * 120;
        chains.tail.v -= dragVx * dt * 220;
        chains.earL.v -= dragVx * dt * 70;
        chains.earR.v -= dragVx * dt * 70;
      }
      const braidDrag = clamp(-dragVx * 9, -13, 13);
      const earLift = clamp(-dragVy * 5, -4, 8);
      const earTremble = scaredNow ? Math.sin(t * 28) * 1.3 : 0;
      const frontHairA = stepChain(chains.frontHair, swayAngle * 0.35 + braidDrag * 0.3, 55, 7.5, dt, 5);
      const backHairA = stepChain(chains.backHair, Math.sin(t * 0.55 - 0.9) * 0.8 * params.sway + braidDrag * 0.4, 34, 6, dt, 7);
      const braidLA = stepChain(chains.braidL, Math.sin(t * 1.15) * 1.5 * params.sway - level * 2 + braidDrag, 42, 5.6, dt, 11);
      const braidRA = stepChain(chains.braidR, Math.sin(t * 1.15 + 0.55) * 1.5 * params.sway + level * 2 + braidDrag, 42, 5.6, dt, 11);
      const tailDroop = scaredNow ? 16 : 0;
      const tailA = stepChain(chains.tail, tailDroop + Math.sin(t * (1.6 + params.tailWag * 0.9)) * 4.5 * params.tailWag + braidDrag * 0.8, 38, 5.2, dt, 30);
      const patDroop = now < patUntil ? 11 : 0;
      const earLA = stepChain(chains.earL, params.earDroop + patDroop + earLift + earTremble, 130, 8.5, dt, 27);
      const earRA = stepChain(chains.earR, params.earDroop + patDroop + earLift - earTremble, 130, 8.5, dt, 27);
      // Original arms: A-pose plus a breathing swing only. Waving,
      // flailing and limp sway belong to the pose layers (poseSway
      // below); moving the hidden originals would put them out of
      // register for the crossfade back to neutral.
      const armSwing = Math.sin(breathPhase - 0.7) * 1.0 + level * 1.5;
      const armLA = clamp(stepChain(chains.armL, armSwing, 26, 10.5, dt, 44), -38, 40);
      const armRA = clamp(stepChain(chains.armR, -armSwing, 26, 10.5, dt, 44), -38, 40);

      // Arm pose crossfade. The active pose (gesture first, then the
      // emotion's) glides in while the others and the original arms
      // glide out with the same time constant. Display opacity uses a
      // ^0.65 curve on both sides, so mid-transition both layers are
      // mostly solid (0.64 at the midpoint) instead of two half-
      // transparent pairs of arms with a see-through cuff. Carried
      // (scared) crossfades fast to the dangling-arms pose layer;
      // rotating the straight original arms inward instead turned
      // their sleeves sideways and read as broken wings.
      const activePose: PoseName | null = scaredNow
        ? "drag"
        : gesturePose && now < gesturePose.until
          ? gesturePose.name
          : EMOTION_POSE[emoNow] ?? null;
      const poseTau = scaredNow ? 0.055 : 0.065;
      let poseSum = 0;
      for (const n of POSE_NAMES) {
        poseWeights[n] = approach(poseWeights[n], n === activePose ? 1 : 0, dt, poseTau);
        if (poseWeights[n] < 0.003 && n !== activePose) poseWeights[n] = 0;
        poseSum += poseWeights[n];
      }
      const armOpacity = Math.pow(clamp(1 - poseSum), 0.65);
      setO(img("armL"), armOpacity); setO(img("armR"), armOpacity);
      // Shoulder caps: fully opaque through every transition and
      // under poses whose narrow sleeves would otherwise detach from
      // the shoulder (POSE_SHOULDER_CAPS); they fade out only once a
      // capless pose (sleeves sideways/up) is fully established, and
      // fade back in fast the moment it starts leaving, so the
      // sleeve root is never a semi-transparent double cuff. Their
      // rotation eases to zero as a pose takes over so they stay
      // registered on the shoulder.
      const capTarget = activePose && POSE_SHOULDER_CAPS[activePose] === 0 && poseWeights[activePose] > 0.92 ? 0 : 1;
      capOpacity = approach(capOpacity, capTarget, dt, capTarget > capOpacity ? 0.045 : 0.14);
      setO(img("shoulderL"), capOpacity); setO(img("shoulderR"), capOpacity);
      const capRotScale = armOpacity;
      // Pose sway: a degree or so around the shoulder center. Bright
      // poses wave with the voice, troubled flails, the rest breathe.
      const poseSway = activePose === "troubled" ? Math.sin(t * 13) * 1.1
        : activePose === "happy" || activePose === "laugh" ? Math.sin(t * 7.5) * (0.45 + level * 0.65)
        : activePose === "shy" ? Math.sin(t * 9) * 0.3
        // Carried: the dangling arms swing as one pendulum against
        // the drag motion, with a small startled tremble.
        : activePose === "drag" ? clamp(Math.sin(t * 2.1) * 1.5 + braidDrag * 0.35 + Math.sin(t * 9) * 0.4, -3.2, 3.2)
        : Math.sin(breathPhase - 0.7) * 0.25;
      for (const n of POSE_NAMES) {
        const el = layers.current.get(`pose:${n}`);
        if (!el) continue;
        setO(el, Math.pow(poseWeights[n], 0.65));
        if (poseWeights[n] > 0) setT(el, `rotate(${(n === activePose ? poseSway : 0).toFixed(2)}deg)`);
      }

      // Head tilt: emotion tilt + look-aside + gesture impulse spring,
      // plus a sleepy nod. Clamped small so the neck seam stays covered.
      headImpulseV += (-headImpulse * 90 - headImpulseV * 9) * dt;
      headImpulse = clamp(headImpulse + headImpulseV * dt, -5.5, 5.5);
      const lookTilt = now < lookUntil ? lookDir * 5 : 0;
      const nod = emoNow === "sleepy" && !scaredNow ? Math.sin(t * 0.9) * 2.2 : 0;
      const tiltTarget = scaredNow ? clamp(dragVx * 4, -4, 4) : params.headTilt + lookTilt + nod;
      headTilt = approach(headTilt, tiltTarget, dt, 0.22);
      const tilt = clamp(headTilt + headImpulse, -7.5, 7.5);
      const tiltRad = (tilt * Math.PI) / 180;
      // Rigid head transform for one layer: translate by the displacement
      // of its center rotated about the neck pivot, then rotate by the
      // tilt (plus its own pendulum angle) around its own pivot.
      const headT = (part: Part, extraDeg: number) => {
        const cx = part.cx, cy = part.y + (part.h ?? 0) / 2;
        const dx0 = cx - NECK.x, dy0 = cy - NECK.y;
        const dx = dx0 * Math.cos(tiltRad) - dy0 * Math.sin(tiltRad) - dx0;
        const dy = dx0 * Math.sin(tiltRad) + dy0 * Math.cos(tiltRad) - dy0;
        return `translate(calc(${dx.toFixed(1)} * var(--rig-u)), calc(${dy.toFixed(1)} * var(--rig-u))) rotate(${(tilt + extraDeg).toFixed(2)}deg)`;
      };

      // Whole-figure motion: breathing, voice bounce, gesture springs,
      // stretch (idle stretch / carried stretch), landing squash, and a
      // small shake for laugh/troubled/rapid pokes. Origin is the feet,
      // so stretching grows her upward like a cat being lifted.
      bounceV += (-bounceY * 120 - bounceV * 10) * dt;
      bounceY = clamp(bounceY + bounceV * dt, -90, 60);
      squashV += (-squash * 160 - squashV * 11) * dt;
      squash = clamp(squash + squashV * dt, -0.07, 0.05);
      stretch = approach(stretch, 0, dt, 1.1);
      const voiceBounce = moodNow === "speaking" ? -level * params.bounce : 0;
      const stomp = emoNow === "angry" && !scaredNow ? -Math.abs(Math.sin(t * 8.5)) * 5 : 0;
      const shake = now < shakeUntil ? Math.sin(t * 42) * 1.3
        : emoNow === "laugh" ? Math.sin(t * 11) * 0.8
        : emoNow === "troubled" ? Math.sin(t * 12.5) * 0.9 : 0;
      const carriedStretch = scaredNow ? 1 : 0;
      const scaleY = 1 + squash + stretch * 0.025 + carriedStretch * 0.032;
      const scaleX = 1 - squash * 0.6 - stretch * 0.008 - carriedStretch * 0.017;
      const rootTotalY = rootY + bounceY + voiceBounce + stomp;
      setT(
        rootRef.current ?? undefined,
        `translateY(calc(${rootTotalY.toFixed(1)} * var(--rig-u))) rotate(${shake.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`,
      );
      setT(img("tail"), `rotate(${tailA.toFixed(2)}deg)`);
      setT(img("backHair"), headT(PARTS.backHair, backHairA));
      setT(img("armL"), `rotate(${armLA.toFixed(2)}deg)`);
      setT(img("armR"), `rotate(${(-armRA).toFixed(2)}deg)`);
      setT(img("shoulderL"), `rotate(${(armLA * 0.3 * capRotScale).toFixed(2)}deg)`);
      setT(img("shoulderR"), `rotate(${(-armRA * 0.3 * capRotScale).toFixed(2)}deg)`);
      setT(img("earL"), headT(PARTS.earL, -earLA));
      setT(img("earR"), headT(PARTS.earR, earRA));
      setT(img("braidL"), headT(PARTS.braidL, braidLA));
      setT(img("braidR"), headT(PARTS.braidR, braidRA));
      setT(img("face"), headT(PARTS.face, 0));
      setT(img("eyesOpen"), headT(PARTS.eyesOpen, 0));
      setT(img("eyesClosed"), headT(PARTS.eyesClosed, 0));
      setT(img("eyesHappy"), headT(PARTS.eyesHappy, 0));
      setT(img("browsNeutral"), headT(PARTS.browsNeutral, 0));
      setT(img("browsAngry"), headT(PARTS.browsAngry, 0));
      setT(img("browsSad"), headT(PARTS.browsSad, 0));
      setT(img("mouthClosed"), headT(PARTS.mouthClosed, 0));
      setT(img("mouthSmall"), headT(PARTS.mouthSmall, 0));
      setT(img("mouthWide"), headT(PARTS.mouthWide, 0));
      setT(img("mouthPout"), headT(PARTS.mouthPout, 0));
      setT(img("frontHair"), headT(PARTS.frontHair, frontHairA));
      setT(img("whiskers"), headT(PARTS.whiskers, 0));
      setT(img("glasses"), headT(PARTS.glasses, 0));
      setT(img("hairclip"), headT(PARTS.hairclip, frontHairA * 0.7));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => { pokeRef.current = pokeSignal; }, [pokeSignal]);

  const layer = (name: PartName) => {
    const p: Part = PARTS[name];
    return (
      <img
        key={name}
        ref={(el) => { if (el) layers.current.set(name, el); }}
        src={p.src}
        alt=""
        draggable={false}
        style={{
          left: `${((p.cx - p.w / 2) / 1328) * 100}%`,
          top: `${(p.y / 2004) * 100}%`,
          width: `${(p.w / 1328) * 100}%`,
          transformOrigin: p.pivot ?? "50% 50%",
        }}
      />
    );
  };
  const poseLayer = (name: PoseName) => {
    const p: Part = POSES[name];
    return (
      <img
        key={name}
        ref={(el) => { if (el) layers.current.set(`pose:${name}`, el); }}
        src={p.src}
        alt=""
        draggable={false}
        style={{
          left: `${((p.cx - p.w / 2) / 1328) * 100}%`,
          top: `${(p.y / 2004) * 100}%`,
          width: `${(p.w / 1328) * 100}%`,
          transformOrigin: p.pivot ?? "50% 50%",
          opacity: 0,
        }}
      />
    );
  };
  // One flat stack in the original layer order — no head group and no
  // body group, so nothing can translate or rotate the head against the
  // body. The root's breathing rise/fall is the only whole-figure motion.
  // Pose arms sit above the braids (paws cross her front) and below the
  // face, so a paw at her chin never covers her eyes or glasses.
  return (
    <div className="rig" ref={rootRef}>
      {layer("tail")}
      {layer("neck")}{layer("body")}{layer("armL")}{layer("armR")}{layer("shoulderL")}{layer("shoulderR")}
      {layer("backHair")}
      {layer("earL")}{layer("earR")}
      {layer("braidL")}{layer("braidR")}
      {POSE_NAMES.map(poseLayer)}
      {layer("face")}
      {layer("eyesOpen")}{layer("eyesClosed")}{layer("eyesHappy")}
      {layer("browsNeutral")}{layer("browsAngry")}{layer("browsSad")}
      {layer("mouthClosed")}{layer("mouthSmall")}{layer("mouthWide")}{layer("mouthPout")}
      {layer("frontHair")}
      {layer("whiskers")}
      {layer("glasses")}
      {layer("hairclip")}
    </div>
  );
}
