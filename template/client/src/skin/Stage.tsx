// The character: her whole body standing in the room, and what she is saying.
//
// She is a layered 2.5D rig (see rig.tsx) stacked from pixel-aligned
// full-canvas layers: breathing, blinking, hair/braid/tail pendulum
// physics, ears, and a mouth that follows the Japanese line's kana
// shapes at the voice's volume. Head and body are locked together —
// the neck seam never moves. Emotion
// arrives per sentence from the core and glides between parameter sets.
// She stands close to the camera in a fixed place whatever she says: the
// figure is sized against the window by useSceneLayout (scene.tsx), feet
// behind the bubble that floats over her skirt and legs.
//
// She can also be picked up: pressing on her and moving past a small
// threshold drags the whole figure (one rigid translation plus a slight
// dangle rotation about the grab point — head, neck and body never move
// against each other), she switches to a startled face while held, and
// letting go springs her back home with a little overshoot before her
// normal emotion returns. A press that never crosses the threshold is a
// poke, as before. The drag offset lives in CSS vars on the figure
// (--drag-x/y/rot, --lift for the ground shadow) driven by a small
// spring simulation here; the rig reads the drag velocity for its
// hair/braid/tail pendulums.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { playSfx } from "../core/audio";
import { audioLevel, type ActionName, type Emotion, type GestureName, type Mood } from "../core/talk";
import { text } from "../core/text";
import { Rig } from "./rig";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Movement (px) before a press counts as a drag rather than a poke.
const DRAG_THRESHOLD = 10;

type Physics = {
  x: number; y: number; vx: number; vy: number;
  tx: number; ty: number;
  rot: number; rotV: number;
  mode: "idle" | "drag" | "return";
  raf: number; last: number;
};
type Drag = {
  pointerId: number;
  startX: number; startY: number;
  grabX: number; grabY: number; // pointer pos where the drag activated
  startOffsetX: number; startOffsetY: number;
  active: boolean;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
};

export type PokeZone = "head" | "face" | "body";

type Heart = { id: number; x: number; y: number; dx: number; delay: number };

export function Stage({
  name, greeting, mood, emotion, line, spoken, voiceSource, gesture, action, voiceOn,
  onPoke, onDragStart, onDragHold, onLand,
}: {
  /** The current soul's name and greeting (editable in settings, and by her). */
  name: string;
  greeting: string;
  mood: Mood;
  emotion: Emotion;
  line: string | null;
  spoken: string | null;
  voiceSource: string | null;
  gesture: { name: GestureName; seq: number; durationMs?: number } | null;
  action: { name: ActionName; seq: number; durationMs?: number } | null;
  voiceOn: boolean;
  onPoke: (zone: PokeZone) => void;
  onDragStart: () => void;
  onDragHold: () => void;
  onLand: () => void;
}) {
  const figureRef = useRef<HTMLDivElement | null>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;
  const [pokes, setPokes] = useState(0);
  // Startled face from drag activation until she has sprung back home.
  const [scared, setScared] = useState(false);
  // Raised above the bubble/composer while held or flying back.
  const [lifted, setLifted] = useState(false);
  const [hearts, setHearts] = useState<Heart[]>([]);
  const heartSeq = useRef(0);
  const voiceOnRef = useRef(voiceOn);
  voiceOnRef.current = voiceOn;
  const callbacks = useRef({ onPoke, onDragStart, onDragHold, onLand });
  callbacks.current = { onPoke, onDragStart, onDragHold, onLand };
  // How far she was carried this drag, and whether landing should react.
  const dragInfo = useRef({ maxLift: 0, startedAt: 0, holdTimer: 0 as ReturnType<typeof setTimeout> | 0, landPending: false });

  const phys = useRef<Physics>({
    x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, rot: 0, rotV: 0,
    mode: "idle", raf: 0, last: 0,
  });
  const drag = useRef<Drag | null>(null);
  // Drag velocity (px/s) for the rig's pendulums.
  const dragMotion = useRef({ vx: 0, vy: 0 });

  // Her voice, as a smoothed level the stylesheet reads for the halo and
  // shadow. The rig reads the raw level itself for the mouth.
  useEffect(() => {
    const box = figureRef.current;
    if (!box || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let level = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const raw = moodRef.current === "speaking" ? audioLevel() : 0;
      level += (raw - level) * (raw > level ? 0.55 : 0.12);
      if (level < 0.002) level = 0;
      box.style.setProperty("--level", level.toFixed(3));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => () => cancelAnimationFrame(phys.current.raf), []);

  function applyVars() {
    const box = figureRef.current;
    if (!box) return;
    const p = phys.current;
    box.style.setProperty("--drag-x", `${p.x.toFixed(1)}px`);
    box.style.setProperty("--drag-y", `${p.y.toFixed(1)}px`);
    box.style.setProperty("--drag-rot", `${p.rot.toFixed(2)}deg`);
    // How far she is lifted above her home spot; the ground shadow
    // shrinks and fades with it (style.ts).
    box.style.setProperty("--lift", clamp(-p.y / 240, 0, 1).toFixed(3));
  }

  function settle() {
    const p = phys.current;
    p.x = 0; p.y = 0; p.vx = 0; p.vy = 0; p.tx = 0; p.ty = 0;
    p.rot = 0; p.rotV = 0; p.mode = "idle"; p.raf = 0;
    dragMotion.current.vx = 0;
    dragMotion.current.vy = 0;
    applyVars();
    setScared(false);
    setLifted(false);
    if (dragInfo.current.landPending) {
      dragInfo.current.landPending = false;
      if (voiceOnRef.current) playSfx("land");
      callbacks.current.onLand();
    }
  }

  function step(now: number) {
    const p = phys.current;
    const dt = clamp((now - p.last) / 1000, 0.001, 0.033);
    p.last = now;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Follow the pointer exactly, no dangle, no spring overshoot.
      p.x = p.tx; p.y = p.ty; p.vx = 0; p.vy = 0; p.rot = 0; p.rotV = 0;
      dragMotion.current.vx = 0;
      dragMotion.current.vy = 0;
      applyVars();
      if (p.mode === "return") { settle(); return; }
      p.raf = requestAnimationFrame(step);
      return;
    }
    // Held: stiff spring so she tracks the pointer with a slight lag.
    // Released: softer and underdamped, so she overshoots home a little
    // and bounces into place.
    const stiffness = p.mode === "drag" ? 190 : 95;
    const damping = p.mode === "drag" ? 23 : 11;
    p.vx += ((p.tx - p.x) * stiffness - p.vx * damping) * dt;
    p.vy += ((p.ty - p.y) * stiffness - p.vy * damping) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // Dangle: she tilts against her horizontal motion, feet lagging,
    // pivoting about the grab point (transform-origin in style.ts).
    const targetRot = clamp(-p.vx * 0.011, -11, 11);
    p.rotV += ((targetRot - p.rot) * 70 - p.rotV * 9) * dt;
    p.rot = clamp(p.rot + p.rotV * dt, -14, 14);
    dragMotion.current.vx = p.vx;
    dragMotion.current.vy = p.vy;
    applyVars();
    if (
      p.mode === "return" &&
      Math.abs(p.x) < 0.6 && Math.abs(p.y) < 0.6 &&
      Math.abs(p.vx) < 9 && Math.abs(p.vy) < 9 && Math.abs(p.rot) < 0.4
    ) {
      settle();
      return;
    }
    p.raf = requestAnimationFrame(step);
  }

  function startLoop() {
    const p = phys.current;
    if (p.raf) return;
    p.last = performance.now();
    p.raf = requestAnimationFrame(step);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const box = figureRef.current;
    if (!box) return;
    try {
      box.setPointerCapture(e.pointerId);
    } catch {
      // Capture refused; moves outside the figure may be missed.
    }
    const p = phys.current;
    const rect = box.getBoundingClientRect();
    // Dangle about the point she was grabbed by.
    box.style.setProperty("--grab-x", `${clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100).toFixed(1)}%`);
    box.style.setProperty("--grab-y", `${clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100).toFixed(1)}%`);
    // Home box (current offset removed, rotation ignored — it is small),
    // and how far she may be carried. She is big now and her feet already
    // sit behind the composer, so the old feet-above-the-composer rule
    // would forbid dragging down at all: instead her face stays in frame
    // sideways (centre within a margin of each edge, and never more than
    // half her width from home), her head is not pushed off the top, and
    // she can be pulled down a little until her chin nears the bubble.
    const homeLeft = rect.left - p.x;
    const homeTop = rect.top - p.y;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const centreX = homeLeft + rect.width / 2;
    const bounds = {
      minX: Math.min(0, Math.max(56 - centreX, -rect.width * 0.55)),
      maxX: Math.max(0, Math.min(vw - 56 - centreX, rect.width * 0.55)),
      minY: Math.min(0, 6 - homeTop),
      maxY: clamp(vh - 270 - (homeTop + rect.height * 0.24), 0, vh * 0.14),
    };
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY,
      grabX: e.clientX, grabY: e.clientY,
      startOffsetX: p.x, startOffsetY: p.y,
      active: false,
      bounds,
    };
    // Freeze any spring-back while she is held, even before the press
    // turns into a drag.
    p.mode = "drag";
    p.tx = p.x; p.ty = p.y; p.vx = 0; p.vy = 0;
    startLoop();
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_THRESHOLD) return;
      // Past the threshold it is a drag, not a poke. The activation
      // point becomes the origin so she does not jump by the threshold.
      d.active = true;
      d.grabX = e.clientX;
      d.grabY = e.clientY;
      d.startOffsetX = phys.current.x;
      d.startOffsetY = phys.current.y;
      setScared(true);
      setLifted(true);
      dragInfo.current.maxLift = 0;
      dragInfo.current.startedAt = performance.now();
      if (voiceOnRef.current) playSfx("grab");
      callbacks.current.onDragStart();
      dragInfo.current.holdTimer = setTimeout(() => {
        if (drag.current?.active) callbacks.current.onDragHold();
      }, 2800);
    }
    const p = phys.current;
    p.tx = clamp(d.startOffsetX + (e.clientX - d.grabX), d.bounds.minX, d.bounds.maxX);
    p.ty = clamp(d.startOffsetY + (e.clientY - d.grabY), d.bounds.minY, d.bounds.maxY);
    dragInfo.current.maxLift = Math.max(dragInfo.current.maxLift, -p.ty, Math.abs(p.tx) * 0.6);
  }

  function endPointer(e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    drag.current = null;
    if (dragInfo.current.holdTimer) clearTimeout(dragInfo.current.holdTimer);
    const p = phys.current;
    if (!d.active && !cancelled) {
      // A poke, zoned by where it landed on her: face, head (pat), body.
      setPokes((n) => n + 1);
      const box = figureRef.current;
      const rect = box?.getBoundingClientRect();
      const relX = rect ? (e.clientX - rect.left) / rect.width : 0.5;
      const relY = rect ? (e.clientY - rect.top) / rect.height : 0.5;
      const zone: PokeZone =
        relY > 0.1 && relY < 0.28 && relX > 0.3 && relX < 0.7 ? "face"
        : relY <= 0.3 ? "head"
        : "body";
      if (voiceOnRef.current) playSfx("poke");
      if (zone === "head") {
        // Hearts float up from the pat, galgame-style.
        const spawned = [0, 1, 2].map((i) => ({
          id: ++heartSeq.current,
          x: relX * 100 + (i - 1) * 7,
          y: relY * 100,
          dx: (i - 1) * 26 + (Math.random() * 14 - 7),
          delay: i * 90,
        }));
        setHearts((old) => [...old.slice(-6), ...spawned]);
        setTimeout(() => {
          setHearts((old) => old.filter((h) => !spawned.some((s) => s.id === h.id)));
        }, 1600);
      }
      if (zone === "body") {
        // Startled hop away from the poke, springing back home.
        p.vx = (relX < 0.5 ? 1 : -1) * 190;
        p.vy = -300;
        dragInfo.current.landPending = false;
      }
      callbacks.current.onPoke(zone);
    } else if (d.active && !cancelled) {
      // Carried and let go: landing reacts if she was lifted properly.
      const heldMs = performance.now() - dragInfo.current.startedAt;
      dragInfo.current.landPending = dragInfo.current.maxLift > 46 || heldMs > 900;
    }
    p.mode = "return";
    p.tx = 0;
    p.ty = 0;
    startLoop();
  }

  return (
    <main className="stage">
      <div
        className={`figure is-${mood}${lifted ? " is-dragging" : ""}`}
        ref={figureRef}
        role="img"
        aria-label={name}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, false)}
        onPointerCancel={(e) => endPointer(e, true)}
        onDragStart={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="halo" />
        <Rig
          mood={mood}
          emotion={emotion}
          spoken={spoken}
          voiceSource={voiceSource}
          pokeSignal={pokes}
          scared={scared}
          dragMotion={dragMotion}
          gesture={gesture}
          action={action}
        />
        {hearts.map((h) => (
          <span
            key={h.id}
            className="heart"
            style={{ left: `${h.x}%`, top: `${h.y}%`, animationDelay: `${h.delay}ms`, ["--heart-dx" as string]: `${h.dx}px` }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="solid"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg>
          </span>
        ))}
        <div className="shadow" />
      </div>
      <div className="speech">
        <div className="bubble" aria-live="polite">
          <span className="nameplate">{name}</span>
          {mood === "waiting" ? (
            <span className="dots" role="img" aria-label={text.thinking}>
              <i />
              <i />
              <i />
            </span>
          ) : (
            <p key={line}>{line ?? greeting}</p>
          )}
        </div>
      </div>
    </main>
  );
}
