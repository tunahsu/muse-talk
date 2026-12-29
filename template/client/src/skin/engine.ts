// Live2D-style FK rig engine over a 45-slot Canvas 2D skeletal rig
// (33 core required layers + 12 optional character accessories):
//  1. 2.5D longitudinal forearm foreshortening (armDepthL / armDepthR) with
//     wrist-locked hand tracking & smooth dynamic forward-arm Z-pass so
//     hands genuinely reach the hair, chin, cheeks, lips, and collar.
//  2. Full keyframed continuous timelines for all 14 ACTIONS and 22
//     GESTURE_TRACKS, time-warped to each sentence's voice duration
//     (startTrack / retimeTrack / scaleFor / trackTime).
//  3. 22-column vertical mesh-warped eyelash renderer (︶/◠) preserving
//     original sprite detail + optional 3D wrist turning (set
//     PAW_BACK_ENABLED = true for paw-glove characters).
//  4. Character-specific sleeve cuff / braid root clip polygons live in
//     CUFF_CLIP_POLY, SLEEVE_ONLY_CLIP_POLY, HAIR_SIDE_CLIP_POLY, and
//     BRAID_ROOT_CAP_POLY (empty by default so any character renders safely).

import { audioLevel, audioProgress, type Emotion, type GestureName, type Mood } from "../core/talk";

import { CANVAS, PARTS, type PartName } from "./rig-data";

export const RENDER_ORDER: PartName[] = [
  "tail", "ear_R", "ear_L", "hair_back", "hair_ribbon_R", "hair_ribbon_L",
  "earrings_L",
  "foot_R", "foot_L", "leg_calf_R", "leg_calf_L",
  "leg_thigh_R", "leg_thigh_L",
  "arm_upper_R", "arm_upper_L",
  "torso", "plush_bear",
  "arm_lower_R", "arm_lower_L",
  // tilted lace-cuff polygon overlay injected here (over arm_lower, before hands)
  "hand_R", "hand_L",
  "head_base", "blush_R", "blush_L", "nose",
  "eye_base_R", "eye_base_L", "eye_iris_R", "eye_iris_L",
  "eyelash_R", "eyelash_L", "eyelid_crease_R", "eyelid_crease_L",
  "mouth_closed", "mouth_open", "mouth_fangs",
  "hair_side_R", "hair_side_L", "hair_bangs", "hairclip",
  "eyebrow_R", "eyebrow_L", "glasses", "whiskers_R", "whiskers_L",
  // forward-reaching arms (touching braid / chin / cheeks / lips / bow) draw cleanly on top here
];

// Optional character-specific clip polygons in CANVAS coordinates.
// Populate these only if your character has puffy sleeves covering elbow bends
// or long side braids whose upper cheek section peeks out during sway.
// Leave empty for standard sleeves and hair.
export const CUFF_CLIP_POLY: Partial<Record<PartName, [number, number][]>> = {};
export const SLEEVE_ONLY_CLIP_POLY: Partial<Record<PartName, [number, number][]>> = {};
export const HAIR_SIDE_CLIP_POLY: Partial<Record<PartName, [number, number][]>> = {};
export const BRAID_ROOT_CAP_POLY: [number, number][][] = [];
// Opt-in procedural paw-back shading when handTurn >= 0.5. Keep false for
// normal human/gloved hands (3D wrist width foreshortening stays active).
// Set true and adjust RGB palette in buildPawBackCanvas() for plush paw gloves.
export const PAW_BACK_ENABLED = false;
export const EAR_ANGLE_MIN = -16;
export const EAR_ANGLE_MAX = 16;
export const CUFF_CLIP: Partial<Record<PartName, [number, number, number, number]>> = {};

export const ACTION_NAMES = [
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
  // Bonus expressive cat-girl actions
  "cat_paw",
  "proud",
  "peek",
  "head_tilt",
] as const;
export type ActionName = (typeof ACTION_NAMES)[number];
export function isActionName(v: string): v is ActionName {
  return (ACTION_NAMES as readonly string[]).includes(v);
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- channels
export const CHANNELS = [
  "rootX", "rootY", "rootRot", "squashY", "torsoRot", "headRot", "headY",
  "armUpperL", "armLowerL", "armDepthL", "handL", "handTurnL",
  "armUpperR", "armLowerR", "armDepthR", "handR", "handTurnR",
  "legThighL", "legCalfL", "footL", "legThighR", "legCalfR", "footR",
  "tailRot", "bearX", "bearY", "bearRot",
  "earL", "earR", "hairSideL", "hairSideR", "hairBack", "ribbonL", "ribbonR",
  "earring", "bangsRot",
  "browY", "browInner", "eyeOpen", "eyeSmile", "blush", "mouthOpen", "mouthWide",
  "irisX", "irisY",
] as const;
export type Channel = (typeof CHANNELS)[number];
type Pose = Partial<Record<Channel, number>>;

const DEFAULTS: Record<Channel, number> = Object.fromEntries(
  CHANNELS.map((c) => [
    c,
    c === "eyeOpen" ? 1
      : c === "blush" ? 0.45
      : c === "mouthWide" ? 1
      : c === "armDepthL" || c === "armDepthR" ? 1
      : c === "handTurnL" || c === "handTurnR" ? 0.22
      : 0,
  ]),
) as Record<Channel, number>;

export function springFor(c: Channel): [number, number] {
  if (c.startsWith("hand") || c.startsWith("foot")) return [130, 16];
  if (c.startsWith("arm") || c.startsWith("leg")) return [110, 15];
  if (c === "headRot" || c === "torsoRot") return [90, 14];
  if (c.startsWith("root") || c === "squashY") return [80, 13];
  if (c === "mouthOpen" || c === "mouthWide") return [420, 42];
  if (c === "eyeOpen" || c === "eyeSmile" || c === "blush" || c.startsWith("brow") || c.startsWith("iris")) return [280, 30];
  if (c.startsWith("bear")) return [70, 11];
  return [58, 8.5];
}

export function delayFor(c: Channel): number {
  if (c.startsWith("armLower") || c.startsWith("armDepth") || c.startsWith("legCalf")) return 0.04;
  if (c.startsWith("hand") || c.startsWith("foot")) return 0.08;
  return 0;
}

type ChanState = { x: number; v: number; hist: { t: number; v: number }[] };
type TrackDef = { duration: number; keys: { t: number; pose: Pose }[] };

// ------------------------------------------------------------------- poses
// Sign conventions (L = her left = viewer's right; R = her right = viewer's left):
//   armUpperR > 0 raises outward/up; armUpperR < 0 tucks elbow inward toward ribs.
//   armLowerR > 0 folds forearm UPWARD toward face/braid/chin (>115 = forward in front of face/sleeve!).
//   armLowerR < 0 folds forearm INWARD-DOWN toward waist/hips (keep >= -72 so hands NEVER cross crotch!).
//   armDepthR in [0.58..1.0]: 2.5D longitudinal forearm foreshortening for natural face/braid/collar contact.
//   handTurn in [0..1]: 0 = palm pads facing camera, 0.22 = soft 3/4, 0.9 = paw-back (when PAW_BACK_ENABLED) out.
//   earL/earR in [-16..+16]: + = perked up, - = sleek cat airplane ears.
export const EMOTION_POSE: Record<Emotion, Pose> = {
  neutral: {
    blush: 0.45, eyeOpen: 1, eyeSmile: 0,
    handTurnL: 0.22, handTurnR: 0.22,
  },
  happy: {
    // Everyday warm cheer: right paw lifted at shoulder height (palm out),
    // left paw resting cleanly on outer hip, tilted head, soft happy eyes.
    armUpperR: 42, armLowerR: 38, handR: 12, handTurnR: 0,
    armUpperL: -26, armLowerL: 60, handL: 12, handTurnL: 0.9,
    headRot: -5, rootY: -5, rootRot: -1.2,
    eyeOpen: 0.36, eyeSmile: 0.65, blush: 0.84, browY: -5,
    earL: 6, earR: 7,
    legThighL: -3, legThighR: 2, legCalfL: -1, legCalfR: 1,
  },
  laugh: {
    // Big exuberant cheer + full pixel-art laughing eyes + open fang laugh!
    armUpperL: -80, armLowerL: -16, handL: -16, handTurnL: 0,
    armUpperR: 74, armLowerR: 24, handR: 18, handTurnR: 0,
    headRot: -7, headY: 3, rootY: -10, rootRot: 1.4,
    eyeOpen: 0, eyeSmile: 1, blush: 0.98, browY: -9,
    earL: 10, earR: 10,
    legThighL: -5, legThighR: 5, legCalfL: -3, legCalfR: 3,
  },
  shy: {
    // Bashful mirror-asymmetric cheek-fidget (uses LEFT paw so 100% distinct from thinking!):
    // left paw tucked shyly by lower left cheek/collar, right arm gently relaxed at outer side,
    // averting gaze right, full blush, drooping cat ears.
    armUpperL: 6, armLowerL: -158, armDepthL: 0.62, handL: -24, handTurnL: 0.92,
    armUpperR: -6, armLowerR: -18, handR: 8, handTurnR: 0.9,
    headRot: 9, headY: 8, rootY: 6, rootRot: 1.6,
    eyeOpen: 0.68, eyeSmile: 0, blush: 1,
    browY: -2, browInner: 13, earL: -10, earR: -9, irisX: 10, irisY: 4,
    legThighL: 3, legThighR: -3, legCalfL: 1, legCalfR: -1,
  },
  surprised: {
    // Startled defensive pop: both open palms up near shoulders, wide eyes, small O mouth!
    armUpperL: -50, armLowerL: -56, handL: -14, handTurnL: 0,
    armUpperR: 50, armLowerR: 56, handR: 14, handTurnR: 0,
    headRot: 0, headY: -8, rootY: -16, squashY: 0.025,
    eyeOpen: 1.18, eyeSmile: 0, blush: 0.55, browY: -14,
    earL: 12, earR: 12,
    legThighL: -5, legThighR: 5, legCalfL: -3, legCalfR: 3,
  },
  sad: {
    // Deeply bowed dejected slump: arms hanging limp at outer sides (never over groin!),
    // heavy downcast half-lids, big sad brows, flattened droopy ears.
    armUpperL: 10, armLowerL: 12, handL: -6, handTurnL: 0.9,
    armUpperR: -10, armLowerR: -12, handR: 6, handTurnR: 0.9,
    headRot: 7, headY: 18, rootY: 18, rootRot: 1.5, squashY: -0.02,
    eyeOpen: 0.48, eyeSmile: 0, blush: 0.25,
    browY: -1, browInner: 20, earL: -13, earR: -13, irisY: 6,
  },
  angry: {
    // Sassy hands firmly on OUTER hips (palms pressing waist), glaring V-brows, flat cat airplane ears!
    armUpperL: -32, armLowerL: 68, handL: 16, handTurnL: 0.92,
    armUpperR: 32, armLowerR: -68, handR: -16, handTurnR: 0.92,
    headRot: -4, headY: 6, rootY: 6, rootRot: -1.2,
    eyeOpen: 0.72, eyeSmile: 0, blush: 0.75,
    browY: 9, browInner: -22, earL: -14, earR: -14, irisY: -3,
    legThighL: -6, legThighR: 6, legCalfL: 2, legCalfR: -2,
  },
  thinking: {
    // Authentic anime chin-rest thinking! Right paw tip rests cleanly UNDER her chin (mouth & eyes 100% clear!),
    // left hand on outer hip, head tilted left, gazing thoughtfully UP-LEFT, curious asymmetric ears!
    armUpperR: -12, armLowerR: 174, armDepthR: 0.74, handR: 20, handTurnR: 0.92,
    armUpperL: -26, armLowerL: 62, handL: 12, handTurnL: 0.9,
    headRot: -8, headY: 4, rootRot: -1.5,
    eyeOpen: 0.82, eyeSmile: 0, blush: 0.46,
    browY: -2, browInner: 9, earL: -5, earR: 7, irisX: -9, irisY: -5,
  },
  troubled: {
    // Flustered nervous hovering palms close in front of shoulders (NOT flung wide like shrug/surprised!),
    // worried brows, darting eyes.
    armUpperL: -8, armLowerL: -122, armDepthL: 0.72, handL: 10, handTurnL: 0,
    armUpperR: 4, armLowerR: 128, armDepthR: 0.68, handR: -6, handTurnR: 0,
    headRot: 6, headY: 5, rootY: 4, rootRot: -1.3,
    eyeOpen: 0.74, eyeSmile: 0, blush: 0.84,
    browY: -4, browInner: 20, earL: -11, earR: -7, irisX: -8, irisY: 2,
    legThighL: 2, legThighR: -2,
  },
  sleepy: {
    // Heavy drowsy nod, relaxed limp arms at outer sides, pixel-art resting eyelashes (︶ ︶)!
    armUpperL: 10, armLowerL: 10, handL: 6, handTurnL: 0.88,
    armUpperR: -10, armLowerR: -10, handR: -6, handTurnR: 0.88,
    headRot: 10, headY: 16, rootY: 12, rootRot: 2,
    eyeOpen: 0, eyeSmile: 0, blush: 0.55,
    browY: 3, browInner: 7, earL: -11, earR: -11,
  },
};

export const DRAG_POSE: Pose = {
  armUpperL: 14, armLowerL: 10, armDepthL: 1, handL: 8, handTurnL: 0.86,
  armUpperR: -14, armLowerR: -10, armDepthR: 1, handR: -8, handTurnR: 0.86,
  legThighL: 3, legCalfL: 2, footL: 10,
  legThighR: -3, legCalfR: -2, footR: -10,
  eyeOpen: 1.16, eyeSmile: 0, blush: 0.72, browY: -9, browInner: 14, earL: -14, earR: -14,
  squashY: 0.03,
};

// ------------------------------------------------------------------ ACTIONS
// All 14 actions (10 existing + 4 bonus: cat_paw, proud, peek, head_tilt)
// feature distinct silhouettes, smooth anticipation/follow-through, and
// 100% appropriate hand placements (zero groin/bust touching).
export const ACTIONS: Record<ActionName, TrackDef> = {
  wave_hand: {
    duration: 2.5,
    keys: [
      { t: 0, pose: { armUpperR: 24, armLowerR: 12, handTurnR: 0, armUpperL: -24, armLowerL: 58, handTurnL: 0.9, rootY: 6, rootRot: 1 } },
      { t: 0.32, pose: { armUpperR: 86, armLowerR: 20, handR: -26, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -6, rootRot: -2, headRot: -5, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 8, earR: 9 } },
      { t: 0.64, pose: { armUpperR: 80, armLowerR: 12, handR: 26, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -4, rootRot: -1.6, headRot: -3, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 7, earR: 8 } },
      { t: 0.96, pose: { armUpperR: 88, armLowerR: 22, handR: -26, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -7, rootRot: -2.2, headRot: -5, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 9, earR: 10 } },
      { t: 1.28, pose: { armUpperR: 80, armLowerR: 12, handR: 24, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -4, rootRot: -1.6, headRot: -3, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 7, earR: 8 } },
      { t: 1.65, pose: { armUpperR: 85, armLowerR: 18, handR: -14, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -5, rootRot: -1.8, headRot: -4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88 } },
      { t: 2.5, pose: { armUpperR: 82, armLowerR: 16, handR: 0, handTurnR: 0, armUpperL: -24, armLowerL: 60, handTurnL: 0.9, rootY: -5, rootRot: -1.8, headRot: -4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88 } },
    ],
  },
  raise_both_hands: {
    duration: 2.3,
    keys: [
      { t: 0, pose: { rootY: 16, squashY: -0.025, legThighL: -4, legThighR: 4, legCalfL: 3, legCalfR: -3, armUpperL: 8, armUpperR: -8, handTurnL: 0.2, handTurnR: 0.2 } },
      { t: 0.36, pose: { armUpperL: -84, armLowerL: -16, handL: -12, handTurnL: 0, armUpperR: 84, armLowerR: 16, handR: 12, handTurnR: 0, rootY: -18, squashY: 0.02, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, headY: -4, earL: 11, earR: 11, legThighL: -4, legThighR: 4, legCalfL: -3, legCalfR: 3 } },
      { t: 0.78, pose: { armUpperL: -74, armLowerL: -22, handTurnL: 0, armUpperR: 74, armLowerR: 22, handTurnR: 0, rootY: -8, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 8, earR: 8 } },
      { t: 1.18, pose: { armUpperL: -86, armLowerL: -14, handTurnL: 0, armUpperR: 86, armLowerR: 14, handTurnR: 0, rootY: -20, squashY: 0.02, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 12, earR: 12, legThighL: -4, legThighR: 4, legCalfL: -3, legCalfR: 3 } },
      { t: 1.65, pose: { armUpperL: -78, armLowerL: -18, handTurnL: 0, armUpperR: 78, armLowerR: 18, handTurnR: 0, rootY: -10, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 9, earR: 9 } },
      { t: 2.3, pose: { armUpperL: -78, armLowerL: -18, handTurnL: 0, armUpperR: 78, armLowerR: 18, handTurnR: 0, rootY: -10, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94 } },
    ],
  },
  shy: {
    duration: 2.6,
    keys: [
      { t: 0, pose: { rootY: 4, armUpperL: -10, armLowerL: -90, armDepthL: 0.78, handTurnL: 0.85, armUpperR: -6, armLowerR: -14, handTurnR: 0.85 } },
      { t: 0.48, pose: { ...EMOTION_POSE.shy, headRot: 11, irisX: 10, handL: -18 } },
      { t: 1.15, pose: { ...EMOTION_POSE.shy, headRot: 7, rootRot: -0.6, irisX: 7, handL: -30, armLowerL: -154 } },
      { t: 1.85, pose: { ...EMOTION_POSE.shy, headRot: 10, rootRot: 1.6, irisX: 10, handL: -20 } },
      { t: 2.6, pose: { ...EMOTION_POSE.shy, headRot: 9 } },
    ],
  },
  nod: {
    // Warm natural double head-nod with relaxed sides (cleanly distinct from hands-on-hips proud/angry!)
    duration: 1.65,
    keys: [
      { t: 0, pose: { headRot: 0, headY: 0, armUpperL: -6, armLowerL: 8, handTurnL: 0.45, armUpperR: 6, armLowerR: -8, handTurnR: 0.45, eyeOpen: 0.65, eyeSmile: 0.6, blush: 0.78, earL: 4, earR: 4 } },
      { t: 0.28, pose: { headRot: 4, headY: 22, rootY: 8, armUpperL: -4, armLowerL: 10, handTurnL: 0.45, armUpperR: 4, armLowerR: -10, handTurnR: 0.45, eyeOpen: 0.08, eyeSmile: 0.9, blush: 0.84, earL: 0, earR: 0 } },
      { t: 0.56, pose: { headRot: -2, headY: -5, rootY: -3, armUpperL: -8, armLowerL: 6, handTurnL: 0.45, armUpperR: 8, armLowerR: -6, handTurnR: 0.45, eyeOpen: 0.78, eyeSmile: 0.55, blush: 0.82, earL: 9, earR: 9 } },
      { t: 0.88, pose: { headRot: 4, headY: 22, rootY: 9, armUpperL: -4, armLowerL: 10, handTurnL: 0.45, armUpperR: 4, armLowerR: -10, handTurnR: 0.45, eyeOpen: 0.08, eyeSmile: 0.9, blush: 0.84, earL: 0, earR: 0 } },
      { t: 1.2, pose: { headRot: -1, headY: -2, rootY: -1, armUpperL: -7, armLowerL: 7, handTurnL: 0.45, armUpperR: 7, armLowerR: -7, handTurnR: 0.45, eyeOpen: 0.76, eyeSmile: 0.55, blush: 0.8, earL: 7, earR: 7 } },
      { t: 1.65, pose: { headRot: 0, headY: 4, rootY: 2, armUpperL: -6, armLowerL: 8, handTurnL: 0.45, armUpperR: 6, armLowerR: -8, handTurnR: 0.45, eyeOpen: 0.78, eyeSmile: 0.5, blush: 0.75 } },
    ],
  },
  shake_head: {
    // Classic anime "no-no!" single open palm waving briskly in front of her lower face + vigorous head shake!
    duration: 1.9,
    keys: [
      { t: 0, pose: { headRot: 0, armUpperR: 16, armLowerR: 120, armDepthR: 0.76, handR: 0, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.82, browInner: -8, earL: -9, earR: -9 } },
      { t: 0.28, pose: { headRot: -12, irisX: -9, armUpperR: 20, armLowerR: 158, armDepthR: 0.72, handR: -28, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.76, browInner: -10, earL: -12, earR: -10 } },
      { t: 0.62, pose: { headRot: 12, irisX: 9, armUpperR: 18, armLowerR: 148, armDepthR: 0.74, handR: 28, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.76, browInner: -10, earL: -10, earR: -12 } },
      { t: 0.96, pose: { headRot: -10, irisX: -8, armUpperR: 20, armLowerR: 158, armDepthR: 0.72, handR: -26, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.78, browInner: -9, earL: -11, earR: -10 } },
      { t: 1.3, pose: { headRot: 9, irisX: 7, armUpperR: 18, armLowerR: 148, armDepthR: 0.74, handR: 24, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.8, browInner: -8, earL: -9, earR: -11 } },
      { t: 1.9, pose: { headRot: 0, irisX: 0, armUpperR: 18, armLowerR: 152, armDepthR: 0.74, handR: 0, handTurnR: 0, armUpperL: -4, armLowerL: 10, handTurnL: 0.86, eyeOpen: 0.86, browInner: -6, earL: -7, earR: -7 } },
    ],
  },
  point: {
    duration: 2.3,
    keys: [
      { t: 0, pose: { armUpperR: 26, armLowerR: 18, handTurnR: 0.3, armUpperL: -26, armLowerL: 60, handTurnL: 0.9, rootY: 4 } },
      { t: 0.36, pose: { armUpperR: 80, armLowerR: 4, handR: -6, handTurnR: 0, armUpperL: -28, armLowerL: 64, handTurnL: 0.9, headRot: -7, headY: -4, irisX: -9, irisY: -4, eyeOpen: 0.72, eyeSmile: 0.4, blush: 0.78, rootY: -7, rootRot: -1.8, earL: 8, earR: 9 } },
      { t: 0.78, pose: { armUpperR: 72, armLowerR: 12, handR: 4, handTurnR: 0, armUpperL: -28, armLowerL: 64, handTurnL: 0.9, headRot: -5, irisX: -9, irisY: -3, eyeOpen: 0.75, eyeSmile: 0.4, blush: 0.78, rootY: -2, rootRot: -1.3, earL: 6, earR: 7 } },
      { t: 1.18, pose: { armUpperR: 82, armLowerR: 2, handR: -8, handTurnR: 0, armUpperL: -28, armLowerL: 64, handTurnL: 0.9, headRot: -7, irisX: -9, irisY: -4, eyeOpen: 0.72, eyeSmile: 0.4, blush: 0.8, rootY: -8, rootRot: -1.9, earL: 9, earR: 10 } },
      { t: 2.3, pose: { armUpperR: 78, armLowerR: 6, handR: -4, handTurnR: 0, armUpperL: -28, armLowerL: 64, handTurnL: 0.9, headRot: -6, irisX: -9, irisY: -4, eyeOpen: 0.75, eyeSmile: 0.4, blush: 0.78, rootY: -5, rootRot: -1.5 } },
    ],
  },
  shrug: {
    // Classic "idk / welp" — wide low open palms flipped outward, lifted shoulders, big quizzical head tilt!
    duration: 2.1,
    keys: [
      { t: 0, pose: { armUpperL: 6, armLowerL: 16, handTurnL: 0.5, armUpperR: -6, armLowerR: -16, handTurnR: 0.5, rootY: 6 } },
      { t: 0.38, pose: { armUpperL: -22, armLowerL: -58, handL: -24, handTurnL: 0, armUpperR: 22, armLowerR: 58, handR: 24, handTurnR: 0, headRot: 11, headY: 4, rootY: -7, eyeOpen: 0.9, browY: -10, browInner: 13, irisX: 7, earL: -8, earR: -4, blush: 0.58 } },
      { t: 0.98, pose: { armUpperL: -18, armLowerL: -52, handL: -18, handTurnL: 0, armUpperR: 18, armLowerR: 52, handR: 18, handTurnR: 0, headRot: 9, rootY: -2, eyeOpen: 0.9, browY: -9, browInner: 12, irisX: 7, earL: -6, earR: -4 } },
      { t: 1.48, pose: { armUpperL: -24, armLowerL: -60, handL: -26, handTurnL: 0, armUpperR: 24, armLowerR: 60, handR: 26, handTurnR: 0, headRot: 12, rootY: -8, eyeOpen: 0.9, browY: -10, browInner: 14, irisX: 7, earL: -9, earR: -5 } },
      { t: 2.1, pose: { armUpperL: -20, armLowerL: -54, handL: -20, handTurnL: 0, armUpperR: 20, armLowerR: 54, handR: 20, handTurnR: 0, headRot: 9, rootY: -4, eyeOpen: 0.9, browY: -8, browInner: 12, irisX: 7, earL: -6, earR: -4 } },
    ],
  },
  bow: {
    // Elegant polite curtsy/bow: hands lightly hold OUTER skirt hems (never over groin!), respectful deeper dip!
    duration: 2.3,
    keys: [
      { t: 0, pose: { headY: 0, headRot: 0, rootY: 0, armUpperL: -12, armLowerL: 16, handTurnL: 0.85, armUpperR: 12, armLowerR: -16, handTurnR: 0.85 } },
      { t: 0.52, pose: { headY: 28, headRot: 5, rootY: 20, torsoRot: 3.4, squashY: -0.03, armUpperL: -16, armLowerL: 24, handL: -12, handTurnL: 0.88, armUpperR: 16, armLowerR: -24, handR: 12, handTurnR: 0.88, legThighL: -4, legThighR: 4, eyeOpen: 0.04, eyeSmile: 0.85, blush: 0.88, earL: -10, earR: -10, irisY: 5 } },
      { t: 1.38, pose: { headY: 26, headRot: 4.5, rootY: 18, torsoRot: 3.0, squashY: -0.025, armUpperL: -16, armLowerL: 24, handL: -12, handTurnL: 0.88, armUpperR: 16, armLowerR: -24, handR: 12, handTurnR: 0.88, legThighL: -4, legThighR: 4, eyeOpen: 0.04, eyeSmile: 0.85, blush: 0.88, earL: -9, earR: -9 } },
      { t: 2.3, pose: { headY: 6, headRot: 1, rootY: 4, torsoRot: 0.5, armUpperL: -10, armLowerL: 14, handTurnL: 0.6, armUpperR: 10, armLowerR: -14, handTurnR: 0.6, eyeOpen: 0.65, eyeSmile: 0.6, blush: 0.8, earL: 2, earR: 2 } },
    ],
  },
  jump: {
    duration: 1.5,
    keys: [
      { t: 0, pose: { rootY: 4 } },
      { t: 0.22, pose: { rootY: 26, squashY: -0.04, legThighL: -5, legThighR: 5, legCalfL: 3, legCalfR: -3, armUpperL: 12, armUpperR: -12, handTurnL: 0.8, handTurnR: 0.8, headY: 8, earL: -6, earR: -6 } },
      { t: 0.48, pose: { rootY: -36, squashY: 0.03, armUpperL: -76, armLowerL: -16, handL: -10, handTurnL: 0, armUpperR: 76, armLowerR: 16, handR: 10, handTurnR: 0, legThighL: -6, legThighR: 6, legCalfL: -6, legCalfR: 6, footL: 12, footR: -12, eyeOpen: 0.04, eyeSmile: 1, blush: 0.92, headY: -4, earL: 12, earR: 12 } },
      { t: 0.78, pose: { rootY: -24, armUpperL: -68, armLowerL: -14, handTurnL: 0, armUpperR: 68, armLowerR: 14, handTurnR: 0, legThighL: -4, legThighR: 4, legCalfL: -4, legCalfR: 4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.92, earL: 9, earR: 9 } },
      { t: 1.02, pose: { rootY: 0, armUpperL: -38, armUpperR: 38, earL: 4, earR: 4 } },
      { t: 1.18, pose: { rootY: 18, squashY: -0.045, legThighL: -4, legThighR: 4, legCalfL: 2, legCalfR: -2, armUpperL: -12, armUpperR: 12, headY: 8, earL: -5, earR: -5 } },
      { t: 1.5, pose: { rootY: 0, squashY: 0 } },
    ],
  },
  stretch: {
    duration: 3.0,
    keys: [
      { t: 0, pose: { rootY: 10, eyeOpen: 0.45, handTurnL: 0.8, handTurnR: 0.8 } },
      { t: 0.72, pose: { armUpperL: -86, armLowerL: -12, handL: -10, handTurnL: 0.84, armUpperR: 86, armLowerR: 12, handR: 10, handTurnR: 0.84, rootY: -14, squashY: 0.028, headY: -6, headRot: -4, eyeOpen: 0, eyeSmile: 0, earL: 8, earR: 8, legThighL: -3, legThighR: 3, footL: -8, footR: 8 } },
      { t: 1.45, pose: { armUpperL: -82, armLowerL: -16, handTurnL: 0.84, armUpperR: 82, armLowerR: 16, handTurnR: 0.84, rootY: -12, squashY: 0.024, headRot: 4, rootRot: 1.6, eyeOpen: 0, eyeSmile: 0, earL: 6, earR: 6 } },
      { t: 2.15, pose: { armUpperL: -84, armLowerL: -14, handTurnL: 0.84, armUpperR: 84, armLowerR: 14, handTurnR: 0.84, rootY: -10, squashY: 0.018, headRot: -3, rootRot: -1.2, eyeOpen: 0, eyeSmile: 0, earL: 5, earR: 5 } },
      { t: 3.0, pose: { armUpperL: -42, armLowerL: -10, handTurnL: 0.6, armUpperR: 42, armLowerR: 10, handTurnR: 0.6, rootY: 4, squashY: -0.01, headRot: 0, eyeOpen: 0.45, eyeSmile: 0.3, earL: 0, earR: 0 } },
    ],
  },
  // ---- 4 EXTRA EXPRESSIVE ACTIONS ----
  cat_paw: {
    // playful double curled hands/paws framing her lower cheeks (glasses 100% clear!), alternating playful curls!
    duration: 2.5,
    keys: [
      { t: 0, pose: { rootY: 6, armUpperL: -10, armLowerL: -80, armDepthL: 0.74, armUpperR: 10, armLowerR: 80, armDepthR: 0.74, handTurnL: 0, handTurnR: 0 } },
      { t: 0.36, pose: { armUpperL: -18, armLowerL: -136, armDepthL: 0.68, handL: -16, handTurnL: 0, armUpperR: 16, armLowerR: 140, armDepthR: 0.68, handR: 32, handTurnR: 0, headRot: -7, rootY: -8, rootRot: -1.8, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 11, earR: 12, mouthOpen: 0.48, mouthWide: 1.06 } },
      { t: 0.78, pose: { armUpperL: -16, armLowerL: -140, armDepthL: 0.68, handL: -32, handTurnL: 0, armUpperR: 18, armLowerR: 136, armDepthR: 0.68, handR: 16, handTurnR: 0, headRot: 7, rootY: -5, rootRot: 1.8, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 12, earR: 10, mouthOpen: 0.52, mouthWide: 1.08 } },
      { t: 1.22, pose: { armUpperL: -18, armLowerL: -136, armDepthL: 0.68, handL: -16, handTurnL: 0, armUpperR: 16, armLowerR: 140, armDepthR: 0.68, handR: 32, handTurnR: 0, headRot: -7, rootY: -9, rootRot: -1.8, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 10, earR: 12, mouthOpen: 0.5, mouthWide: 1.06 } },
      { t: 1.66, pose: { armUpperL: -16, armLowerL: -140, armDepthL: 0.68, handL: -30, handTurnL: 0, armUpperR: 18, armLowerR: 136, armDepthR: 0.68, handR: 18, handTurnR: 0, headRot: 6, rootY: -6, rootRot: 1.5, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 11, earR: 11, mouthOpen: 0.46, mouthWide: 1.06 } },
      { t: 2.5, pose: { armUpperL: -16, armLowerL: -138, armDepthL: 0.68, handL: -24, handTurnL: 0, armUpperR: 16, armLowerR: 138, armDepthR: 0.68, handR: 24, handTurnR: 0, headRot: -4, rootY: -4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.9, earL: 9, earR: 9 } },
    ],
  },
  proud: {
    // Smug confident hands-on-hips chest-puff ("哼哼 我很厲害吧!")
    duration: 2.4,
    keys: [
      { t: 0, pose: { rootY: 8, armUpperL: -22, armLowerL: 48, handTurnL: 0.85, armUpperR: 22, armLowerR: -48, handTurnR: 0.85 } },
      { t: 0.38, pose: { armUpperL: -34, armLowerL: 68, handL: 16, handTurnL: 0.92, armUpperR: 34, armLowerR: -68, handR: -16, handTurnR: 0.92, rootY: -10, squashY: 0.02, headY: -8, headRot: -7, rootRot: -1.8, eyeOpen: 0.52, eyeSmile: 0.75, browY: -6, blush: 0.82, earL: 13, earR: 13, legThighL: -6, legThighR: 6, mouthOpen: 0.36, mouthWide: 1.04 } },
      { t: 0.95, pose: { armUpperL: -32, armLowerL: 68, handL: 16, handTurnL: 0.92, armUpperR: 32, armLowerR: -68, handR: -16, handTurnR: 0.92, rootY: -4, headY: -5, headRot: -5, rootRot: -1.2, eyeOpen: 0.56, eyeSmile: 0.7, browY: -5, blush: 0.82, earL: 10, earR: 11, legThighL: -6, legThighR: 6 } },
      { t: 1.45, pose: { armUpperL: -35, armLowerL: 68, handL: 18, handTurnL: 0.92, armUpperR: 35, armLowerR: -68, handR: -18, handTurnR: 0.92, rootY: -11, squashY: 0.02, headY: -9, headRot: -8, rootRot: -2.0, eyeOpen: 0.48, eyeSmile: 0.8, browY: -7, blush: 0.86, earL: 14, earR: 14, legThighL: -6, legThighR: 6, mouthOpen: 0.4, mouthWide: 1.06 } },
      { t: 2.4, pose: { armUpperL: -32, armLowerL: 68, handL: 16, handTurnL: 0.92, armUpperR: 32, armLowerR: -68, handR: -16, handTurnR: 0.92, rootY: -6, headY: -6, headRot: -6, eyeOpen: 0.56, eyeSmile: 0.7, blush: 0.82, earL: 11, earR: 11, legThighL: -5, legThighR: 5 } },
    ],
  },
  peek: {
    // Super-cute embarrassed peek-a-boo: covers BOTH eyes with fluffy paws -> drops right paw cleanly down below chin
    // to shyly peek out with one blushing eye while left paw keeps covering left eye!
    duration: 2.8,
    keys: [
      { t: 0, pose: { rootY: 6, armUpperL: -24, armLowerL: -90, armDepthL: 0.86, handTurnL: 0.9, armUpperR: 24, armLowerR: 90, armDepthR: 0.86, handTurnR: 0.9 } },
      { t: 0.42, pose: { armUpperL: -46, armLowerL: -138, armDepthL: 0.94, handL: 4, handTurnL: 0.92, armUpperR: 46, armLowerR: 138, armDepthR: 0.94, handR: -4, handTurnR: 0.92, headRot: 4, headY: 8, rootY: 8, eyeOpen: 0.08, blush: 1, earL: -12, earR: -12 } },
      { t: 1.12, pose: { armUpperL: -46, armLowerL: -138, armDepthL: 0.94, handL: 4, handTurnL: 0.92, armUpperR: 46, armLowerR: 138, armDepthR: 0.94, handR: -4, handTurnR: 0.92, headRot: -3, headY: 8, rootY: 8, eyeOpen: 0.08, blush: 1, earL: -11, earR: -11 } },
      { t: 1.65, pose: { armUpperL: -44, armLowerL: -138, armDepthL: 0.94, handL: 6, handTurnL: 0.92, armUpperR: -18, armLowerR: 153, armDepthR: 0.55, handR: 28, handTurnR: 0.92, headRot: -7, headY: 4, rootY: 4, eyeOpen: 0.98, irisX: -5, irisY: -2, blush: 1, browInner: 12, earL: -6, earR: 8 } },
      { t: 2.8, pose: { armUpperL: -44, armLowerL: -138, armDepthL: 0.94, handL: 6, handTurnL: 0.92, armUpperR: -18, armLowerR: 153, armDepthR: 0.55, handR: 28, handTurnR: 0.92, headRot: -6, headY: 4, rootY: 4, eyeOpen: 0.98, irisX: -4, blush: 1, browInner: 11, earL: -5, earR: 8 } },
    ],
  },
  head_tilt: {
    // Pure iconic curious cat head-tilt ("嗯？怎麼了？"): big +16 deg head tilt, asymmetric perked/cocked ears,
    // wide sparkling eyes, tiny curious O mouth, gently flared relaxed arms (zero overlap with think/shy!).
    duration: 2.2,
    keys: [
      { t: 0, pose: { headRot: 0, armUpperL: -8, armLowerL: 6, handTurnL: 0.2, armUpperR: 8, armLowerR: -6, handTurnR: 0.2 } },
      { t: 0.42, pose: { headRot: 16, headY: 4, rootRot: 2.8, armUpperL: -18, armLowerL: 16, handL: -10, handTurnL: 0.16, armUpperR: 18, armLowerR: -16, handR: 10, handTurnR: 0.16, eyeOpen: 1.14, browY: -7, browInner: 8, earL: 14, earR: -10, blush: 0.68, mouthOpen: 0.3, mouthWide: 0.56 } },
      { t: 1.35, pose: { headRot: 14, headY: 3, rootRot: 2.2, armUpperL: -15, armLowerL: 14, handL: -8, handTurnL: 0.16, armUpperR: 15, armLowerR: -14, handR: 8, handTurnR: 0.16, eyeOpen: 1.14, browY: -7, browInner: 8, earL: 15, earR: -9, blush: 0.68, mouthOpen: 0.28, mouthWide: 0.56 } },
      { t: 2.2, pose: { headRot: 15, headY: 4, rootRot: 2.4, armUpperL: -16, armLowerL: 15, handL: -8, handTurnL: 0.16, armUpperR: 16, armLowerR: -15, handR: 8, handTurnR: 0.16, eyeOpen: 1.1, browY: -6, earL: 13, earR: -8, blush: 0.65, mouthOpen: 0.24, mouthWide: 0.56 } },
    ],
  },
};

// ----------------------------------------------------------- GESTURE TRACKS
// True multi-keyframe continuous animations for ALL 22 preset-line gestures!
// Every gesture matches its exact subtitle in preset-lines.json with distinct
// silhouettes and 100% appropriate hand placements.
export const GESTURE_TRACKS: Partial<Record<GestureName, TrackDef>> = {
  pat: {
    // Headpat reaction: leans & nuzzles happily with bouncy ears and relaxed sides.
    duration: 1.9,
    keys: [
      { t: 0, pose: { headRot: 1, headY: 2, armUpperL: -8, armLowerL: 12, handTurnL: 0.85, armUpperR: 8, armLowerR: -12, handTurnR: 0.85, earL: 4, earR: 4 } },
      { t: 0.38, pose: { headRot: 9, headY: 16, rootY: 8, rootRot: 1.6, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, armUpperR: 10, armLowerR: -18, handTurnR: 0.88, eyeOpen: 0.04, eyeSmile: 1, blush: 0.96, earL: -12, earR: -12 } },
      { t: 0.96, pose: { headRot: -3, headY: 5, rootY: 2, rootRot: -0.6, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, armUpperR: 8, armLowerR: -14, handTurnR: 0.88, eyeOpen: 0.04, eyeSmile: 1, blush: 0.96, earL: -4, earR: -4 } },
      { t: 1.48, pose: { headRot: 8, headY: 14, rootY: 7, rootRot: 1.4, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, armUpperR: 10, armLowerR: -18, handTurnR: 0.88, eyeOpen: 0.04, eyeSmile: 1, blush: 0.96, earL: -11, earR: -11 } },
      { t: 1.9, pose: { headRot: 5, headY: 10, rootY: 5, rootRot: 0.8, armUpperL: -9, armLowerL: 16, handTurnL: 0.88, armUpperR: 9, armLowerR: -16, handTurnR: 0.88, eyeOpen: 0.04, eyeSmile: 1, blush: 0.95, earL: -8, earR: -8 } },
    ],
  },
  melt: {
    // Cozy melt reaction: hands tucked low near collar/shoulders with dreamy sway.
    // (keeps the blushing smiling face clear above).
    duration: 2.3,
    keys: [
      { t: 0, pose: { rootY: 6, headRot: 4, armUpperL: 2, armLowerL: -105, armDepthL: 0.62, armUpperR: -2, armLowerR: 105, armDepthR: 0.62 } },
      { t: 0.45, pose: { armUpperL: 2, armLowerL: -157, armDepthL: 0.55, handL: -34, handTurnL: 0.9, armUpperR: -2, armLowerR: 157, armDepthR: 0.55, handR: 34, handTurnR: 0.9, headRot: 12, headY: 16, rootY: 16, rootRot: 2.6, squashY: -0.025, eyeOpen: 0.03, eyeSmile: 1, blush: 1, earL: -14, earR: -14 } },
      { t: 1.25, pose: { armUpperL: 2, armLowerL: -155, armDepthL: 0.55, handL: -30, handTurnL: 0.9, armUpperR: -2, armLowerR: 155, armDepthR: 0.55, handR: 30, handTurnR: 0.9, headRot: -9, headY: 15, rootY: 14, rootRot: -2.2, squashY: -0.025, eyeOpen: 0.03, eyeSmile: 1, blush: 1, earL: -12, earR: -12 } },
      { t: 2.3, pose: { armUpperL: 2, armLowerL: -157, armDepthL: 0.55, handL: -34, handTurnL: 0.9, armUpperR: -2, armLowerR: 157, armDepthR: 0.55, handR: 34, handTurnR: 0.9, headRot: 9, headY: 16, rootY: 15, rootRot: 2.0, squashY: -0.022, eyeOpen: 0.03, eyeSmile: 1, blush: 1, earL: -13, earR: -13 } },
    ],
  },
  startle: {
    // Startle reaction: sharp recoil jump, palms open defensively, wide eyes.
    duration: 1.4,
    keys: [
      { t: 0, pose: { rootY: -4, armUpperL: -24, armLowerL: -30, armUpperR: 24, armLowerR: 30, handTurnL: 0, handTurnR: 0 } },
      { t: 0.18, pose: { armUpperL: -58, armLowerL: -54, handL: -18, handTurnL: 0, armUpperR: 58, armLowerR: 54, handR: 18, handTurnR: 0, rootY: -24, headY: -10, squashY: 0.03, eyeOpen: 1.2, browY: -14, blush: 0.7, earL: 14, earR: 14, legThighL: -5, legThighR: 5 } },
      { t: 0.55, pose: { armUpperL: -48, armLowerL: -58, handL: -12, handTurnL: 0, armUpperR: 48, armLowerR: 58, handR: 12, handTurnR: 0, rootY: -10, headY: -4, headRot: -4, eyeOpen: 1.14, browY: -12, blush: 0.72, earL: 11, earR: 11 } },
      { t: 1.4, pose: { armUpperL: -42, armLowerL: -50, handL: -8, handTurnL: 0, armUpperR: 42, armLowerR: 50, handR: 8, handTurnR: 0, rootY: -4, headRot: -2, eyeOpen: 1.05, browY: -8, blush: 0.65, earL: 8, earR: 8 } },
    ],
  },
  cheeks: {
    // Cheek-squish reaction: both hands cup lower cheeks (eyes clear above).
    duration: 2.1,
    keys: [
      { t: 0, pose: { armUpperL: -18, armLowerL: -90, armDepthL: 0.72, handTurnL: 0.9, armUpperR: 18, armLowerR: 90, armDepthR: 0.72, handTurnR: 0.9 } },
      { t: 0.36, pose: { armUpperL: -24, armLowerL: -144, armDepthL: 0.68, handL: -16, handTurnL: 0.92, armUpperR: 24, armLowerR: 144, armDepthR: 0.68, handR: 16, handTurnR: 0.92, headRot: 5, headY: 5, rootY: 4, eyeOpen: 0.16, eyeSmile: 0, blush: 1, browInner: 16, earL: -10, earR: -10 } },
      { t: 0.82, pose: { armUpperL: -22, armLowerL: -148, armDepthL: 0.70, handL: -10, handTurnL: 0.92, armUpperR: 22, armLowerR: 148, armDepthR: 0.70, handR: 10, handTurnR: 0.92, headRot: -5, headY: 6, rootY: 5, eyeOpen: 0.1, eyeSmile: 0, blush: 1, browInner: 18, earL: -12, earR: -12 } },
      { t: 1.32, pose: { armUpperL: -24, armLowerL: -144, armDepthL: 0.68, handL: -16, handTurnL: 0.92, armUpperR: 24, armLowerR: 144, armDepthR: 0.68, handR: 16, handTurnR: 0.92, headRot: 5, headY: 5, rootY: 4, eyeOpen: 0.16, eyeSmile: 0, blush: 1, browInner: 16, earL: -10, earR: -10 } },
      { t: 2.1, pose: { armUpperL: -24, armLowerL: -142, armDepthL: 0.68, handL: -14, handTurnL: 0.92, armUpperR: 24, armLowerR: 142, armDepthR: 0.68, handR: 14, handTurnR: 0.92, headRot: 3, headY: 4, eyeOpen: 0.3, blush: 0.95, browInner: 14, earL: -9, earR: -9 } },
    ],
  },
  pushaway: {
    // Push-away reaction: two-hand defensive shooing-away lean.
    duration: 1.9,
    keys: [
      { t: 0, pose: { armUpperR: 34, armLowerR: 34, handTurnR: 0, armUpperL: -10, armLowerL: -95, armDepthL: 0.72, handTurnL: 0 } },
      { t: 0.3, pose: { armUpperR: 60, armLowerR: 24, handR: -24, handTurnR: 0, armUpperL: -16, armLowerL: -134, armDepthL: 0.72, handL: -24, handTurnL: 0, headRot: 9, irisX: -9, rootRot: 2.6, eyeOpen: 0.78, browInner: -10, earL: -12, earR: -12, blush: 0.82 } },
      { t: 0.66, pose: { armUpperR: 48, armLowerR: 46, handR: 26, handTurnR: 0, armUpperL: -10, armLowerL: -122, armDepthL: 0.68, handL: 16, handTurnL: 0, headRot: 6, irisX: -9, rootRot: 1.4, eyeOpen: 0.78, browInner: -10, earL: -11, earR: -11, blush: 0.82 } },
      { t: 1.02, pose: { armUpperR: 64, armLowerR: 22, handR: -26, handTurnR: 0, armUpperL: -18, armLowerL: -136, armDepthL: 0.74, handL: -26, handTurnL: 0, headRot: 10, irisX: -9, rootRot: 3.0, eyeOpen: 0.76, browInner: -12, earL: -13, earR: -13, blush: 0.84 } },
      { t: 1.38, pose: { armUpperR: 50, armLowerR: 42, handR: 20, handTurnR: 0, armUpperL: -12, armLowerL: -124, armDepthL: 0.7, handL: 12, handTurnL: 0, headRot: 7, irisX: -8, rootRot: 1.6, eyeOpen: 0.8, browInner: -10, earL: -12, earR: -12, blush: 0.82 } },
      { t: 1.9, pose: { armUpperR: 54, armLowerR: 32, handR: 0, handTurnR: 0, armUpperL: -14, armLowerL: -126, armDepthL: 0.7, handL: 0, handTurnL: 0, headRot: 7, irisX: -8, rootRot: 1.8, eyeOpen: 0.8, browInner: -9, earL: -11, earR: -11 } },
    ],
  },
  tickle: {
    // Tickle reaction: curled shoulders-up squirming + laughing.
    duration: 2.0,
    keys: [
      { t: 0, pose: { armUpperL: -10, armLowerL: -90, armDepthL: 0.72, armUpperR: 10, armLowerR: 90, armDepthR: 0.72, eyeOpen: 0.04, eyeSmile: 1 } },
      { t: 0.28, pose: { armUpperL: -6, armLowerL: -134, armDepthL: 0.68, handL: -16, handTurnL: 0.14, armUpperR: 14, armLowerR: 128, armDepthR: 0.70, handR: 22, handTurnR: 0.14, rootRot: 3.4, headRot: 10, headY: 8, rootY: -4, eyeOpen: 0.02, eyeSmile: 1, blush: 1, earL: -11, earR: -7, mouthOpen: 0.76, mouthWide: 1.12 } },
      { t: 0.62, pose: { armUpperL: -14, armLowerL: -128, armDepthL: 0.70, handL: -22, handTurnL: 0.14, armUpperR: 6, armLowerR: 134, armDepthR: 0.68, handR: 16, handTurnR: 0.14, rootRot: -3.4, headRot: -9, headY: 6, rootY: -8, eyeOpen: 0.02, eyeSmile: 1, blush: 1, earL: -7, earR: -11, mouthOpen: 0.82, mouthWide: 1.15 } },
      { t: 0.98, pose: { armUpperL: -6, armLowerL: -136, armDepthL: 0.68, handL: -16, handTurnL: 0.14, armUpperR: 14, armLowerR: 128, armDepthR: 0.70, handR: 22, handTurnR: 0.14, rootRot: 3.2, headRot: 9, headY: 8, rootY: -4, eyeOpen: 0.02, eyeSmile: 1, blush: 1, earL: -11, earR: -7, mouthOpen: 0.78, mouthWide: 1.12 } },
      { t: 1.36, pose: { armUpperL: -14, armLowerL: -128, armDepthL: 0.70, handL: -20, handTurnL: 0.14, armUpperR: 6, armLowerR: 134, armDepthR: 0.68, handR: 16, handTurnR: 0.14, rootRot: -2.8, headRot: -8, headY: 6, rootY: -6, eyeOpen: 0.02, eyeSmile: 1, blush: 1, earL: -8, earR: -11, mouthOpen: 0.72, mouthWide: 1.1 } },
      { t: 2.0, pose: { armUpperL: -10, armLowerL: -130, armDepthL: 0.70, handL: -14, handTurnL: 0.14, armUpperR: 10, armLowerR: 130, armDepthR: 0.70, handR: 14, handTurnR: 0.14, rootRot: 1.2, headRot: 5, headY: 4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.96, earL: -9, earR: -9, mouthOpen: 0.55 } },
    ],
  },
  flail: {
    // Flail reaction: panicked alternating windmill arms + kicking feet.
    duration: 2.1,
    keys: [
      { t: 0, pose: { armUpperL: -64, armLowerL: -22, handTurnL: 0, armUpperR: 64, armLowerR: 22, handTurnR: 0, eyeOpen: 1.18, browY: -10, browInner: 14, earL: -14, earR: -14, blush: 0.74 } },
      { t: 0.32, pose: { armUpperL: -86, armLowerL: -12, handL: -20, handTurnL: 0, armUpperR: 48, armLowerR: 38, handR: 16, handTurnR: 0, legThighL: -8, legCalfL: -8, legThighR: 4, legCalfR: 8, rootRot: -2.5, headRot: -5, eyeOpen: 1.18, browY: -10, browInner: 14, earL: -14, earR: -12, blush: 0.76 } },
      { t: 0.66, pose: { armUpperL: -48, armLowerL: -38, handL: -16, handTurnL: 0, armUpperR: 86, armLowerR: 12, handR: 20, handTurnR: 0, legThighL: -4, legCalfL: -8, legThighR: 8, legCalfR: 8, rootRot: 2.5, headRot: 5, eyeOpen: 1.18, browY: -10, browInner: 14, earL: -12, earR: -14, blush: 0.76 } },
      { t: 1.0, pose: { armUpperL: -86, armLowerL: -12, handL: -20, handTurnL: 0, armUpperR: 48, armLowerR: 38, handR: 16, handTurnR: 0, legThighL: -8, legCalfL: -8, legThighR: 4, legCalfR: 8, rootRot: -2.5, headRot: -5, eyeOpen: 1.18, browY: -10, browInner: 14, earL: -14, earR: -12, blush: 0.76 } },
      { t: 1.36, pose: { armUpperL: -48, armLowerL: -38, handL: -16, handTurnL: 0, armUpperR: 86, armLowerR: 12, handR: 20, handTurnR: 0, legThighL: -4, legCalfL: -8, legThighR: 8, legCalfR: 8, rootRot: 2.5, headRot: 5, eyeOpen: 1.18, browY: -10, browInner: 14, earL: -12, earR: -14, blush: 0.76 } },
      { t: 2.1, pose: { armUpperL: -66, armLowerL: -24, handTurnL: 0, armUpperR: 66, armLowerR: 24, handTurnR: 0, rootRot: 0, headRot: 0, eyeOpen: 1.16, browY: -10, browInner: 14, earL: -14, earR: -14, blush: 0.74 } },
    ],
  },
  dangle: {
    // Dangle reaction: resigned limp swaying beside outer skirt.
    duration: 2.7,
    keys: [
      { t: 0, pose: { armUpperL: 8, armLowerL: 6, handTurnL: 0.88, armUpperR: -8, armLowerR: -6, handTurnR: 0.88, headRot: 8, headY: 12, eyeOpen: 0.52, browInner: 12, earL: -12, earR: -12, blush: 0.68 } },
      { t: 0.75, pose: { armUpperL: 4, armLowerL: 2, handL: -10, handTurnL: 0.88, armUpperR: -12, armLowerR: -10, handR: -10, handTurnR: 0.88, rootRot: 3.4, headRot: 11, headY: 13, legThighL: 5, legThighR: 2, eyeOpen: 0.48, browInner: 12, earL: -12, earR: -13, blush: 0.68 } },
      { t: 1.75, pose: { armUpperL: 12, armLowerL: 10, handL: 10, handTurnL: 0.88, armUpperR: -4, armLowerR: -2, handR: 10, handTurnR: 0.88, rootRot: -3.4, headRot: 5, headY: 12, legThighL: -2, legThighR: -5, eyeOpen: 0.52, browInner: 12, earL: -13, earR: -12, blush: 0.68 } },
      { t: 2.7, pose: { armUpperL: 8, armLowerL: 6, handTurnL: 0.88, armUpperR: -8, armLowerR: -6, handTurnR: 0.88, rootRot: 1.2, headRot: 9, headY: 12, eyeOpen: 0.5, browInner: 12, earL: -12, earR: -12, blush: 0.68 } },
    ],
  },
  balance: {
    // Balance reaction: landing crouch + wide arms wobbling to steady.
    duration: 1.8,
    keys: [
      { t: 0, pose: { rootY: 22, squashY: -0.045, headY: 8, armUpperL: -64, armLowerL: -8, handTurnL: 0.1, armUpperR: 64, armLowerR: 8, handTurnR: 0.1, eyeOpen: 1.1, earL: 8, earR: 8 } },
      { t: 0.38, pose: { rootY: 8, squashY: -0.01, rootRot: -4.5, headRot: 6, armUpperL: -82, armLowerL: -4, handL: -14, handTurnL: 0.08, armUpperR: 58, armLowerR: 14, handR: 14, handTurnR: 0.08, legThighL: -5, legThighR: 4, eyeOpen: 1.08, earL: 10, earR: 6 } },
      { t: 0.82, pose: { rootY: 4, rootRot: 3.8, headRot: -5, armUpperL: -58, armLowerL: -14, handL: -14, handTurnL: 0.08, armUpperR: 82, armLowerR: 4, handR: 14, handTurnR: 0.08, legThighL: -4, legThighR: 5, eyeOpen: 1.05, earL: 6, earR: 10 } },
      { t: 1.28, pose: { rootY: 2, rootRot: -1.6, headRot: 2, armUpperL: -70, armLowerL: -8, handTurnL: 0.12, armUpperR: 70, armLowerR: 8, handTurnR: 0.12, eyeOpen: 0.9, eyeSmile: 0.4, earL: 7, earR: 7 } },
      { t: 1.8, pose: { rootY: 0, rootRot: 0, headRot: 0, armUpperL: -46, armLowerL: -4, handTurnL: 0.2, armUpperR: 46, armLowerR: 4, handTurnR: 0.2, eyeOpen: 0.85, eyeSmile: 0.5, earL: 5, earR: 5 } },
    ],
  },
  heartbeat: {
    // Heartbeat reaction: hand pressed on collar/ribbon with ba-dump pulse.
    // (cleanly below chin, cleanly above bust, zero groin/chest groping!) with vivid ba-dump pulse!
    duration: 2.4,
    keys: [
      { t: 0, pose: { armUpperR: -6, armLowerR: 120, armDepthR: 0.64, handTurnR: 0.9, armUpperL: -8, armLowerL: 14, handTurnL: 0.88 } },
      { t: 0.4, pose: { armUpperR: -14, armLowerR: 172, armDepthR: 0.56, handR: 28, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 7, headY: 10, rootY: 6, eyeOpen: 0.54, blush: 0.94, browInner: 14, earL: -10, earR: -10, irisY: 4 } },
      { t: 0.62, pose: { armUpperR: -16, armLowerR: 176, armDepthR: 0.55, handR: 32, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 8, headY: 12, rootY: -2, squashY: 0.018, eyeOpen: 0.42, blush: 1, browInner: 16, earL: -13, earR: -13, irisY: 4 } },
      { t: 0.86, pose: { armUpperR: -13, armLowerR: 170, armDepthR: 0.57, handR: 26, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 7, headY: 10, rootY: 6, eyeOpen: 0.54, blush: 0.94, browInner: 14, earL: -10, earR: -10, irisY: 4 } },
      { t: 1.28, pose: { armUpperR: -16, armLowerR: 176, armDepthR: 0.55, handR: 32, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 8, headY: 12, rootY: -2, squashY: 0.018, eyeOpen: 0.42, blush: 1, browInner: 16, earL: -13, earR: -13, irisY: 4 } },
      { t: 1.56, pose: { armUpperR: -14, armLowerR: 172, armDepthR: 0.56, handR: 28, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 7, headY: 10, rootY: 6, eyeOpen: 0.56, blush: 0.96, browInner: 13, earL: -10, earR: -10, irisY: 4 } },
      { t: 2.4, pose: { armUpperR: -14, armLowerR: 170, armDepthR: 0.57, handR: 26, handTurnR: 0.92, armUpperL: -8, armLowerL: 14, handTurnL: 0.88, headRot: 6, headY: 9, rootY: 5, eyeOpen: 0.6, blush: 0.92, browInner: 12, earL: -9, earR: -9, irisY: 4 } },
    ],
  },
  scold: {
    // Scold reaction: left hand on hip, right hand lecturing up-down + foot tap.
    duration: 2.2,
    keys: [
      { t: 0, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 54, armLowerR: 38, handTurnR: 0, eyeOpen: 0.76, browY: 8, browInner: -18, earL: -14, earR: -14, blush: 0.8 } },
      { t: 0.32, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 88, armLowerR: 22, handR: -20, handTurnR: 0, headRot: -7, rootY: 4, footR: 16, eyeOpen: 0.72, browY: 9, browInner: -22, earL: -15, earR: -15, blush: 0.84 } },
      { t: 0.68, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 68, armLowerR: 48, handR: 18, handTurnR: 0, headRot: 5, rootY: 10, footR: 0, eyeOpen: 0.74, browY: 9, browInner: -22, earL: -14, earR: -14, blush: 0.84 } },
      { t: 1.04, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 90, armLowerR: 20, handR: -22, handTurnR: 0, headRot: -7, rootY: 4, footR: 16, eyeOpen: 0.72, browY: 9, browInner: -22, earL: -15, earR: -15, blush: 0.86 } },
      { t: 1.42, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 68, armLowerR: 46, handR: 16, handTurnR: 0, headRot: 4, rootY: 10, footR: 0, eyeOpen: 0.74, browY: 8, browInner: -20, earL: -14, earR: -14, blush: 0.84 } },
      { t: 2.2, pose: { armUpperL: -32, armLowerL: 68, handTurnL: 0.92, armUpperR: 78, armLowerR: 32, handR: -8, handTurnR: 0, headRot: -4, rootY: 6, footR: 0, eyeOpen: 0.74, browY: 8, browInner: -18, earL: -14, earR: -14, blush: 0.82 } },
    ],
  },
  braid: {
    // Hair/braid grooming: right hand strokes down along right side hair twice.
    // while hairSideR sways gently in sync!
    duration: 3.1,
    keys: [
      { t: 0, pose: { headRot: 3, armUpperR: -16, armLowerR: 115, armDepthR: 0.72, handTurnR: 0.9, armUpperL: -10, armLowerL: 16, handTurnL: 0.88 } },
      { t: 0.45, pose: { headRot: 7, headY: 3, armUpperR: -16, armLowerR: 154, armDepthR: 0.74, handR: 14, handTurnR: 0.92, hairSideR: -7, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, eyeOpen: 0.58, eyeSmile: 0.55, irisX: -5, irisY: 4, blush: 0.76, earL: 3, earR: 5 } },
      { t: 1.05, pose: { headRot: 9, headY: 5, armUpperR: -28, armLowerR: 146, armDepthR: 0.55, handR: 32, handTurnR: 0.92, hairSideR: 7, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, eyeOpen: 0.05, eyeSmile: 1, irisX: -5, irisY: 5, blush: 0.8, earL: 4, earR: 6 } },
      { t: 1.65, pose: { headRot: 7, headY: 3, armUpperR: -16, armLowerR: 154, armDepthR: 0.74, handR: 14, handTurnR: 0.92, hairSideR: -8, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, eyeOpen: 0.05, eyeSmile: 1, irisX: -5, irisY: 4, blush: 0.8, earL: 4, earR: 6 } },
      { t: 2.25, pose: { headRot: 9, headY: 5, armUpperR: -28, armLowerR: 146, armDepthR: 0.55, handR: 32, handTurnR: 0.92, hairSideR: 8, armUpperL: -10, armLowerL: 18, handTurnL: 0.88, eyeOpen: 0.05, eyeSmile: 1, irisX: -4, irisY: 5, blush: 0.8, earL: 5, earR: 7 } },
      { t: 3.1, pose: { headRot: 5, headY: 2, armUpperR: -22, armLowerR: 150, armDepthR: 0.64, handR: 22, handTurnR: 0.92, hairSideR: 0, armUpperL: -10, armLowerL: 16, handTurnL: 0.88, eyeOpen: 0.55, eyeSmile: 0.6, blush: 0.74 } },
    ],
  },
  yawn: {
    // Yawn reaction: hand politely covers mouth, then lowers cleanly down.
    // then gently lowers straight down toward collarbone (no awkward sideways fling!).
    duration: 2.5,
    keys: [
      { t: 0, pose: { headRot: 5, headY: 6, armUpperR: 4, armLowerR: 120, armDepthR: 0.78, handTurnR: 0.9, armUpperL: 8, armLowerL: 12, handTurnL: 0.88, eyeOpen: 0.45, earL: -8, earR: -8 } },
      { t: 0.55, pose: { headRot: 8, headY: 10, rootY: 6, armUpperR: 22, armLowerR: 164, armDepthR: 0.86, handR: 2, handTurnR: 0.92, armUpperL: 10, armLowerL: 14, handTurnL: 0.88, eyeOpen: 0, eyeSmile: 0, earL: -12, earR: -12, blush: 0.62 } },
      { t: 1.45, pose: { headRot: 10, headY: 12, rootY: 8, armUpperR: 22, armLowerR: 166, armDepthR: 0.86, handR: 4, handTurnR: 0.92, armUpperL: 10, armLowerL: 14, handTurnL: 0.88, eyeOpen: 0, eyeSmile: 0, earL: -13, earR: -13, blush: 0.65 } },
      { t: 2.05, pose: { headRot: 8, headY: 12, rootY: 9, armUpperR: -12, armLowerR: 158, armDepthR: 0.58, handR: 26, handTurnR: 0.9, armUpperL: 10, armLowerL: 14, handTurnL: 0.88, eyeOpen: 0.16, eyeSmile: 0, earL: -11, earR: -11, blush: 0.6 } },
      { t: 2.5, pose: { headRot: 9, headY: 14, rootY: 10, armUpperR: -16, armLowerR: 142, armDepthR: 0.56, handR: 24, handTurnR: 0.88, armUpperL: 10, armLowerL: 14, handTurnL: 0.88, eyeOpen: 0.28, eyeSmile: 0, earL: -10, earR: -10 } },
    ],
  },
  think: {
    // Thinking reaction: chin-rest thinking with subtle taps & wandering eyes.
    // (mouth & eyes 100% clear!), subtle thoughtful chin-taps & wandering eyes!
    duration: 2.8,
    keys: [
      { t: 0, pose: { headRot: -4, armUpperR: -8, armLowerR: 130, armDepthR: 0.72, handTurnR: 0.9, armUpperL: -24, armLowerL: 58, handTurnL: 0.9 } },
      { t: 0.45, pose: { armUpperR: -12, armLowerR: 174, armDepthR: 0.74, handR: 20, handTurnR: 0.92, armUpperL: -26, armLowerL: 62, handL: 12, handTurnL: 0.9, headRot: -9, headY: 4, rootRot: -1.6, eyeOpen: 0.82, browY: -2, browInner: 10, earL: -6, earR: 8, irisX: -10, irisY: -5, blush: 0.46 } },
      { t: 1.25, pose: { armUpperR: -12, armLowerR: 170, armDepthR: 0.72, handR: 28, handTurnR: 0.92, armUpperL: -26, armLowerL: 62, handL: 12, handTurnL: 0.9, headRot: -7, headY: 5, rootRot: -1.2, eyeOpen: 0.76, browY: -3, browInner: 11, earL: -4, earR: 9, irisX: -6, irisY: -6, blush: 0.46 } },
      { t: 2.05, pose: { armUpperR: -12, armLowerR: 174, armDepthR: 0.74, handR: 18, handTurnR: 0.92, armUpperL: -26, armLowerL: 62, handL: 12, handTurnL: 0.9, headRot: -10, headY: 4, rootRot: -1.8, eyeOpen: 0.82, browY: -2, browInner: 9, earL: -6, earR: 7, irisX: 4, irisY: -5, blush: 0.46 } },
      { t: 2.8, pose: { armUpperR: -12, armLowerR: 172, armDepthR: 0.73, handR: 22, handTurnR: 0.92, armUpperL: -26, armLowerL: 62, handL: 12, handTurnL: 0.9, headRot: -8, headY: 4, rootRot: -1.4, eyeOpen: 0.82, browY: -2, browInner: 9, earL: -5, earR: 7, irisX: -7, irisY: -4 } },
    ],
  },
  sway: {
    // Sway reaction: joyful relaxed pendulum sway.
    duration: 3.2,
    keys: [
      { t: 0, pose: { rootRot: 0, headRot: 0, armUpperL: -12, armLowerL: -4, armUpperR: 12, armLowerR: 4, handTurnL: 0.25, handTurnR: 0.25, eyeOpen: 0.04, eyeSmile: 1, blush: 0.85, earL: 6, earR: 6 } },
      { t: 0.55, pose: { rootRot: 3.6, rootY: -6, headRot: 9, armUpperL: -24, armLowerL: -14, handL: -14, handTurnL: 0.2, armUpperR: 4, armLowerR: -12, handR: 12, handTurnR: 0.4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 10, earR: 3, tailRot: 20 } },
      { t: 1.35, pose: { rootRot: -3.6, rootY: -6, headRot: -9, armUpperL: -4, armLowerL: 12, handL: -12, handTurnL: 0.4, armUpperR: 24, armLowerR: 14, handR: 14, handTurnR: 0.2, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 3, earR: 10, tailRot: -20 } },
      { t: 2.15, pose: { rootRot: 3.2, rootY: -6, headRot: 8, armUpperL: -22, armLowerL: -12, handL: -12, handTurnL: 0.2, armUpperR: 6, armLowerR: -10, handR: 10, handTurnR: 0.4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.88, earL: 9, earR: 4, tailRot: 18 } },
      { t: 3.2, pose: { rootRot: -2.0, rootY: -2, headRot: -5, armUpperL: -8, armLowerL: 6, handTurnL: 0.3, armUpperR: 18, armLowerR: 10, handTurnR: 0.22, eyeOpen: 0.04, eyeSmile: 1, blush: 0.85, earL: 6, earR: 7, tailRot: -10 } },
    ],
  },
  ask: {
    // Ask reaction: curious head-tilt + friendly upturned questioning palm.
    duration: 2.3,
    keys: [
      { t: 0, pose: { headRot: 2, armUpperR: 16, armLowerR: 44, handTurnR: 0.2, armUpperL: -6, armLowerL: 10, handTurnL: 0.86 } },
      { t: 0.42, pose: { armUpperR: 24, armLowerR: 78, armDepthR: 0.90, handR: 24, handTurnR: 0, armUpperL: -6, armLowerL: 12, handTurnL: 0.86, headRot: 12, headY: 2, rootRot: 2.0, rootY: -4, eyeOpen: 1.08, browY: -7, browInner: 10, earL: 11, earR: -3, irisX: 0, irisY: 0, blush: 0.6 } },
      { t: 1.25, pose: { armUpperR: 28, armLowerR: 82, armDepthR: 0.90, handR: 30, handTurnR: 0, armUpperL: -6, armLowerL: 12, handTurnL: 0.86, headRot: 14, headY: 3, rootRot: 2.4, rootY: -5, eyeOpen: 1.1, browY: -8, browInner: 11, earL: 12, earR: -4, blush: 0.62 } },
      { t: 2.3, pose: { armUpperR: 24, armLowerR: 76, armDepthR: 0.90, handR: 22, handTurnR: 0, armUpperL: -6, armLowerL: 10, handTurnL: 0.86, headRot: 11, headY: 2, rootRot: 1.6, rootY: -3, eyeOpen: 1.06, browY: -6, browInner: 9, earL: 10, earR: -2, blush: 0.58 } },
    ],
  },
  clasp: {
    // Clasp reaction: happy double-hand clasp right under the chin.
    // (leaving her happy open smile 100% clearly visible above!)
    duration: 2.5,
    keys: [
      { t: 0, pose: { armUpperL: 4, armLowerL: -100, armDepthL: 0.72, handTurnL: 0.9, armUpperR: -4, armLowerR: 100, armDepthR: 0.72, handTurnR: 0.9 } },
      { t: 0.42, pose: { armUpperL: 10, armLowerL: -166, armDepthL: 0.72, handL: -28, handTurnL: 0.92, armUpperR: -10, armLowerR: 166, armDepthR: 0.72, handR: 28, handTurnR: 0.92, headRot: -6, headY: -6, rootY: -10, squashY: 0.015, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 10, earR: 10 } },
      { t: 1.12, pose: { armUpperL: 10, armLowerL: -168, armDepthL: 0.70, handL: -30, handTurnL: 0.92, armUpperR: -10, armLowerR: 168, armDepthR: 0.70, handR: 30, handTurnR: 0.92, headRot: 5, headY: -5, rootY: -4, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 8, earR: 9 } },
      { t: 1.8, pose: { armUpperL: 10, armLowerL: -166, armDepthL: 0.72, handL: -28, handTurnL: 0.92, armUpperR: -10, armLowerR: 166, armDepthR: 0.72, handR: 28, handTurnR: 0.92, headRot: -5, headY: -6, rootY: -9, eyeOpen: 0.04, eyeSmile: 1, blush: 0.94, earL: 10, earR: 10 } },
      { t: 2.5, pose: { armUpperL: 10, armLowerL: -164, armDepthL: 0.72, handL: -26, handTurnL: 0.92, armUpperR: -10, armLowerR: 164, armDepthR: 0.72, handR: 26, handTurnR: 0.92, headRot: -4, headY: -5, rootY: -6, eyeOpen: 0.04, eyeSmile: 1, blush: 0.92, earL: 9, earR: 9 } },
    ],
  },
  shush: {
    // Shush reaction: hand gently raised over lips + sneaky sideways eye-peek.
    // left arm resting softly at her side + sneaky sideways eye-peek!
    duration: 2.6,
    keys: [
      { t: 0, pose: { armUpperR: 12, armLowerR: 115, armDepthR: 0.84, handTurnR: 0.9, armUpperL: 6, armLowerL: 12, handTurnL: 0.88 } },
      { t: 0.46, pose: { armUpperR: 22, armLowerR: 162, armDepthR: 0.86, handR: 6, handTurnR: 0.92, armUpperL: 6, armLowerL: 14, handTurnL: 0.88, headRot: 6, headY: 4, rootY: 4, eyeOpen: 0.78, browInner: 10, irisX: 9, irisY: 2, earL: -8, earR: -6, blush: 0.82 } },
      { t: 1.4, pose: { armUpperR: 22, armLowerR: 164, armDepthR: 0.86, handR: 8, handTurnR: 0.92, armUpperL: 6, armLowerL: 14, handTurnL: 0.88, headRot: 7, headY: 5, rootY: 5, eyeOpen: 0.72, browInner: 12, irisX: 10, irisY: 3, earL: -9, earR: -7, blush: 0.85 } },
      { t: 2.6, pose: { armUpperR: 22, armLowerR: 161, armDepthR: 0.86, handR: 6, handTurnR: 0.92, armUpperL: 6, armLowerL: 14, handTurnL: 0.88, headRot: 5, headY: 4, rootY: 4, eyeOpen: 0.8, browInner: 10, irisX: 8, irisY: 2, earL: -7, earR: -5, blush: 0.82 } },
    ],
  },
  tidy: {
    // Tidy reaction: looks down with both forearms sweeping at desk height.
    // alternating left-right sorting/stacking motions (zero T-pose AND zero groin/skirt touch!)
    duration: 2.6,
    keys: [
      { t: 0, pose: { headY: 8, irisY: 5, armUpperL: 18, armLowerL: -128, armDepthL: 0.56, handTurnL: 0.15, armUpperR: -18, armLowerR: 128, armDepthR: 0.56, handTurnR: 0.15 } },
      { t: 0.42, pose: { armUpperL: 24, armLowerL: -148, armDepthL: 0.55, handL: -34, handTurnL: 0.12, armUpperR: -14, armLowerR: 118, armDepthR: 0.58, handR: 16, handTurnR: 0.12, headRot: -5, headY: 14, rootY: 6, rootRot: -1.6, eyeOpen: 0.82, irisX: -5, irisY: 6, browInner: 8, earL: -4, earR: 4, blush: 0.52 } },
      { t: 1.05, pose: { armUpperL: 14, armLowerL: -118, armDepthL: 0.58, handL: -16, handTurnL: 0.12, armUpperR: -24, armLowerR: 148, armDepthR: 0.55, handR: 34, handTurnR: 0.12, headRot: 5, headY: 14, rootY: 6, rootRot: 1.6, eyeOpen: 0.82, irisX: 5, irisY: 6, browInner: 8, earL: 4, earR: -4, blush: 0.52 } },
      { t: 1.72, pose: { armUpperL: 24, armLowerL: -148, armDepthL: 0.55, handL: -34, handTurnL: 0.12, armUpperR: -14, armLowerR: 118, armDepthR: 0.58, handR: 16, handTurnR: 0.12, headRot: -5, headY: 14, rootY: 6, rootRot: -1.6, eyeOpen: 0.82, irisX: -5, irisY: 6, browInner: 8, earL: -4, earR: 4, blush: 0.52 } },
      { t: 2.6, pose: { armUpperL: 18, armLowerL: -132, armDepthL: 0.56, handL: -22, handTurnL: 0.16, armUpperR: -18, armLowerR: 132, armDepthR: 0.56, handR: 22, handTurnR: 0.16, headRot: 2, headY: 12, rootY: 4, rootRot: 0.5, eyeOpen: 0.84, irisY: 5, browInner: 6, earL: -2, earR: -2 } },
    ],
  },
};

// Kana -> mouth width shape
const VISEME_WIDE: Record<string, number> = {};
for (const [w, kana] of [
  [1.15, "あかさたなはまやらわがざだばぱぁゃ"],
  [0.85, "いきしちにひみりぎじぢびぴぃぇえけせてねへめれげぜでべぺ"],
  [0.55, "うくすつぬふむゆるぐずづぶぷぅゅおこそとのほもよろをごぞどぼぽぉょ"],
  [0.8, "んっー"],
] as const) for (const k of kana) VISEME_WIDE[k] = w;

function visemeWidths(spoken: string | null): number[] {
  if (!spoken) return [];
  const out: number[] = [];
  for (const ch of spoken) {
    const code = ch.codePointAt(0) ?? 0;
    const hira = code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
    const w = VISEME_WIDE[hira];
    if (w !== undefined) out.push(w);
  }
  return out;
}

// ------------------------------------------------------------- FK matrices
type Mat = [number, number, number, number, number, number];
function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
function localMat(px: number, py: number, rotDeg: number, dx: number, dy: number, sx: number, sy: number): Mat {
  const r = rotDeg * D2R;
  const cos = Math.cos(r), sin = Math.sin(r);
  const a = cos * sx, b = sin * sx, c = -sin * sy, d = cos * sy;
  return [a, b, c, d, px + dx - (a * px + c * py), py + dy - (b * px + d * py)];
}

// Runtime procedural pixel-art paw-back builder (runs once per hand when image loads).
function buildPawBackCanvas(img: HTMLImageElement, isLeft: boolean): HTMLCanvasElement | null {
  const cw = img.naturalWidth, ch = img.naturalHeight;
  if (cw < 16 || ch < 16) return null;
  const off = document.createElement("canvas");
  off.width = cw;
  off.height = ch;
  (off as HTMLCanvasElement & { __pawBackFor?: string }).__pawBackFor = isLeft ? "hand_back_L" : "hand_back_R";
  const octx = off.getContext("2d");
  if (!octx || typeof octx.getImageData !== "function") return off;
  octx.drawImage(img, 0, 0);
  let imgData: ImageData;
  try {
    imgData = octx.getImageData(0, 0, cw, ch);
  } catch {
    return null;
  }
  const src = imgData.data;
  const out = new Uint8ClampedArray(src);
  const n = cw * ch;

  const distExt = new Uint8Array(n);
  for (let i = 0; i < n; i++) distExt[i] = src[i * 4 + 3]! < 128 ? 0 : 99;
  for (let y = 1; y < ch; y++) {
    for (let x = 1; x < cw; x++) {
      const i = y * cw + x;
      const m = Math.min(distExt[i - 1]!, distExt[i - cw]!) + 1;
      if (m < distExt[i]!) distExt[i] = m;
    }
  }
  for (let y = ch - 2; y >= 0; y--) {
    for (let x = cw - 2; x >= 0; x--) {
      const i = y * cw + x;
      const m = Math.min(distExt[i + 1]!, distExt[i + cw]!) + 1;
      if (m < distExt[i]!) distExt[i] = m;
    }
  }

  const distPad = new Uint8Array(n);
  distPad.fill(99);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      const p = i * 4;
      if (src[p + 3]! < 128 || distExt[i]! < 10) continue;
      const rx = isLeft ? cw - 1 - x : x;
      if (rx - y > 46) continue;
      if (src[p]! < 194 || src[p + 1]! < 152) distPad[i] = 0;
    }
  }
  for (let y = 1; y < ch; y++) {
    for (let x = 1; x < cw; x++) {
      const i = y * cw + x;
      const m = Math.min(distPad[i - 1]!, distPad[i - cw]!) + 1;
      if (m < distPad[i]!) distPad[i] = m;
    }
  }
  for (let y = ch - 2; y >= 0; y--) {
    for (let x = cw - 2; x >= 0; x--) {
      const i = y * cw + x;
      const m = Math.min(distPad[i + 1]!, distPad[i + cw]!) + 1;
      if (m < distPad[i]!) distPad[i] = m;
    }
  }

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x;
      const p = i * 4;
      if (src[p + 3]! < 128 || distExt[i]! < 9 || distPad[i]! > 8) continue;
      const rx = isLeft ? cw - 1 - x : x;
      if (rx - y > 48) continue;
      const qy = (y / 6) | 0;
      const qx = (rx / 6) | 0;
      const rimShade = distExt[i]! < 15 && (qy * 6 > 225 || qx * 6 > 168);
      const tr = rimShade ? 202 : 221;
      const tg = rimShade ? 153 : 178;
      const tb = rimShade ? 188 : 209;
      const blend = distPad[i]! <= 5 ? 1 : (9 - distPad[i]!) / 4;
      out[p]     = Math.round(src[p]!     * (1 - blend) + tr * blend);
      out[p + 1] = Math.round(src[p + 1]! * (1 - blend) + tg * blend);
      out[p + 2] = Math.round(src[p + 2]! * (1 - blend) + tb * blend);
    }
  }

  const creases: [number, number, number, number][] = [
    [42, 210, 68, 192],
    [80, 268, 102, 240],
    [136, 290, 148, 256],
  ];
  for (const [rx1, y1, rx2, y2] of creases) {
    for (let step = 0; step <= 16; step++) {
      const rx = Math.round(rx1 + ((rx2 - rx1) * step) / 16);
      const py = Math.round(y1 + ((y2 - y1) * step) / 16);
      const qrx = Math.floor(rx / 6) * 6;
      const qy = Math.floor(py / 6) * 6;
      for (let oy = 0; oy < 6; oy++) {
        for (let ox = 0; ox < 6; ox++) {
          const rr = qrx + ox, yy = qy + oy;
          const xx = isLeft ? cw - 1 - rr : rr;
          if (xx >= 0 && xx < cw && yy >= 0 && yy < ch && distExt[yy * cw + xx]! >= 5) {
            const pp = (yy * cw + xx) * 4;
            out[pp] = 166; out[pp + 1] = 111; out[pp + 2] = 151;
          }
        }
      }
    }
  }

  imgData.data.set(out);
  octx.putImageData(imgData, 0, 0);
  return off;
}

export type RigInput = {
  mood: Mood;
  emotion: Emotion;
  spoken: string | null;
  voiceSource: string | null;
  scared: boolean;
  dragVx: number;
  dragVy: number;
  figH: number;
};

/** A playing track. `scale` time-warps it to the voice it accompanies:
 * track time t = anchorT + (now - anchorAt) / 1000 * scale, so retiming
 * mid-play (the voice length only becomes known when the audio starts,
 * a beat after the body already reacted) never jumps the pose. */
type ActiveTrack = {
  def: TrackDef;
  /** Gesture or action name that started it, for retime matching. */
  name: string;
  anchorAt: number;
  anchorT: number;
  scale: number;
  weight: number;
};

/** Scale that makes a track span `holdMs` (the sentence's voice length),
 * clamped so a long line slows the gesture down instead of freezing it
 * and a short line never turns it into a blur. */
function scaleFor(def: TrackDef, holdMs?: number): number {
  if (!holdMs || holdMs <= 0) return 1;
  return clamp(def.duration / (holdMs / 1000), 0.5, 1.6);
}

function startTrack(def: TrackDef, name: string, now: number, holdMs?: number): ActiveTrack {
  return { def, name, anchorAt: now, anchorT: 0, scale: scaleFor(def, holdMs), weight: 0 };
}

function trackTime(tr: ActiveTrack, now: number): number {
  return tr.anchorT + ((now - tr.anchorAt) / 1000) * tr.scale;
}

/** Re-warp a track that is already playing so its remaining keyframes
 * span the voice that just started. Returns the remaining real time in
 * ms, or null when the track is not retimable (wrong name, already
 * fading out, or started too long ago — a fresh start reads better). */
function retimeTrack(tr: ActiveTrack | null, name: string, now: number, holdMs: number): number | null {
  if (!tr || tr.name !== name) return null;
  const t = trackTime(tr, now);
  if (t >= tr.def.duration) return null;
  if (now - tr.anchorAt > 1500 && tr.anchorT === 0) return null;
  const remaining = tr.def.duration - t;
  tr.anchorAt = now;
  tr.anchorT = t;
  tr.scale = clamp(remaining / (holdMs / 1000), 0.45, 1.8);
  return (remaining / tr.scale) * 1000;
}

function sampleTrack(tr: ActiveTrack, now: number, dt: number): Pose | null {
  const t = trackTime(tr, now);
  if (t > tr.def.duration + 0.85) return null;
  const targetW = t <= tr.def.duration ? 1 : 0;
  tr.weight += (targetW - tr.weight) * (1 - Math.exp(-dt / (targetW > tr.weight ? 0.08 : 0.26)));
  const keys = tr.def.keys;
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i], k1 = keys[i + 1];
    if (k0 && k1 && t >= k0.t && t <= k1.t) { a = k0; b = k1; break; }
  }
  if (!a || !b) return null;
  const span = Math.max(0.001, b.t - a.t);
  const f = clamp((t - a.t) / span);
  const ease = f * f * (3 - 2 * f);
  const pose: Pose = {};
  const names = new Set([...Object.keys(a.pose), ...Object.keys(b.pose)]) as Set<Channel>;
  // Any track taking control of an arm resets unmentioned forearm/depth/hand channels to DEFAULTS
  // so an underlying shy/thinking armDepth (0.72) or elbow bend never leaks into another action/gesture.
  if (names.has("armUpperR") || names.has("armLowerR")) {
    names.add("armLowerR");
    names.add("armDepthR");
    names.add("handR");
  }
  if (names.has("armUpperL") || names.has("armLowerL")) {
    names.add("armLowerL");
    names.add("armDepthL");
    names.add("handL");
  }
  for (const c of names) {
    const va = a.pose[c] ?? DEFAULTS[c];
    const vb = b.pose[c] ?? DEFAULTS[c];
    pose[c] = va + (vb - va) * ease;
  }
  (pose as Pose & { __w?: number }).__w = tr.weight;
  return pose;
}

export class RigEngine {
  private host: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private images = new Map<PartName, HTMLImageElement>();
  private pawBacks = new Map<PartName, HTMLCanvasElement>();
  private raf = 0;
  private lastTick = 0;
  private chans = new Map<Channel, ChanState>();
  private input: RigInput = {
    mood: "idle", emotion: "neutral", spoken: null, voiceSource: null,
    scared: false, dragVx: 0, dragVy: 0, figH: 600,
  };
  private action: ActiveTrack | null = null;
  private gestureTrack: ActiveTrack | null = null;
  private gesturePose: { pose: Pose; until: number } | null = null;
  private overrides = new Map<Channel, number>();
  private reduced: boolean;
  private destroyed = false;
  private resizeObs: ResizeObserver | null = null;
  private breathPhase = Math.random() * 6;
  private nextBlink = performance.now() + 1600;
  private blinkStart = -1;
  private blinkAgain = false;
  private nextTwitch = performance.now() + 6000;
  private level = 0;
  private visemes: number[] = [];
  private visemeAt = 0;
  private lastSpoken: string | null = null;
  private lastEmotion: Emotion = "neutral";
  private lastScared = false;
  private yawnUntil = 0;
  /** Real-time span of the current yawn, for its mouth phase. */
  private yawnSpan = 2100;
  private patUntil = 0;
  private shakeUntil = 0;
  private lookUntil = 0;
  private lookDir = 1;
  private pointer = { x: 0, y: 0, at: 0 };
  private prevHeadRot = 0;
  private prevRootY = 0;
  private onPointerMove = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY, at: performance.now() };
  };

  constructor(host: HTMLElement) {
    this.host = host;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.canvas = document.createElement("canvas");
    this.canvas.style.position = "absolute";
    this.canvas.style.inset = "0";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.pointerEvents = "none";
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas2D unavailable");
    this.ctx = ctx;
    host.appendChild(this.canvas);
    for (const name of RENDER_ORDER) {
      const part = PARTS[name];
      if (!part) continue;
      const img = new Image();
      img.src = part.src;
      this.images.set(name, img);
    }
    for (const c of CHANNELS) this.chans.set(c, { x: DEFAULTS[c], v: 0, hist: [] });
    this.fit();
    this.resizeObs = new ResizeObserver(() => this.fit());
    this.resizeObs.observe(host);
    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    const loop = (now: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      const dtMs = this.lastTick ? now - this.lastTick : 16.7;
      this.lastTick = now;
      this.tick(dtMs);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private fit() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  setInput(input: RigInput) {
    this.input = input;
  }

  /** Play a body action. `holdMs` is the sentence's voice length: the
   * track time-warps to span it (see scaleFor). */
  triggerAction(name: ActionName, holdMs?: number) {
    const now = performance.now();
    if (holdMs && retimeTrack(this.action, name, now, holdMs) !== null) return;
    const weight = this.action?.weight ?? 0;
    this.action = startTrack(ACTIONS[name], name, now, holdMs);
    this.action.weight = weight;
  }

  poke() {
    this.impulse("earL", 75); this.impulse("earR", 65);
    this.impulse("hairSideL", 45); this.impulse("hairSideR", -45);
    this.impulse("tailRot", 85); this.impulse("bangsRot", 22);
  }

  /** Play a one-shot gesture. The body reacts the moment she is poked;
   * when the line's voice then starts, talk fires the same gesture again
   * with `holdMs` = the voice length, and the playing track re-warps so
   * its remaining keyframes span the sentence (retimeTrack). A voice
   * that arrives late (a line synthesizing for the first time) restarts it, warped. */
  gesture(name: GestureName, holdMs?: number) {
    const now = performance.now();

    // Direct action delegates
    if (name === "nod" || name === "stretch" || name === "cat_paw" || name === "proud" || name === "peek" || name === "head_tilt") {
      this.gesturePose = null;
      this.gestureTrack = null;
      this.triggerAction(name, holdMs);
      return;
    }
    if (name === "point") {
      this.gesturePose = null;
      this.gestureTrack = null;
      this.triggerAction("point", holdMs);
      this.impulse("tailRot", 60);
      return;
    }
    if (name === "body") {
      this.gesturePose = null;
      this.gestureTrack = null;
      this.triggerAction("jump", holdMs);
      this.impulse("earL", 75); this.impulse("earR", 75); this.impulse("tailRot", 100);
      return;
    }

    // Alias hum -> sway
    const trackKey: GestureName = name === "hum" ? "sway" : name;
    const track = GESTURE_TRACKS[trackKey];
    if (track) {
      // Voice-start retime of the gesture already playing: keep the pose,
      // stretch what is left of it over the sentence, and move the
      // pat/yawn face overrides with it. No fresh impulses.
      if (holdMs) {
        const remainingMs = retimeTrack(this.gestureTrack, name, now, holdMs);
        if (remainingMs !== null) {
          if (trackKey === "pat" || trackKey === "melt") {
            this.patUntil = now + remainingMs;
            this.nextBlink = Math.max(this.nextBlink, now + remainingMs + 200);
          } else if (trackKey === "yawn") {
            this.yawnSpan = Math.max(600, remainingMs * 0.92);
            this.yawnUntil = now + this.yawnSpan;
          }
          return;
        }
      }
      this.gesturePose = null;
      this.gestureTrack = startTrack(track, name, now, holdMs);
      const spanMs = (track.duration / this.gestureTrack.scale) * 1000;
      if (trackKey === "pat" || trackKey === "melt") {
        this.patUntil = now + spanMs;
        this.blinkStart = -1; this.nextBlink = now + spanMs + 200;
        this.impulse("earL", -65); this.impulse("earR", -65);
      } else if (trackKey === "yawn") {
        this.yawnSpan = spanMs * 0.92;
        this.yawnUntil = now + this.yawnSpan;
      } else if (trackKey === "startle") {
        this.impulse("earL", 80); this.impulse("earR", 80); this.impulse("tailRot", 90);
      } else if (trackKey === "flail") {
        this.impulse("earL", -85); this.impulse("earR", -85); this.impulse("tailRot", 110);
      } else if (trackKey === "balance") {
        this.impulse("hairSideL", 65); this.impulse("hairSideR", -65);
        this.impulse("bangsRot", 45); this.impulse("tailRot", 90);
      } else if (trackKey === "tickle") {
        this.impulse("tailRot", 110);
      } else if (trackKey === "pushaway" || trackKey === "scold") {
        this.impulse("earL", -70); this.impulse("earR", -70);
      } else if (trackKey === "braid") {
        this.impulse("hairSideR", -40);
      } else if (trackKey === "sway") {
        this.impulse("tailRot", 75);
      } else if (trackKey === "ask") {
        this.impulse("earL", 55);
      }
      return;
    }

    // Short zone fallbacks
    this.gesturePose = null;
    this.gestureTrack = null;
    switch (name) {
      case "face":
        this.lookDir = -this.lookDir;
        this.lookUntil = now + 1100;
        this.gesturePose = { pose: { headRot: this.lookDir * 7, irisX: this.lookDir * 9, browInner: 10 }, until: now + 1000 };
        this.impulse("earL", 60); this.impulse("earR", 60);
        break;
      case "grab":
        this.impulse("earL", -85); this.impulse("earR", -85);
        this.impulse("hairSideL", 55); this.impulse("hairSideR", -55); this.impulse("tailRot", 110);
        break;
      case "land":
        this.gestureTrack = startTrack(GESTURE_TRACKS.balance!, name, now, holdMs);
        this.impulse("hairSideL", 65); this.impulse("hairSideR", -65);
        this.blinkStart = -1; this.nextBlink = now + 120;
        break;
      case "rapid":
        this.shakeUntil = now + 700;
        this.gestureTrack = startTrack(GESTURE_TRACKS.scold!, name, now, holdMs);
        this.impulse("earL", -75); this.impulse("earR", -75);
        break;
      case "look":
        this.lookDir = -this.lookDir;
        this.lookUntil = now + 2400;
        this.impulse("earL", 55);
        break;
    }
  }

  setOverride(channel: Channel, value: number | null) {
    if (value === null) this.overrides.delete(channel);
    else this.overrides.set(channel, value);
  }
  clearOverrides() {
    this.overrides.clear();
  }
  channelValue(c: Channel): number {
    return this.chans.get(c)?.x ?? 0;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointermove", this.onPointerMove);
    this.resizeObs?.disconnect();
    this.canvas.remove();
  }

  private impulse(c: Channel, v: number) {
    const s = this.chans.get(c);
    if (s) s.v += v;
  }

  private tick(dtMs: number) {
    if (this.destroyed) return;
    const now = performance.now();
    const dt = clamp(dtMs / 1000, 0.001, 0.05);
    const t = now / 1000;
    const inp = this.input;
    const emo = inp.emotion;

    if (emo !== this.lastEmotion) {
      this.yawnUntil = 0;
      this.patUntil = 0;
      this.impulse("earL", 35); this.impulse("earR", 35);
      if (emo === "happy" || emo === "laugh" || emo === "surprised") {
        this.impulse("rootY", emo === "surprised" ? -200 : -140);
        this.impulse("tailRot", 55);
        this.impulse("hairSideL", 28); this.impulse("hairSideR", -28);
      }
      if (emo === "angry") this.impulse("squashY", -0.75);
      this.lastEmotion = emo;
    }
    if (inp.scared !== this.lastScared) {
      this.lastScared = inp.scared;
      if (inp.scared) {
        this.impulse("earL", -85); this.impulse("earR", -80);
        this.impulse("hairSideL", 55); this.impulse("hairSideR", -55);
        this.impulse("tailRot", 115);
      } else {
        this.blinkStart = -1;
        this.nextBlink = now + 140;
      }
    }

    // ---- voice level + mouth
    const raw = inp.mood === "speaking" ? audioLevel() : 0;
    const synthetic = inp.mood === "speaking" && inp.voiceSource === "text"
      ? 0.32 + 0.3 * Math.max(0, Math.sin(t * 13.5)) * (0.6 + 0.4 * Math.sin(t * 2.7))
      : 0;
    const rawLevel = Math.max(raw, synthetic);
    this.level += (rawLevel - this.level) * (rawLevel > this.level ? 0.6 : 0.16);
    if (this.level < 0.004) this.level = 0;
    if (inp.spoken !== this.lastSpoken) {
      this.lastSpoken = inp.spoken;
      this.visemes = visemeWidths(inp.spoken);
      this.visemeAt = now;
    }

    // ---- blink
    if (inp.scared) {
      this.blinkStart = -1;
      this.nextBlink = now + 900;
    } else if (this.blinkStart < 0 && now >= this.nextBlink) {
      this.blinkStart = now;
      this.blinkAgain = Math.random() < 0.16;
    }
    let blink = 0;
    if (this.blinkStart >= 0) {
      const phase = (now - this.blinkStart) / 220;
      if (phase >= 1) {
        if (this.blinkAgain) { this.blinkAgain = false; this.blinkStart = now; }
        else { this.blinkStart = -1; this.nextBlink = now + 1900 + Math.random() * 3400; }
      } else {
        blink = clamp(Math.min(phase / 0.30, (1 - phase) / 0.45));
      }
    }
    if (now >= this.nextTwitch) {
      this.nextTwitch = now + 4500 + Math.random() * 8000;
      this.impulse(Math.random() < 0.5 ? "earL" : "earR", 50 + Math.random() * 40);
      if (Math.random() < 0.4) this.impulse("tailRot", 65);
    }

    // ---- target pose: blend tracks
    const target: Record<Channel, number> = { ...DEFAULTS };
    const applyPose = (pose: Pose, weight: number) => {
      for (const c of CHANNELS) {
        const v = pose[c];
        if (v !== undefined) target[c] = target[c] + (v - target[c]) * weight;
      }
    };
    applyPose(EMOTION_POSE[emo], 1);
    if (this.action) {
      const ap = sampleTrack(this.action, now, dt);
      if (!ap) this.action = null;
      else applyPose(ap, (ap as Pose & { __w?: number }).__w ?? 1);
    }
    if (inp.scared) applyPose(DRAG_POSE, 1);
    if (this.gestureTrack) {
      const gp = sampleTrack(this.gestureTrack, now, dt);
      if (!gp) this.gestureTrack = null;
      else applyPose(gp, (gp as Pose & { __w?: number }).__w ?? 1);
    }
    if (this.gesturePose && now < this.gesturePose.until) applyPose(this.gesturePose.pose, 0.94);

    // Base track: breathing + idle sway
    const breathHz = emo === "sleepy" || emo === "sad" ? 0.15 : emo === "angry" ? 0.42 : 0.24;
    this.breathPhase += dt * breathHz * Math.PI * 2;
    const breath = Math.sin(this.breathPhase);
    const swayAmp = emo === "sleepy" || emo === "troubled" ? 1.5 : emo === "sad" ? 0.45 : 1;
    if (!this.reduced) {
      target.rootY += breath * 4.5;
      target.torsoRot += breath * 0.4;
      target.headY += breath * 2.2;
      target.armUpperL += Math.sin(this.breathPhase - 0.7) * 1.4;
      target.armUpperR -= Math.sin(this.breathPhase - 0.7) * 1.4;
      target.rootRot += Math.sin(t * 0.55) * 0.45 * swayAmp + Math.sin(t * 0.23 + 1.7) * 0.3 * swayAmp;
      if (emo === "sleepy" && !inp.scared) target.headRot += Math.sin(t * 0.9) * 2.4;
      if (emo === "troubled" && !this.gestureTrack && !this.action) {
        target.handL += Math.sin(t * 12) * 9;
        target.handR -= Math.sin(t * 12) * 9;
      }
      if (emo === "angry" && !inp.scared && !this.gestureTrack) target.rootY -= Math.abs(Math.sin(t * 8.5)) * 6;
      if (emo === "laugh") target.rootRot += Math.sin(t * 10) * 0.8;
      if (now < this.shakeUntil) target.rootRot += Math.sin(t * 38) * 1.3;
      if (inp.mood === "speaking") {
        const bounce = emo === "laugh" ? 14 : emo === "happy" ? 10 : emo === "surprised" ? 6 : 3.5;
        target.rootY -= this.level * bounce;
        target.armUpperL -= this.level * 3.5;
        target.armUpperR += this.level * 3.5;
      }
    }

    // Face: mouth (preserve explicit track mouthOpen when idle, e.g. tickle/cat_paw/proud!)
    const trackMouthOpen = target.mouthOpen;
    const trackMouthWide = target.mouthWide;
    if (inp.mood === "speaking") {
      target.mouthOpen = this.level > 0.02 ? clamp(this.level * 2.1 + 0.08) : 0;
      const progress = audioProgress();
      const idx = progress !== null && this.visemes.length
        ? Math.min(this.visemes.length - 1, Math.floor(progress * this.visemes.length))
        : Math.min(this.visemes.length - 1, Math.floor((now - this.visemeAt) / 118));
      target.mouthWide = this.visemes.length ? (this.visemes[Math.max(0, idx)] ?? 1) : 1;
      if (emo === "laugh") { target.mouthOpen = Math.max(target.mouthOpen, 0.78); target.mouthWide = 1.15; }
    } else if (inp.scared) {
      target.mouthOpen = 0.32;
      target.mouthWide = 0.6;
    } else {
      const emoOpen = emo === "laugh" ? 0.85 : emo === "happy" ? 0.42 : emo === "surprised" ? 0.66
        : emo === "troubled" ? 0.36 : emo === "angry" ? 0.32 : 0;
      const emoWide = emo === "angry" ? 0.54 : emo === "surprised" ? 0.56
        : emo === "troubled" ? 0.74 : emo === "laugh" ? 1.15 : emo === "happy" ? 1.08 : 1;
      target.mouthOpen = Math.max(emoOpen, trackMouthOpen);
      target.mouthWide = trackMouthOpen > emoOpen ? trackMouthWide : emoWide;
    }
    if (now < this.yawnUntil && inp.mood !== "speaking") {
      const phase = 1 - (this.yawnUntil - now) / this.yawnSpan;
      target.mouthOpen = Math.sin(clamp(phase) * Math.PI) * 0.92;
      target.mouthWide = 0.78;
    }
    if (now < this.patUntil) { target.eyeOpen = 0.04; target.eyeSmile = 1; target.blush = 1; }
    if (now < this.yawnUntil) { target.eyeOpen = 0; target.eyeSmile = 0; }
    target.eyeOpen *= 1 - blink;

    // Gaze
    const rect = this.host.getBoundingClientRect();
    if (now - this.pointer.at < 4000 && rect.width > 0) {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.22;
      target.irisX += clamp((this.pointer.x - cx) / rect.width, -0.5, 0.5) * 18;
      target.irisY += clamp((this.pointer.y - cy) / rect.height, -0.35, 0.5) * 12;
    }
    if (now < this.lookUntil) target.irisX += this.lookDir * 9;

    // Drag inertia
    const dragVx = clamp(inp.dragVx / Math.max(1, inp.figH), -2.5, 2.5);
    const dragVy = clamp(inp.dragVy / Math.max(1, inp.figH), -2.5, 2.5);
    if (inp.scared || Math.abs(dragVx) > 0.02) {
      const trail = clamp(-dragVx * 14, -22, 22);
      target.armUpperL += trail * 0.6; target.armUpperR += trail * 0.6;
      target.armLowerL += trail * 0.85; target.armLowerR += trail * 0.85;
      target.handL += trail * 0.7; target.handR += trail * 0.7;
      target.legThighL += trail * 0.45; target.legThighR += trail * 0.45;
      target.legCalfL += trail * 0.65; target.legCalfR += trail * 0.65;
      target.footL += trail * 0.5; target.footR += trail * 0.5;
      target.headRot += clamp(dragVx * 5, -6, 6);
      target.earL += clamp(dragVy * 4, -5, 5) + (inp.scared ? Math.sin(t * 26) * 1.4 : 0);
      target.earR += clamp(dragVy * 4, -5, 5) - (inp.scared ? Math.sin(t * 26) * 1.4 : 0);
    }

    // Secondary physics
    const headVel = dt > 0 ? (this.channelValue("headRot") - this.prevHeadRot) / dt : 0;
    const rootVel = dt > 0 ? (this.channelValue("rootY") - this.prevRootY) / dt : 0;
    this.prevHeadRot = this.channelValue("headRot");
    this.prevRootY = this.channelValue("rootY");
    const wagHz = emo === "laugh" ? 3.0 : emo === "happy" ? 2.2 : emo === "sad" || emo === "sleepy" ? 0.5 : 1.1;
    const wagAmp = emo === "sad" || emo === "sleepy" ? 2 : emo === "laugh" ? 10 : 5.5;
    if (!this.reduced) {
      target.tailRot += (inp.scared ? 14 : 0) + Math.sin(t * wagHz * 2.2) * wagAmp
        + clamp(-dragVx * 18, -24, 24) - clamp(headVel * 0.05, -7, 7);
      target.hairSideL += Math.sin(t * 1.15) * 1.5 * swayAmp - clamp(headVel * 0.12, -8, 8) + clamp(-dragVx * 12, -15, 15);
      target.hairSideR += Math.sin(t * 1.15 + 0.55) * 1.5 * swayAmp - clamp(headVel * 0.12, -8, 8) + clamp(-dragVx * 12, -15, 15);
      target.hairBack += Math.sin(t * 0.55 - 0.9) * 0.9 * swayAmp - clamp(headVel * 0.06, -5, 5);
      target.ribbonL += Math.sin(t * 1.6 + 0.4) * 2.6 - clamp(headVel * 0.16, -11, 11) + clamp(rootVel * 0.01, -7, 7);
      target.ribbonR += Math.sin(t * 1.6) * 2.6 - clamp(headVel * 0.16, -11, 11) + clamp(rootVel * 0.01, -7, 7);
      target.earring += Math.sin(t * 2.1) * 3.5 - clamp(headVel * 0.2, -14, 14);
      target.bangsRot += Math.sin(t * 0.9) * 0.5 - clamp(headVel * 0.04, -3, 3);
    }

    // plush_bear (optional waist accessory): stays pinned to left hip/waist
    const raiseL = clamp(-this.channelValue("armUpperL") / 95);
    target.bearX = raiseL * 4;
    target.bearY = breath * 2.5 + raiseL * 6;
    target.bearRot = raiseL * 5 + (this.reduced ? 0 : Math.sin(t * 1.3) * 1.8);

    // Debug overrides win over every track
    for (const [c, v] of this.overrides) target[c] = v;

    // Integrate springs
    for (const c of CHANNELS) {
      const s = this.chans.get(c);
      if (!s) continue;
      let goal = target[c];
      const delay = delayFor(c);
      if (delay > 0 && !this.reduced) {
        s.hist.push({ t: now, v: goal });
        while (s.hist.length > 2 && (s.hist[1]?.t ?? now) < now - delay * 1000 - 50) s.hist.shift();
        const past = [...s.hist].reverse().find((h) => h.t <= now - delay * 1000);
        if (past) goal = past.v;
      }
      if (this.reduced) {
        s.x = goal; s.v = 0;
        continue;
      }
      const [k, d] = springFor(c);
      const steps = dt > 0.02 ? 2 : 1;
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        s.v += ((goal - s.x) * k - s.v * d) * h;
        s.x += s.v * h;
      }
      if (c === "earL" || c === "earR") {
        if (s.x < EAR_ANGLE_MIN) { s.x = EAR_ANGLE_MIN; if (s.v < 0) s.v = 0; }
        else if (s.x > EAR_ANGLE_MAX) { s.x = EAR_ANGLE_MAX; if (s.v > 0) s.v = 0; }
      }
    }

    this.render();
  }

  private val(c: Channel): number {
    return this.chans.get(c)?.x ?? DEFAULTS[c];
  }

  private getPawBack(name: PartName, img: HTMLImageElement): HTMLCanvasElement | null {
    const cached = this.pawBacks.get(name);
    if (cached) return cached;
    const built = buildPawBackCanvas(img, name === "hand_L");
    if (built) this.pawBacks.set(name, built);
    return built;
  }

  private eyeMetrics() {
    const ebR = PARTS.eye_base_R, ebL = PARTS.eye_base_L;
    const elR = PARTS.eyelash_R, elL = PARTS.eyelash_L;
    const eyeTop = ebR ? ebR.crop[1] : ebL ? ebL.crop[1] : 403;
    const eyeBot = ebR ? ebR.crop[3] : ebL ? ebL.crop[3] : 452;
    const eyeH = Math.max(12, eyeBot - eyeTop);
    const eyeW = ebR ? ebR.crop[2] - ebR.crop[0] : ebL ? ebL.crop[2] - ebL.crop[0] : 86;
    const lashH = elR ? elR.crop[3] - elR.crop[1] : elL ? elL.crop[3] - elL.crop[1] : 48;
    const yClose = eyeTop + eyeH * 0.735;
    const rx = Math.max(8, eyeW * 0.5);
    return { eyeTop, eyeBot, eyeH, lashH, yClose, rx };
  }

  private eyeGeom() {
    const m = this.eyeMetrics();
    const open = clamp(this.val("eyeOpen"), 0, 1.25);
    const smile = clamp(this.val("eyeSmile"), 0, 1);
    const open01 = clamp(open, 0, 1);
    const closedAmt = 1 - open01;
    const wideLift = Math.max(0, open - 1) * 14;

    const bendCenter = closedAmt * (26 * (1 - smile) - 5 * smile) - wideLift;
    const baseDrop = closedAmt * (12 * (1 - smile) + 21 * smile);
    const sliceSy = 1 - closedAmt * (0.24 * (1 - smile) + 0.08 * smile);
    const lashCenterY = m.eyeTop + baseDrop + bendCenter + m.lashH * (1 - sliceSy) * 0.35;

    const yClose = m.yClose - smile * 10;
    const topY = Math.max(yClose - open * (yClose - m.eyeTop), lashCenterY - 1);
    const botY = yClose + open01 * (m.eyeBot - yClose);
    const midY = (topY + botY) * 0.5;
    const ry = Math.max(0, (botY - topY) * 0.5);
    const eyeAlpha = clamp((open - 0.08) / 0.14, 0, 1);
    return { open, open01, closedAmt, smile, topY, botY, midY, ry, rx: m.rx, eyeAlpha, bendCenter, baseDrop, sliceSy };
  }

  private localFor(name: PartName): { rot: number; dx: number; dy: number; sx: number; sy: number; alpha: number } {
    const v = (c: Channel) => this.val(c);
    const base = { rot: 0, dx: 0, dy: 0, sx: 1, sy: 1, alpha: 1 };
    const eg = this.eyeGeom();
    switch (name) {
      case "torso":
        return { ...base, rot: v("rootRot") + v("torsoRot"), dx: v("rootX"), dy: v("rootY") };
      case "head_base":
        return { ...base, rot: v("headRot"), dy: v("headY") };
      case "arm_upper_L": return { ...base, rot: v("armUpperL") };
      case "arm_lower_L": {
        const rot = v("armLowerL");
        const bendOut = Math.max(0, Math.min(-rot, 110) - 50) * 0.14;
        return { ...base, rot, dx: 0.6 * bendOut, dy: 0.8 * bendOut };
      }
      case "hand_L": {
        const d = clamp(v("armDepthL"), 0.55, 1);
        const pop = 1 + (1 - d) * 0.05;
        const elb = PARTS.arm_lower_L?.pivot ?? [1126, 900];
        const wri = PARTS.hand_L?.pivot ?? [1283, 1112];
        return { ...base, rot: v("handL"), dx: (1 - d) * (elb[0] - wri[0]), dy: (1 - d) * (elb[1] - wri[1]), sx: pop, sy: pop };
      }
      case "arm_upper_R": return { ...base, rot: v("armUpperR") };
      case "arm_lower_R": {
        const rot = v("armLowerR");
        const bendOut = Math.max(0, Math.min(rot, 110) - 50) * 0.14;
        return { ...base, rot, dx: -0.6 * bendOut, dy: 0.8 * bendOut };
      }
      case "hand_R": {
        const d = clamp(v("armDepthR"), 0.55, 1);
        const pop = 1 + (1 - d) * 0.05;
        const elb = PARTS.arm_lower_R?.pivot ?? [601, 900];
        const wri = PARTS.hand_R?.pivot ?? [444, 1112];
        return { ...base, rot: v("handR"), dx: (1 - d) * (elb[0] - wri[0]), dy: (1 - d) * (elb[1] - wri[1]), sx: pop, sy: pop };
      }
      case "leg_thigh_L": return { ...base, rot: v("legThighL") };
      case "leg_calf_L": return { ...base, rot: v("legCalfL") };
      case "foot_L": return { ...base, rot: v("footL") };
      case "leg_thigh_R": return { ...base, rot: v("legThighR") };
      case "leg_calf_R": return { ...base, rot: v("legCalfR") };
      case "foot_R": return { ...base, rot: v("footR") };
      case "tail": return { ...base, rot: v("tailRot") };
      case "plush_bear": return { ...base, rot: v("bearRot"), dx: v("bearX"), dy: v("bearY") };
      case "ear_L": {
        const deg = clamp(v("earL"), EAR_ANGLE_MIN, EAR_ANGLE_MAX);
        const tuck = Math.max(0, -deg);
        return { ...base, rot: -deg, dx: -1.65 * tuck, dy: 0.95 * tuck };
      }
      case "ear_R": {
        const deg = clamp(v("earR"), EAR_ANGLE_MIN, EAR_ANGLE_MAX);
        const tuck = Math.max(0, -deg);
        return { ...base, rot: deg, dx: 1.65 * tuck, dy: 0.95 * tuck };
      }
      case "hair_side_L": return { ...base, rot: clamp(v("hairSideL"), -16, 16) };
      case "hair_side_R": return { ...base, rot: clamp(v("hairSideR"), -16, 16) };
      case "hair_back": return { ...base, rot: v("hairBack") };
      case "hair_ribbon_L": return { ...base, rot: v("ribbonL") };
      case "hair_ribbon_R": return { ...base, rot: v("ribbonR") };
      case "earrings_L": return { ...base, rot: v("earring") };
      case "hair_bangs": return { ...base, rot: v("bangsRot") };
      case "hairclip": return base;
      case "blush_L": case "blush_R":
        return { ...base, alpha: clamp(v("blush")) };
      case "eyebrow_L":
        return { ...base, rot: -v("browInner"), dy: v("browY") };
      case "eyebrow_R":
        return { ...base, rot: v("browInner"), dy: v("browY") };
      case "eye_base_L": case "eye_base_R":
        return { ...base, alpha: eg.eyeAlpha };
      case "eye_iris_L": case "eye_iris_R":
        return {
          ...base,
          dx: clamp(v("irisX"), -11, 11),
          dy: clamp(v("irisY"), -6, 6) + (1 - eg.open01) * 3,
          alpha: eg.eyeAlpha,
        };
      case "eyelash_L": case "eyelash_R":
        return base;
      case "eyelid_crease_L": case "eyelid_crease_R":
        return { ...base, dy: (1 - eg.open01) * 18, alpha: clamp((eg.open - 0.16) / 0.55, 0, 1) };
      case "mouth_open": {
        const open = clamp(v("mouthOpen"));
        const alpha = clamp((open - 0.08) / 0.22);
        return { ...base, alpha, sx: v("mouthWide"), sy: 0.35 + open * 0.75 };
      }
      case "mouth_fangs": {
        const open = clamp(v("mouthOpen"));
        const alpha = clamp((open - 0.16) / 0.22);
        return { ...base, alpha, sx: v("mouthWide"), sy: 0.35 + open * 0.75 };
      }
      case "mouth_closed": {
        const open = clamp(v("mouthOpen"));
        return { ...base, alpha: 1 - clamp((open - 0.06) / 0.14) };
      }
      default:
        return base;
    }
  }

  private render() {
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    if (w < 2 || h < 2) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const sx = w / CANVAS.w, sy = h / CANVAS.h;
    const squash = this.val("squashY");
    const global = localMat(CANVAS.w * 0.5, CANVAS.h * 0.9757, 0, 0, 0, 1 - squash * 0.55, 1 + squash);
    const world = new Map<PartName, Mat>();
    const solve = (name: PartName): Mat => {
      const cached = world.get(name);
      if (cached) return cached;
      const part = PARTS[name];
      if (!part) return global;
      const local = this.localFor(name);
      const m = localMat(part.pivot[0], part.pivot[1], local.rot, local.dx, local.dy, local.sx, local.sy);
      const parentMat = part.parent ? solve(part.parent) : global;
      const out = mul(parentMat, m);
      world.set(name, out);
      return out;
    };
    const setMat = (m: Mat) => ctx.setTransform(m[0] * sx, m[1] * sy, m[2] * sx, m[3] * sy, m[4] * sx, m[5] * sy);
    const eg = this.eyeGeom();

    const isFwdR = this.val("armLowerR") > 105 || this.val("armDepthR") < 0.93;
    const isFwdL = this.val("armLowerL") < -105 || this.val("armDepthL") < 0.93;

    const clipEyeAperture = (isLeft: boolean) => {
      const eyePart = isLeft ? PARTS.eye_base_L : PARTS.eye_base_R;
      if (!eyePart) return;
      const cx = eyePart.pivot[0];
      setMat(solve("head_base"));
      ctx.beginPath();
      ctx.ellipse(cx, eg.midY, eg.rx, Math.max(0.5, eg.ry), 0, 0, Math.PI * 2);
      ctx.clip();
    };

    const drawWarpedEyelash = (name: "eyelash_R" | "eyelash_L") => {
      const img = this.images.get(name);
      const part = PARTS[name];
      if (!part || !img || !img.complete || img.naturalWidth === 0) return;
      const isLeft = name === "eyelash_L";
      const lx0 = part.crop[0];
      const lw = Math.max(12, part.crop[2] - part.crop[0]);
      const ly0 = part.crop[1];
      const lh = Math.max(8, part.crop[3] - part.crop[1]);
      const eyePart = isLeft ? PARTS.eye_base_L : PARTS.eye_base_R;
      const eyeCx = eyePart ? eyePart.pivot[0] : lx0 + lw * 0.5;
      const slices = 22;

      ctx.save();
      setMat(solve("head_base"));
      ctx.globalAlpha = 1;
      for (let k = 0; k < slices; k++) {
        const cx0 = lx0 + (lw * k) / slices;
        const cx1 = lx0 + (lw * (k + 1)) / slices;
        const sw = cx1 - cx0;
        const u = (cx0 + sw * 0.5 - eyeCx) / 56;
        const parabola = Math.max(0, 1 - u * u);
        const outerDist = isLeft ? Math.max(0, u - 0.3) : Math.max(0, -u - 0.3);
        const outerLift = eg.closedAmt * (-6 * eg.smile + 2 * (1 - eg.smile)) * outerDist;
        const dy = eg.baseDrop + eg.bendCenter * parabola + outerLift;
        const dh = lh * eg.sliceSy;
        const dyCentered = ly0 + dy + (lh - dh) * 0.5;
        ctx.drawImage(
          img,
          cx0 - part.crop[0], ly0 - part.crop[1], sw, lh,
          cx0, dyCentered, sw + 0.6, dh,
        );
      }
      ctx.restore();
    };

    const drawCuffOverlay = (cuffName: "arm_upper_R" | "arm_upper_L") => {
      const isL = cuffName === "arm_upper_L";
      const absL = Math.abs(this.val(isL ? "armLowerL" : "armLowerR"));
      // Smoothly yield cuff overlay as forearm folds steeply IN FRONT OF the puff sleeve (>105..122 deg)
      const cuffAlpha = clamp((122 - absL) / 17, 0, 1);
      if (cuffAlpha <= 0.01) return;
      const poly = CUFF_CLIP_POLY[cuffName];
      const cuffPart = PARTS[cuffName];
      const img = this.images.get(cuffName);
      if (!poly || !cuffPart || !img || !img.complete || img.naturalWidth === 0) return;
      ctx.save();
      ctx.globalAlpha = cuffAlpha;
      setMat(solve(cuffName));
      ctx.beginPath();
      ctx.moveTo(poly[0]![0], poly[0]![1]);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]![0], poly[i]![1]);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, cuffPart.crop[0], cuffPart.crop[1]);
      ctx.restore();
    };

    const draw = (name: PartName) => {
      if (name === "eyelash_R" || name === "eyelash_L") {
        drawWarpedEyelash(name);
        return;
      }
      const img = this.images.get(name);
      const part = PARTS[name];
      if (!part || !img || !img.complete || img.naturalWidth === 0) return;
      const alpha = this.localFor(name).alpha;
      if (alpha <= 0.003) return;
      ctx.save();
      ctx.globalAlpha = clamp(alpha);
      if (name === "eye_base_L" || name === "eye_base_R" || name === "eye_iris_L" || name === "eye_iris_R") {
        if (eg.ry < 1.0) { ctx.restore(); return; }
        clipEyeAperture(name.endsWith("_L"));
      }

      let mat = solve(name);
      let drawSrc: HTMLImageElement | HTMLCanvasElement = img;

      // 2.5D longitudinal forearm foreshortening strictly along forearm axis (+-36.5 deg)
      if (name === "arm_lower_R" || name === "arm_lower_L") {
        const isL = name === "arm_lower_L";
        const d = clamp(this.val(isL ? "armDepthL" : "armDepthR"), 0.55, 1);
        if (d < 0.999) {
          const handPart = isL ? PARTS.hand_L : PARTS.hand_R;
          const axisDeg = handPart
            ? Math.atan2(part.pivot[0] - handPart.pivot[0], handPart.pivot[1] - part.pivot[1]) / D2R
            : (isL ? -36.5 : 36.5);
          const [px, py] = part.pivot;
          const depthMat = mul(
            localMat(px, py, axisDeg, 0, 0, 1, 1),
            mul(localMat(px, py, 0, 0, 0, 1, d), localMat(px, py, -axisDeg, 0, 0, 1, 1)),
          );
          mat = mul(mat, depthMat);
        }
      }

      // 3D wrist turning for cat paws (diagonal local-axis width foreshortening + paw-back swap!)
      if (name === "hand_R" || name === "hand_L") {
        const isLeft = name === "hand_L";
        const turn = clamp(this.val(isLeft ? "handTurnL" : "handTurnR"), 0, 1);
        const edge = Math.abs(turn - 0.5) * 2;
        const wScale = 0.56 + 0.44 * Math.pow(edge, 0.72);
        const elbPart = isLeft ? PARTS.arm_lower_L : PARTS.arm_lower_R;
        const axisDeg = elbPart
          ? Math.atan2(elbPart.pivot[0] - part.pivot[0], part.pivot[1] - elbPart.pivot[1]) / D2R
          : (isLeft ? -37 : 37);
        const [px, py] = part.pivot;
        const turnMat = mul(
          localMat(px, py, axisDeg, 0, 0, 1, 1),
          mul(localMat(px, py, 0, 0, 0, wScale, 1), localMat(px, py, -axisDeg, 0, 0, 1, 1)),
        );
        mat = mul(mat, turnMat);
        if (PAW_BACK_ENABLED && turn >= 0.5) {
          const back = this.getPawBack(name, img);
          if (back) drawSrc = back;
        }
      }

      setMat(mat);
      const partClip = SLEEVE_ONLY_CLIP_POLY[name] ?? HAIR_SIDE_CLIP_POLY[name];
      if (partClip) {
        ctx.beginPath();
        ctx.moveTo(partClip[0]![0], partClip[0]![1]);
        for (let i = 1; i < partClip.length; i++) ctx.lineTo(partClip[i]![0], partClip[i]![1]);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(drawSrc, part.crop[0], part.crop[1]);
      ctx.restore();
    };

    for (const name of RENDER_ORDER) {
      if ((name === "arm_lower_R" || name === "hand_R") && isFwdR) continue;
      if ((name === "arm_lower_L" || name === "hand_L") && isFwdL) continue;
      draw(name);
      if (name === "hair_side_L") {
        const hbImg = this.images.get("hair_back");
        const hbPart = PARTS.hair_back;
        if (BRAID_ROOT_CAP_POLY.length > 0 && hbPart && hbImg && hbImg.complete && hbImg.naturalWidth > 0) {
          for (const poly of BRAID_ROOT_CAP_POLY) {
            ctx.save();
            setMat(solve("hair_back"));
            ctx.beginPath();
            ctx.moveTo(poly[0]![0], poly[0]![1]);
            for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i]![0], poly[i]![1]);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(hbImg, hbPart.crop[0], hbPart.crop[1]);
            ctx.restore();
          }
        }
      }
      if (name === "arm_lower_L") {
        if (!isFwdR) drawCuffOverlay("arm_upper_R");
        if (!isFwdL) drawCuffOverlay("arm_upper_L");
      }
    }

    // Forward-reaching arms (side hair, chin, cheeks, shush, collarbone, clasp, yawn, cat_paw, peek)
    // render cleanly in front of head/face/braids so paws genuinely make contact with zero jawline split!
    if (isFwdR) { draw("arm_lower_R"); drawCuffOverlay("arm_upper_R"); draw("hand_R"); }
    if (isFwdL) { draw("arm_lower_L"); drawCuffOverlay("arm_upper_L"); draw("hand_L"); }
  }
}
