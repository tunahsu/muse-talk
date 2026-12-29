// Generic template for the 45-slot Canvas 2D FK rig (33 core + 12 optional).
// After generating and QA-checking your character's #FF00FF PNG layers, run:
//   python3 scripts/build-rig.py --input <live2d-source> --out-space <space>
// It auto-keys, tight-crops WebP files into ./assets/rig/, computes exact joint
// pivots from parent/child mask overlaps, and overwrites this file cleanly.
import torso from "./assets/rig/torso.webp";
import head_base from "./assets/rig/head_base.webp";
import arm_upper_R from "./assets/rig/arm_upper_R.webp";
import arm_upper_L from "./assets/rig/arm_upper_L.webp";
import arm_lower_R from "./assets/rig/arm_lower_R.webp";
import arm_lower_L from "./assets/rig/arm_lower_L.webp";
import hand_R from "./assets/rig/hand_R.webp";
import hand_L from "./assets/rig/hand_L.webp";
import leg_thigh_R from "./assets/rig/leg_thigh_R.webp";
import leg_thigh_L from "./assets/rig/leg_thigh_L.webp";
import leg_calf_R from "./assets/rig/leg_calf_R.webp";
import leg_calf_L from "./assets/rig/leg_calf_L.webp";
import foot_R from "./assets/rig/foot_R.webp";
import foot_L from "./assets/rig/foot_L.webp";
import hair_back from "./assets/rig/hair_back.webp";
import hair_side_R from "./assets/rig/hair_side_R.webp";
import hair_side_L from "./assets/rig/hair_side_L.webp";
import hair_bangs from "./assets/rig/hair_bangs.webp";
import blush_R from "./assets/rig/blush_R.webp";
import blush_L from "./assets/rig/blush_L.webp";
import nose from "./assets/rig/nose.webp";
import eye_base_R from "./assets/rig/eye_base_R.webp";
import eye_base_L from "./assets/rig/eye_base_L.webp";
import eye_iris_R from "./assets/rig/eye_iris_R.webp";
import eye_iris_L from "./assets/rig/eye_iris_L.webp";
import eyelash_R from "./assets/rig/eyelash_R.webp";
import eyelash_L from "./assets/rig/eyelash_L.webp";
import eyelid_crease_R from "./assets/rig/eyelid_crease_R.webp";
import eyelid_crease_L from "./assets/rig/eyelid_crease_L.webp";
import mouth_closed from "./assets/rig/mouth_closed.webp";
import mouth_open from "./assets/rig/mouth_open.webp";
import eyebrow_R from "./assets/rig/eyebrow_R.webp";
import eyebrow_L from "./assets/rig/eyebrow_L.webp";
// Optional accessory layers — generated automatically by build-rig.py when present:
// import tail from "./assets/rig/tail.webp";
// import ear_R from "./assets/rig/ear_R.webp";
// import ear_L from "./assets/rig/ear_L.webp";
// import hair_ribbon_R from "./assets/rig/hair_ribbon_R.webp";
// import hair_ribbon_L from "./assets/rig/hair_ribbon_L.webp";
// import earrings_L from "./assets/rig/earrings_L.webp";
// import plush_bear from "./assets/rig/plush_bear.webp";
// import mouth_fangs from "./assets/rig/mouth_fangs.webp";
// import hairclip from "./assets/rig/hairclip.webp";
// import glasses from "./assets/rig/glasses.webp";
// import whiskers_R from "./assets/rig/whiskers_R.webp";
// import whiskers_L from "./assets/rig/whiskers_L.webp";

export const CANVAS = { w: 1728, h: 2304 } as const;

export type PartName =
  | "tail" | "ear_R" | "ear_L" | "hair_back" | "hair_ribbon_R" | "hair_ribbon_L"
  | "earrings_L" | "foot_R" | "foot_L" | "leg_calf_R" | "leg_calf_L" | "leg_thigh_R"
  | "leg_thigh_L" | "arm_upper_R" | "arm_upper_L" | "torso" | "plush_bear" | "arm_lower_R"
  | "arm_lower_L" | "hand_R" | "hand_L" | "head_base" | "blush_R" | "blush_L"
  | "nose" | "eye_base_R" | "eye_base_L" | "eye_iris_R" | "eye_iris_L" | "eyelash_R"
  | "eyelash_L" | "eyelid_crease_R" | "eyelid_crease_L" | "mouth_closed" | "mouth_open" | "mouth_fangs"
  | "hair_side_R" | "hair_side_L" | "hair_bangs" | "hairclip" | "eyebrow_R" | "eyebrow_L"
  | "glasses" | "whiskers_R" | "whiskers_L";

export type PartDef = {
  src: string;
  parent: PartName | null;
  pivot: [number, number];
  crop: [number, number, number, number];
};

export const Z_ORDER: PartName[] = [
  "hair_back", "foot_R", "foot_L", "leg_calf_R", "leg_calf_L", "leg_thigh_R",
  "leg_thigh_L", "arm_upper_R", "arm_upper_L", "torso", "arm_lower_R", "arm_lower_L",
  "hand_R", "hand_L", "head_base", "blush_R", "blush_L", "nose",
  "eye_base_R", "eye_base_L", "eye_iris_R", "eye_iris_L", "eyelash_R", "eyelash_L",
  "eyelid_crease_R", "eyelid_crease_L", "mouth_closed", "mouth_open", "hair_side_R", "hair_side_L",
  "hair_bangs", "eyebrow_R", "eyebrow_L",
];

// Standard 1728x2304 placeholder pivots/crops — overwritten automatically by scripts/build-rig.py.
export const PARTS: Partial<Record<PartName, PartDef>> = {
  torso:           { src: torso,           parent: null,          pivot: [864, 1140], crop: [620, 560, 1108, 1500] },
  head_base:       { src: head_base,       parent: "torso",       pivot: [864, 575],  crop: [690, 260, 1038, 600] },
  arm_upper_R:     { src: arm_upper_R,     parent: "torso",       pivot: [708, 710],  crop: [515, 620, 770, 920] },
  arm_upper_L:     { src: arm_upper_L,     parent: "torso",       pivot: [1020, 710], crop: [958, 620, 1213, 920] },
  arm_lower_R:     { src: arm_lower_R,     parent: "arm_upper_R", pivot: [601, 900],  crop: [420, 880, 640, 1140] },
  arm_lower_L:     { src: arm_lower_L,     parent: "arm_upper_L", pivot: [1127, 900], crop: [1088, 880, 1308, 1140] },
  hand_R:          { src: hand_R,          parent: "arm_lower_R", pivot: [444, 1112], crop: [224, 1033, 527, 1347] },
  hand_L:          { src: hand_L,          parent: "arm_lower_L", pivot: [1284, 1112], crop: [1201, 1033, 1504, 1347] },
  leg_thigh_R:     { src: leg_thigh_R,     parent: "torso",       pivot: [780, 1430], crop: [680, 1390, 860, 1820] },
  leg_thigh_L:     { src: leg_thigh_L,     parent: "torso",       pivot: [948, 1430], crop: [868, 1390, 1048, 1820] },
  leg_calf_R:      { src: leg_calf_R,      parent: "leg_thigh_R", pivot: [770, 1790], crop: [690, 1760, 850, 2120] },
  leg_calf_L:      { src: leg_calf_L,      parent: "leg_thigh_L", pivot: [958, 1790], crop: [878, 1760, 1038, 2120] },
  foot_R:          { src: foot_R,          parent: "leg_calf_R",  pivot: [765, 2090], crop: [680, 2060, 850, 2260] },
  foot_L:          { src: foot_L,          parent: "leg_calf_L",  pivot: [963, 2090], crop: [878, 2060, 1048, 2260] },
  hair_back:       { src: hair_back,       parent: "head_base",   pivot: [864, 420],  crop: [560, 140, 1168, 920] },
  hair_side_R:     { src: hair_side_R,     parent: "hair_back",   pivot: [656, 566],  crop: [590, 480, 720, 820] },
  hair_side_L:     { src: hair_side_L,     parent: "hair_back",   pivot: [1072, 566], crop: [1008, 480, 1138, 820] },
  hair_bangs:      { src: hair_bangs,      parent: "head_base",   pivot: [864, 240],  crop: [670, 180, 1058, 520] },
  blush_R:         { src: blush_R,         parent: "head_base",   pivot: [760, 470],  crop: [715, 450, 805, 492] },
  blush_L:         { src: blush_L,         parent: "head_base",   pivot: [968, 470],  crop: [923, 450, 1013, 492] },
  nose:            { src: nose,            parent: "head_base",   pivot: [864, 466],  crop: [850, 454, 878, 478] },
  eye_base_R:      { src: eye_base_R,      parent: "head_base",   pivot: [774, 428],  crop: [731, 403, 817, 452] },
  eye_base_L:      { src: eye_base_L,      parent: "head_base",   pivot: [954, 428],  crop: [911, 403, 997, 452] },
  eye_iris_R:      { src: eye_iris_R,      parent: "head_base",   pivot: [774, 428],  crop: [736, 405, 812, 450] },
  eye_iris_L:      { src: eye_iris_L,      parent: "head_base",   pivot: [954, 428],  crop: [916, 405, 992, 450] },
  eyelash_R:       { src: eyelash_R,       parent: "head_base",   pivot: [774, 416],  crop: [718, 394, 830, 442] },
  eyelash_L:       { src: eyelash_L,       parent: "head_base",   pivot: [954, 416],  crop: [898, 394, 1010, 442] },
  eyelid_crease_R: { src: eyelid_crease_R, parent: "head_base",   pivot: [774, 390],  crop: [734, 380, 814, 400] },
  eyelid_crease_L: { src: eyelid_crease_L, parent: "head_base",   pivot: [954, 390],  crop: [914, 380, 994, 400] },
  mouth_closed:    { src: mouth_closed,    parent: "head_base",   pivot: [864, 506],  crop: [830, 495, 898, 518] },
  mouth_open:      { src: mouth_open,      parent: "head_base",   pivot: [864, 508],  crop: [828, 492, 900, 534] },
  eyebrow_R:       { src: eyebrow_R,       parent: "head_base",   pivot: [774, 372],  crop: [726, 358, 822, 386] },
  eyebrow_L:       { src: eyebrow_L,       parent: "head_base",   pivot: [954, 372],  crop: [906, 358, 1002, 386] },
};
