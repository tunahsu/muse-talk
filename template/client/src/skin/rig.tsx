// The character, rendered by the FK engine (engine.ts) over the
// 45-layer fixed package: one flat sprite list (sleeves behind the
// dress, forearms/cuff/hands coupled in front of it — see engine.ts) driven by a
// pure-math forward-kinematics solver — no static emotion pose layers.
// This component only hosts the canvas, forwards talk state into the
// engine, and offers a collapsible debug drawer (joint sliders + action
// triggers) for checking the rig by hand.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Emotion, GestureName, Mood } from "../core/talk";
import {
  ACTION_NAMES,
  RigEngine,
  type ActionName,
  type Channel,
} from "./engine";
import { CANVAS, PARTS, Z_ORDER } from "./rig-data";

const DEBUG_SLIDERS: { channel: Channel; label: string; min: number; max: number }[] = [
  { channel: "armUpperL", label: "左上臂", min: -96, max: 30 },
  { channel: "armLowerL", label: "左前臂", min: -178, max: 115 },
  { channel: "armDepthL", label: "左臂景深", min: 0.55, max: 1 },
  { channel: "handL", label: "左手腕", min: -45, max: 45 },
  { channel: "handTurnL", label: "左掌翻面", min: 0, max: 1 },
  { channel: "armUpperR", label: "右上臂", min: -30, max: 96 },
  { channel: "armLowerR", label: "右前臂", min: -115, max: 178 },
  { channel: "armDepthR", label: "右臂景深", min: 0.55, max: 1 },
  { channel: "handR", label: "右手腕", min: -45, max: 45 },
  { channel: "handTurnR", label: "右掌翻面", min: 0, max: 1 },
  { channel: "legThighL", label: "左大腿", min: -25, max: 20 },
  { channel: "legCalfL", label: "左小腿", min: -25, max: 20 },
  { channel: "legThighR", label: "右大腿", min: -20, max: 25 },
  { channel: "legCalfR", label: "右小腿", min: -20, max: 25 },
  { channel: "headRot", label: "頭", min: -18, max: 18 },
  { channel: "rootY", label: "重心 Y", min: -60, max: 50 },
  { channel: "rootRot", label: "身體傾斜", min: -10, max: 10 },
  { channel: "tailRot", label: "尾巴", min: -45, max: 45 },
  { channel: "earL", label: "左耳", min: -16, max: 16 },
  { channel: "earR", label: "右耳", min: -16, max: 16 },
  { channel: "hairSideL", label: "左側髮", min: -16, max: 16 },
  { channel: "hairSideR", label: "右側髮", min: -16, max: 16 },
  { channel: "eyeOpen", label: "眼睛開合", min: 0, max: 1.2 },
  { channel: "eyeSmile", label: "笑眼弧度", min: 0, max: 1 },
  { channel: "mouthOpen", label: "嘴巴開合", min: 0, max: 1 },
  { channel: "blush", label: "腮紅", min: 0, max: 1 },
  { channel: "browInner", label: "眉毛", min: -22, max: 22 },
];
const ACTION_LABELS: Record<ActionName, string> = {
  wave_hand: "揮手",
  raise_both_hands: "雙手高舉",
  shy: "害羞",
  nod: "點頭",
  shake_head: "搖頭",
  point: "指",
  shrug: "攤手",
  bow: "鞠躬",
  jump: "跳",
  stretch: "伸懶腰",
  cat_paw: "貓爪賣萌",
  proud: "得意叉腰",
  peek: "遮臉偷看",
  head_tilt: "歪頭賣萌",
};

export function Rig({
  mood, emotion, spoken, voiceSource, pokeSignal, scared, dragMotion, gesture, action,
}: {
  mood: Mood;
  emotion: Emotion;
  spoken: string | null;
  voiceSource: string | null;
  pokeSignal: number;
  // Held in the air (or springing back): drag_cat pose overrides emotion.
  scared: boolean;
  // Whole-figure drag velocity in px/s, written by Stage's spring.
  dragMotion: RefObject<{ vx: number; vy: number }>;
  // Latest one-shot gesture (pat, land, stretch, ...); durationMs is
  // the voice length its track should span, when known.
  gesture: { name: GestureName; seq: number; durationMs?: number } | null;
  // Latest body action from the reply protocol ({emotion, action, ...}).
  action: { name: ActionName; seq: number; durationMs?: number } | null;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RigEngine | null>(null);
  const [failed, setFailed] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [overrides, setOverrides] = useState<Partial<Record<Channel, number>>>({});
  const live = useRef({ mood, emotion, spoken, voiceSource, scared });
  live.current = { mood, emotion, spoken, voiceSource, scared };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let engine: RigEngine | null = null;
    try {
      engine = new RigEngine(host);
    } catch {
      setFailed(true);
      return;
    }
    engineRef.current = engine;
    // Feed the engine from rAF so drag velocity stays live without
    // re-rendering React every frame.
    let raf = 0;
    const feed = () => {
      raf = requestAnimationFrame(feed);
      engine?.setInput({
        ...live.current,
        dragVx: dragMotion.current?.vx ?? 0,
        dragVy: dragMotion.current?.vy ?? 0,
        figH: host.clientHeight || 600,
      });
    };
    raf = requestAnimationFrame(feed);
    return () => {
      cancelAnimationFrame(raf);
      engine?.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastPoke = useRef(pokeSignal);
  useEffect(() => {
    if (pokeSignal !== lastPoke.current) {
      lastPoke.current = pokeSignal;
      engineRef.current?.poke();
    }
  }, [pokeSignal]);

  const lastGestureSeq = useRef(gesture?.seq ?? 0);
  useEffect(() => {
    if (gesture && gesture.seq !== lastGestureSeq.current) {
      lastGestureSeq.current = gesture.seq;
      engineRef.current?.gesture(gesture.name, gesture.durationMs);
    }
  }, [gesture]);

  const lastActionSeq = useRef(action?.seq ?? 0);
  useEffect(() => {
    if (action && action.seq !== lastActionSeq.current) {
      lastActionSeq.current = action.seq;
      engineRef.current?.triggerAction(action.name, action.durationMs);
    }
  }, [action]);

  const setSlider = (channel: Channel, value: number | null) => {
    engineRef.current?.setOverride(channel, value);
    setOverrides((old) => {
      const next = { ...old };
      if (value === null) delete next[channel];
      else next[channel] = value;
      return next;
    });
  };

  return (
    <div className="rig" ref={hostRef}>
      {failed &&
        // Engine unavailable: the same 45 layers stacked statically in
        // Z-Order, so she is still herself, just still.
        Z_ORDER.map((name) => {
          const p = PARTS[name];
          if (!p) return null;
          return (
            <img
              key={name}
              src={p.src}
              alt=""
              draggable={false}
              style={{
                left: `${(p.crop[0] / CANVAS.w) * 100}%`,
                top: `${(p.crop[1] / CANVAS.h) * 100}%`,
                width: `${((p.crop[2] - p.crop[0]) / CANVAS.w) * 100}%`,
              }}
            />
          );
        })}
      <div
        className="rig-debug"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerMove={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="rig-debug-toggle"
          aria-label={debugOpen ? "關閉關節除錯面板" : "打開關節除錯面板"}
          aria-expanded={debugOpen}
          onClick={() => setDebugOpen((o) => !o)}
        >
          骨架
        </button>
        {debugOpen && (
          <div className="rig-debug-drawer" role="group" aria-label="關節除錯面板">
            <div className="rig-debug-actions">
              {ACTION_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-label={`觸發動作 ${ACTION_LABELS[name]}`}
                  onClick={() => engineRef.current?.triggerAction(name)}
                >
                  {ACTION_LABELS[name]}
                </button>
              ))}
              <button
                type="button"
                aria-label="清除所有關節覆寫"
                onClick={() => {
                  engineRef.current?.clearOverrides();
                  setOverrides({});
                }}
              >
                重置
              </button>
            </div>
            {DEBUG_SLIDERS.map(({ channel, label, min, max }) => (
              <label key={channel} className="rig-debug-row">
                <span>{label}</span>
                <input
                  type="range"
                  aria-label={`${label}角度`}
                  min={min}
                  max={max}
                  step={channel === "eyeOpen" || channel === "eyeSmile" || channel === "mouthOpen" || channel === "blush" || channel === "handTurnL" || channel === "handTurnR" || channel === "armDepthL" || channel === "armDepthR" ? 0.01 : 1}
                  value={overrides[channel] ?? (channel === "eyeOpen" || channel === "armDepthL" || channel === "armDepthR" ? 1 : channel === "blush" ? 0.45 : channel === "handTurnL" || channel === "handTurnR" ? 0.22 : 0)}
                  onChange={(e) => setSlider(channel, Number(e.target.value))}
                />
                <button
                  type="button"
                  aria-label={`放開${label}`}
                  disabled={overrides[channel] === undefined}
                  onClick={() => setSlider(channel, null)}
                >
                  放開
                </button>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
