#!/usr/bin/env python3
"""Chroma-key Canvas 2D FK Live2D layers, compute joint pivots, and optionally
export cropped transparent WebP assets + rig-data.ts directly into a Space.

Input : --input <dir>  (full-canvas PNG layers on pure #FF00FF or RGBA transparent)
        Optional master image in the same dir: master_<W>x<H>.png or master.png
Output: <input>/rig/*.png            (transparent full-canvas RGBA)
        <input>/rig-skeleton.json    (canvas, root, z_order, joints/pivots/crops)
        <input>/debug-skeleton.png   (master + bones + joint dots, if master exists)
        When --out-space <space> is provided:
          <space>/client/src/skin/assets/rig/<name>.webp  (tight-cropped +4px margin)
          <space>/client/src/skin/rig-data.ts             (auto-generated imports & pivots)

Uses NumPy + Pillow (OpenCV not required).
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SKIP = {"master.png", "debug-skeleton.png"}
MAGENTA = np.array([255, 0, 255], dtype=np.int16)

# Canonical 45-slot FK rig (33 core required + 12 optional character accessories).
CORE_LAYERS = [
    "torso", "head_base",
    "arm_upper_R", "arm_upper_L",
    "arm_lower_R", "arm_lower_L",
    "hand_R", "hand_L",
    "leg_thigh_R", "leg_thigh_L",
    "leg_calf_R", "leg_calf_L",
    "foot_R", "foot_L",
    "hair_back", "hair_side_R", "hair_side_L", "hair_bangs",
    "blush_R", "blush_L", "nose",
    "eye_base_R", "eye_base_L",
    "eye_iris_R", "eye_iris_L",
    "eyelash_R", "eyelash_L",
    "eyelid_crease_R", "eyelid_crease_L",
    "mouth_closed", "mouth_open",
    "eyebrow_R", "eyebrow_L",
]
OPTIONAL_LAYERS = [
    "tail", "ear_R", "ear_L",
    "hair_ribbon_R", "hair_ribbon_L",
    "earrings_L", "plush_bear",
    "mouth_fangs", "hairclip", "glasses",
    "whiskers_R", "whiskers_L",
]
ALL_LAYERS = set(CORE_LAYERS) | set(OPTIONAL_LAYERS)

# name -> parent (FK hierarchy). hair_side_L/R parent to hair_back so side
# braids/locks follow head hair cleanly without drifting off the scalp.
PARENTS = {
    "torso": None,
    "tail": "torso",
    "plush_bear": "torso",
    "head_base": "torso",
    "arm_upper_L": "torso", "arm_upper_R": "torso",
    "arm_lower_L": "arm_upper_L", "arm_lower_R": "arm_upper_R",
    "hand_L": "arm_lower_L", "hand_R": "arm_lower_R",
    "leg_thigh_L": "torso", "leg_thigh_R": "torso",
    "leg_calf_L": "leg_thigh_L", "leg_calf_R": "leg_thigh_R",
    "foot_L": "leg_calf_L", "foot_R": "leg_calf_R",
    "hair_back": "head_base",
    "hair_side_L": "hair_back", "hair_side_R": "hair_back",
}
for _n in [
    "hair_ribbon_L", "hair_ribbon_R", "ear_L", "ear_R", "earrings_L",
    "blush_L", "blush_R", "nose", "eye_base_L", "eye_base_R",
    "eye_iris_L", "eye_iris_R", "eyelash_L", "eyelash_R",
    "eyelid_crease_L", "eyelid_crease_R", "mouth_closed", "mouth_open",
    "mouth_fangs", "hair_bangs", "hairclip", "eyebrow_L", "eyebrow_R",
    "glasses", "whiskers_L", "whiskers_R",
]:
    PARENTS[_n] = "head_base"

Z_ORDER = [
    "tail", "ear_R", "ear_L", "hair_back", "hair_ribbon_R", "hair_ribbon_L",
    "earrings_L",
    "foot_R", "foot_L", "leg_calf_R", "leg_calf_L",
    "leg_thigh_R", "leg_thigh_L",
    "arm_upper_R", "arm_upper_L",
    "torso", "plush_bear",
    "arm_lower_R", "arm_lower_L",
    "hand_R", "hand_L",
    "head_base", "blush_R", "blush_L", "nose",
    "eye_base_R", "eye_base_L", "eye_iris_R", "eye_iris_L",
    "eyelash_R", "eyelash_L", "eyelid_crease_R", "eyelid_crease_L",
    "mouth_closed", "mouth_open", "mouth_fangs",
    "hair_side_R", "hair_side_L", "hair_bangs", "hairclip",
    "eyebrow_R", "eyebrow_L", "glasses", "whiskers_R", "whiskers_L",
]


def key_layer(rgba_in: np.ndarray) -> np.ndarray:
    """Return transparent RGBA uint8. If already transparent, keep as-is;
    otherwise apply pure-magenta (#FF00FF) chroma key + 1px despill."""
    if rgba_in.shape[2] == 4 and rgba_in[:, :, 3].min() < 255:
        return rgba_in.copy()
    rgb = rgba_in[:, :, :3]
    a = rgb.astype(np.int16)
    dist = np.abs(a - MAGENTA).max(axis=2)
    alpha = np.where(dist == 0, 0, 255).astype(np.uint8)
    out = rgb.copy()
    keyed = alpha == 0
    adj = np.zeros_like(keyed)
    adj[1:, :] |= keyed[:-1, :]
    adj[:-1, :] |= keyed[1:, :]
    adj[:, 1:] |= keyed[:, :-1]
    adj[:, :-1] |= keyed[:, 1:]
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    cast = adj & ~keyed & (np.minimum(r, b) - g > 40)
    if cast.any():
        cap = (g + 40).astype(np.uint8)
        out[:, :, 0] = np.where(cast, np.minimum(out[:, :, 0], cap), out[:, :, 0])
        out[:, :, 2] = np.where(cast, np.minimum(out[:, :, 2], cap), out[:, :, 2])
    return np.dstack([out, alpha])


def centroid(mask: np.ndarray):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return [round(float(xs.mean()), 1), round(float(ys.mean()), 1)]


def bbox_padded(mask: np.ndarray, w: int, h: int, pad: int = 4):
    ys, xs = np.nonzero(mask)
    return [
        max(0, int(xs.min()) - pad),
        max(0, int(ys.min()) - pad),
        min(w, int(xs.max()) + 1 + pad),
        min(h, int(ys.max()) + 1 + pad),
    ]


def write_rig_data_ts(out_space: Path, canvas_w: int, canvas_h: int, present_names: list[str], joints: dict) -> Path:
    ordered = [n for n in Z_ORDER if n in present_names]
    lines = [
        "// Auto-generated by scripts/build-rig.py from rig-skeleton.json.",
        "// Re-run build-rig.py whenever layers, pivots, or crops change.",
    ]
    for name in ordered:
        lines.append(f'import {name} from "./assets/rig/{name}.webp";')
    lines += [
        "",
        f"export const CANVAS = {{ w: {canvas_w}, h: {canvas_h} }} as const;",
        "",
        "export type PartName =",
    ]
    all_z_quoted = [f'"{n}"' for n in Z_ORDER]
    for i in range(0, len(all_z_quoted), 6):
        prefix = "  | "
        suffix = ";" if i + 6 >= len(all_z_quoted) else ""
        lines.append(prefix + " | ".join(all_z_quoted[i:i + 6]) + suffix)
    lines += [
        "",
        "export type PartDef = {",
        "  src: string;",
        "  parent: PartName | null;",
        "  pivot: [number, number];",
        "  crop: [number, number, number, number];",
        "};",
        "",
        "export const Z_ORDER: PartName[] = [",
    ]
    z_present = [f'"{n}"' for n in ordered]
    for i in range(0, len(z_present), 6):
        lines.append("  " + ", ".join(z_present[i:i + 6]) + ",")
    lines += [
        "];",
        "",
        "export const PARTS: Partial<Record<PartName, PartDef>> = {",
    ]
    for name in ordered:
        j = joints[name]
        parent_lit = "null" if j["parent"] is None else f'"{j["parent"]}"'
        px, py = j["pivot"]
        c0, c1, c2, c3 = j["crop"]
        lines.append(
            f"  {name}: {{ src: {name}, parent: {parent_lit}, pivot: [{px}, {py}], crop: [{c0}, {c1}, {c2}, {c3}] }},"
        )
    lines += ["};", ""]
    dest = out_space / "client" / "src" / "skin" / "rig-data.ts"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text("\n".join(lines), encoding="utf-8")
    return dest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", default=".", help="Directory containing full-canvas PNG layers")
    parser.add_argument("--out-space", default=None, help="Optional Space root to write cropped WebP layers + rig-data.ts")
    parser.add_argument("--canvas", default=None, help="Optional WxH override (defaults to first layer size)")
    parser.add_argument("--webp-quality", type=int, default=92, help="WebP encoding quality for --out-space crops")
    args = parser.parse_args()

    base = Path(args.input).resolve()
    out_png = base / "rig"
    out_png.mkdir(parents=True, exist_ok=True)

    layer_files = sorted(
        p for p in base.glob("*.png")
        if p.name not in SKIP and not p.name.startswith("master_") and p.stem in ALL_LAYERS
    )
    if not layer_files:
        print(f"No recognized rig layer PNGs found in {base}")
        return 1

    if args.canvas:
        canvas_w, canvas_h = (int(x) for x in args.canvas.lower().split("x"))
    else:
        with Image.open(layer_files[0]) as probe:
            canvas_w, canvas_h = probe.size

    masks = {}
    rgba_map = {}
    for p in layer_files:
        im = Image.open(p).convert("RGBA")
        if im.size != (canvas_w, canvas_h):
            print(f"ERROR: {p.name} is {im.size[0]}x{im.size[1]}, expected {canvas_w}x{canvas_h}")
            return 1
        rgba = key_layer(np.array(im))
        Image.fromarray(rgba, "RGBA").save(out_png / p.name)
        mask = rgba[:, :, 3] > 0
        if not mask.any():
            print(f"skip empty layer {p.name}")
            continue
        masks[p.stem] = mask
        rgba_map[p.stem] = rgba
        print(f"keyed {p.name}: opaque {mask.mean():.3f}")

    missing_core = [n for n in CORE_LAYERS if n not in masks]
    if missing_core:
        print(f"\nWARNING: missing {len(missing_core)} core layers: {', '.join(missing_core)}")
    missing_opt = [n for n in OPTIONAL_LAYERS if n not in masks]
    if missing_opt:
        print(f"INFO: skipping {len(missing_opt)} absent optional layers: {', '.join(missing_opt)}")

    joints = {}
    for name in Z_ORDER:
        if name not in masks:
            continue
        parent = PARENTS[name]
        # Fall back to head_base if hair_back is absent
        if parent == "hair_back" and "hair_back" not in masks and "head_base" in masks:
            parent = "head_base"
        own = centroid(masks[name])
        pivot, method = own, "centroid"
        if parent and parent in masks:
            inter = masks[name] & masks[parent]
            c = centroid(inter)
            if c and inter.sum() >= 50:
                pivot, method = c, f"intersection:{parent}({int(inter.sum())}px)"
        if name == "torso":
            ys, _ = np.nonzero(masks[name])
            cut = ys.min() + (ys.max() - ys.min()) * 2 / 3
            lower = masks[name].copy()
            lower[: int(cut), :] = False
            pivot, method = centroid(lower), "pelvis(lower-third centroid)"
        crop = bbox_padded(masks[name], canvas_w, canvas_h, pad=4)
        joints[name] = {
            "parent": parent if (parent is None or parent in masks) else None,
            "pivot": pivot,
            "pivot_method": method,
            "centroid": own,
            "crop": crop,
            "z": Z_ORDER.index(name) + 1,
        }

    skeleton = {
        "canvas": [canvas_w, canvas_h],
        "root": "torso",
        "z_order": [n for n in Z_ORDER if n in joints],
        "joints": joints,
    }
    (base / "rig-skeleton.json").write_text(
        json.dumps(skeleton, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Export debug overlay if a master image is present
    master_candidates = [base / f"master_{canvas_w}x{canvas_h}.png", base / "master.png"]
    master_path = next((m for m in master_candidates if m.exists()), None)
    if master_path:
        master = Image.open(master_path).convert("RGBA")
        if master.size != (canvas_w, canvas_h):
            master = master.resize((canvas_w, canvas_h), Image.Resampling.LANCZOS)
        bg = Image.new("RGBA", master.size, (40, 40, 48, 255))
        bg.alpha_composite(master)
        d = ImageDraw.Draw(bg)
        for name, j in joints.items():
            if j["parent"] and j["parent"] in joints:
                d.line([tuple(joints[j["parent"]]["pivot"]), tuple(j["pivot"])], fill=(255, 220, 0, 255), width=3)
        for name, j in joints.items():
            x, y = j["pivot"]
            d.ellipse([x - 12, y - 12, x + 12, y + 12], fill=(255, 0, 60, 255), outline=(255, 255, 255, 255), width=3)
            d.text((x + 16, y - 8), name, fill=(255, 255, 255, 255))
        bg.convert("RGB").save(base / "debug-skeleton.png")

    # Export tight-cropped WebP layers + auto-generated rig-data.ts into Space
    if args.out_space:
        out_space = Path(args.out_space).resolve()
        rig_webp_dir = out_space / "client" / "src" / "skin" / "assets" / "rig"
        rig_webp_dir.mkdir(parents=True, exist_ok=True)
        for name, j in joints.items():
            c0, c1, c2, c3 = j["crop"]
            cropped = Image.fromarray(rgba_map[name][c1:c3, c0:c2], "RGBA")
            cropped.save(rig_webp_dir / f"{name}.webp", "WEBP", quality=args.webp_quality, method=6)
        rig_data_path = write_rig_data_ts(out_space, canvas_w, canvas_h, list(joints.keys()), joints)
        print(f"\nExported {len(joints)} WebP crops -> {rig_webp_dir}")
        print(f"Generated -> {rig_data_path}")

    print(f"\n{len(joints)} joints -> {base / 'rig-skeleton.json'}")
    for n, j in joints.items():
        print(f"  {n:18s} parent={str(j['parent']):14s} pivot={j['pivot']} crop={j['crop']} {j['pivot_method']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
