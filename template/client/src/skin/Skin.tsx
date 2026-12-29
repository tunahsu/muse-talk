// The skin: a pink and mint room by the window whose light follows the time
// of day, the character standing close to the camera in front of it, galgame-style,
// with a glow that follows her voice, a frilly speech bubble with her
// Traditional Chinese subtitles,
// and a text field. She speaks Japanese; the microphone hears Chinese
// (core/ears.moonshine.worker.ts).
//
// She is also touchable, galgame-style: pat her head, poke her face or
// body, pick her up and drop her, or leave her alone and she stretches,
// fixes her hair, yawns or hums — each with a gesture and, with
// cooldowns so she never gets noisy, a preset line in the current voice
// (core/preset.ts). Idle actions can be turned off in settings.
//
// This folder is the whole look, and the part to change for a new one. What it
// may use of the rest is listed in skills/muse-talk/references/skin.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { character } from "../../../server/src/talk";
import { faceOf } from "../core/faces";
import { pickLine, presetLine } from "../core/preset";
import { talk, useTalk, type GestureName, type PresetLine } from "../core/talk";
import { text } from "../core/text";
import { Composer } from "./Composer";
import { ICONS } from "./icons";
import { CalendarPanel, MemoryPanel, SessionPanel, SettingsPanel } from "./panels";
import { Room, useScene, useSceneLayout } from "./scene";
import { Stage, type PokeZone } from "./Stage";
import { CSS } from "./style";

type PanelName = "memory" | "log" | "settings" | "calendar";

/** The side rail: round glass buttons down the right edge of the room. */
const RAIL: { name: PanelName; icon: keyof typeof ICONS; label: () => string; short: string }[] = [
  { name: "memory", icon: "memory", label: () => text.memory, short: "記憶" },
  { name: "log", icon: "log", label: () => text.log, short: "對話" },
  { name: "settings", icon: "settings", label: () => text.settings, short: "設定" },
];

type RoomObject = "window" | "clock" | "shelf" | "desk" | "bed";

/** Clickable spots on the room itself, in the room image's own
 * coordinates (fractions of its width/height), so they stay on their
 * furniture at any window size. The landscape crop has no wall clock,
 * so the clock spot only exists in portrait; the clock pill in the
 * top bar covers it there. She stands close to the camera now and
 * fills the middle of the frame, so each spot sits on the part of its
 * furniture that still shows beside her — the window's lower pane and
 * the desk's left end on the left, the clock, shelves and the bed's
 * lower corner on the right, clear of the sticker rail — and the
 * glints layer above her regardless, so every star stays visible and
 * tappable. */
const HOTSPOTS: Record<"portrait" | "landscape", { kind: RoomObject; icon: keyof typeof ICONS; label: () => string; x: number; y: number }[]> = {
  portrait: [
    { kind: "window", icon: "window", label: () => text.roomWindow, x: 24, y: 42 },
    { kind: "clock", icon: "clock", label: () => text.roomClock, x: 66.5, y: 24 },
    { kind: "shelf", icon: "book", label: () => text.roomShelf, x: 76, y: 33 },
    { kind: "desk", icon: "lamp", label: () => text.roomDesk, x: 23, y: 52 },
    { kind: "bed", icon: "bed", label: () => text.roomBed, x: 78, y: 71 },
  ],
  landscape: [
    { kind: "window", icon: "window", label: () => text.roomWindow, x: 24, y: 11 },
    { kind: "shelf", icon: "book", label: () => text.roomShelf, x: 67, y: 14 },
    { kind: "desk", icon: "lamp", label: () => text.roomDesk, x: 18, y: 55 },
    { kind: "bed", icon: "bed", label: () => text.roomBed, x: 85, y: 55 },
  ],
};

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

/** The clock, ticking once a minute. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => {
      const next = new Date();
      setNow((old) => (next.getMinutes() === old.getMinutes() && next.getHours() === old.getHours() ? old : next));
    }, 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// Preset-line pacing: a poke line at most every few seconds, an idle line
// at most about once a minute and a half. Gestures always react.
const POKE_LINE_COOLDOWN = 3_400;
const DRAG_LINE_COOLDOWN = 5_000;
const IDLE_LINE_COOLDOWN = 75_000;
const IDLE_AFTER_ACTIVITY = 20_000;

/** Idle life, aligned with the engine's track durations (skin/engine.ts
 * ACTIONS / GESTURE_TRACKS): durationMs is the track length plus its
 * fade-out tail, and gestureOnly time-warps the track to span exactly
 * that window. Entries without a lineKey are silent — she just does the
 * movement (the v4 cat_paw / head_tilt / peek actions). When a line is
 * spoken instead, the voice length takes over the timing (sayPreset). */
const IDLE_ACTIONS: {
  gesture: GestureName;
  lineKey?: string;
  emotion: Parameters<typeof talk.gestureOnly>[0]["emotion"];
  durationMs: number;
}[] = [
  { gesture: "stretch", lineKey: "idle-stretch", emotion: "happy", durationMs: 3400 },
  { gesture: "braid", lineKey: "idle-braid", emotion: "neutral", durationMs: 3500 },
  { gesture: "yawn", lineKey: "idle-yawn", emotion: "sleepy", durationMs: 2900 },
  { gesture: "ask", lineKey: "idle-ask", emotion: "neutral", durationMs: 2700 },
  { gesture: "sway", lineKey: "idle-hum", emotion: "happy", durationMs: 3600 },
  { gesture: "think", lineKey: "idle-quiet", emotion: "thinking", durationMs: 3200 },
  { gesture: "cat_paw", emotion: "happy", durationMs: 2900 },
  { gesture: "head_tilt", emotion: "happy", durationMs: 2600 },
  { gesture: "peek", emotion: "shy", durationMs: 3200 },
];

export function Skin() {
  const state = useTalk();
  const { scene, choice, choose } = useScene();
  const { ref: layoutRef, landscape } = useSceneLayout();
  const [panel, setPanel] = useState<PanelName | null>(null);
  const close = useCallback(() => setPanel(null), []);
  const now = useNow();
  const lastActivity = useRef(Date.now());
  const lastLineAt = useRef(0);
  const lastLineKey = useRef<string | null>(null);
  const lastIdleLineAt = useRef(0);
  const pokeTimes = useRef<number[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const panelRef = useRef(panel);
  panelRef.current = panel;

  useEffect(() => {
    document.title = character.title;
    void talk.load();
  }, []);

  /** Say a preset line if the cooldown allows; gesture either way. */
  const sayLine = useCallback((key: string, gesture: GestureName, cooldown: number) => {
    const line = presetLine(key);
    if (!line) return;
    const now = Date.now();
    if (now - lastLineAt.current < cooldown) {
      talk.pokeGesture(gesture);
      return;
    }
    if (talk.sayPreset(line)) {
      lastLineAt.current = now;
      lastLineKey.current = key;
    } else {
      talk.pokeGesture(gesture);
    }
  }, []);

  const onPoke = useCallback(
    (zone: PokeZone) => {
      lastActivity.current = Date.now();
      const now = Date.now();
      pokeTimes.current = [...pokeTimes.current.filter((t) => now - t < 2600), now];
      const rapid = pokeTimes.current.length;
      if (rapid >= 7) {
        sayLine("rapid-2", "rapid", 0);
        pokeTimes.current = [];
        return;
      }
      if (rapid >= 4) {
        sayLine("rapid-1", "rapid", 0);
        return;
      }
      const gesture: GestureName = zone === "head" ? "pat" : zone;
      const line = pickLine(zone, lastLineKey.current);
      sayLine(line.key, gesture, POKE_LINE_COOLDOWN);
    },
    [sayLine],
  );

  const onDragStart = useCallback(() => {
    lastActivity.current = Date.now();
    const line = pickLine("drag", lastLineKey.current);
    sayLine(line.key, "grab", DRAG_LINE_COOLDOWN);
  }, [sayLine]);

  const onDragHold = useCallback(() => {
    sayLine("hold-1", "grab", 0);
  }, [sayLine]);

  const onLand = useCallback(() => {
    lastActivity.current = Date.now();
    const line = pickLine("land", lastLineKey.current);
    sayLine(line.key, "land", 1800);
  }, [sayLine]);

  /** Say a one-off line (the clock announcement) with its gesture. */
  const sayDynamic = useCallback((line: PresetLine, gesture: GestureName) => {
    lastActivity.current = Date.now();
    if (talk.sayPreset(line)) {
      lastLineAt.current = Date.now();
      lastLineKey.current = line.key;
    } else {
      talk.pokeGesture(gesture);
    }
  }, []);

  /** Tapping the room itself: she reacts, and the shelf and clock also
   * open their panel (memories, calendar). The desk is just a line. */
  const onObject = useCallback(
    (kind: RoomObject) => {
      lastActivity.current = Date.now();
      if (kind === "clock") {
        const d = new Date();
        const hh = String(d.getHours()).padStart(2, "0");
        const mm = String(d.getMinutes()).padStart(2, "0");
        // The line speaks the date and weekday too, so the cache key
        // carries the full date: a time-only key would replay a stale
        // date at the same time on a later day.
        const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
        sayDynamic(
          {
            key: `room-clock-${ymd}-${hh}${mm}`,
            emotion: "happy",
            gesture: "point",
            text: `現在是 ${d.getMonth() + 1} 月 ${d.getDate()} 日星期${WEEKDAYS[d.getDay()]} ${hh}:${mm}`,
            spoken: `今日は${d.getMonth() + 1}月${d.getDate()}日、${WEEKDAYS_JA[d.getDay()]}曜日。今は${d.getHours()}時${d.getMinutes()}分だよ`,
          },
          "look",
        );
        setPanel("calendar");
        return;
      }
      if (kind === "window") {
        const line = presetLine(`room-window-${scene}`);
        if (line) sayDynamic(line, "look");
        return;
      }
      if (kind === "bed") {
        sayLine(pickLine("room-bed", lastLineKey.current).key, "yawn", 0);
        return;
      }
      if (kind === "desk") {
        sayLine(pickLine("room-desk", lastLineKey.current).key, "hum", 0);
        return;
      }
      sayLine(pickLine("room-shelf", lastLineKey.current).key, "look", 0);
      setPanel("memory");
    },
    [scene, sayDynamic, sayLine],
  );

  // Idle life: after a while untouched she does a small action, sometimes
  // with a line. Checked on a slow interval; every action reschedules
  // the next one 24-42s out.
  useEffect(() => {
    let nextIdleAt = Date.now() + 28_000 + Math.random() * 14_000;
    const id = setInterval(() => {
      const now = Date.now();
      const s = stateRef.current;
      if (!s.idleOn || s.mood !== "idle" || panelRef.current) return;
      if (document.visibilityState !== "visible") return;
      if (now < nextIdleAt || now - lastActivity.current < IDLE_AFTER_ACTIVITY) return;
      nextIdleAt = now + 24_000 + Math.random() * 18_000;
      const action = IDLE_ACTIONS[Math.floor(Math.random() * IDLE_ACTIONS.length)]!;
      const line = action.lineKey ? presetLine(action.lineKey) : undefined;
      const maySpeak = line && now - lastIdleLineAt.current > IDLE_LINE_COOLDOWN && Math.random() < 0.7;
      if (maySpeak && talk.sayPreset(line, action.gesture)) {
        lastIdleLineAt.current = now;
        lastLineAt.current = now;
        lastLineKey.current = line.key;
      } else {
        talk.gestureOnly({
          emotion: action.emotion,
          gesture: action.gesture,
          durationMs: action.durationMs,
        });
      }
    }, 4000);
    return () => clearInterval(id);
  }, []);

  return (
    <div
      ref={layoutRef}
      className={`mt scene-${scene} ${panel ? "has-panel" : ""}`}
      lang="zh-Hant"
      onPointerDown={() => { lastActivity.current = Date.now(); }}
      onKeyDown={() => { lastActivity.current = Date.now(); }}
    >
      <style>{CSS}</style>
      <Room scene={scene} landscape={landscape} />

      <header className="topbar">
        <div className="top-left">
          <div className="who sticker">
            <span className="tape" aria-hidden="true" />
            <img src={faceOf("neutral")} alt="" />
            <div>
              <h1>{state.character.name}</h1>
              <p className={`is-${state.mood}`}>{text[state.mood]}</p>
            </div>
            <span className="who-bow" aria-hidden="true">{ICONS.bow}</span>
          </div>
          <button
            className="home-clock"
            aria-label={`${text.roomClock} ${now.getMonth() + 1} 月 ${now.getDate()} 日 星期${WEEKDAYS[now.getDay()]} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`}
            aria-expanded={panel === "calendar"}
            onClick={() => onObject("clock")}
          >
            <span className="clock-ear ear-l" aria-hidden="true" />
            <span className="clock-ear ear-r" aria-hidden="true" />
            <span className="clock-face">
              <strong>
                {String(now.getHours()).padStart(2, "0")}:{String(now.getMinutes()).padStart(2, "0")}
              </strong>
              <span className="clock-date">
                {now.getMonth() + 1} 月 {now.getDate()} 日 星期{WEEKDAYS[now.getDay()]}
              </span>
            </span>
            <span className="clock-paw" aria-hidden="true">{ICONS.paw}</span>
          </button>
          <button
            className="session-chip"
            aria-label={`${text.sessions} ${state.sessions.find((s) => s.id === state.sessionId)?.title ?? ""}`}
            aria-expanded={panel === "log"}
            onClick={() => setPanel(panel === "log" ? null : "log")}
          >
            <span className="tape" aria-hidden="true" />
            {ICONS.log}
            <span className="session-chip-title">
              {state.sessions.find((s) => s.id === state.sessionId)?.title ?? text.sessions}
            </span>
          </button>
        </div>
      </header>

      <div className="hotspots">
        {HOTSPOTS[landscape ? "landscape" : "portrait"].map((spot) => (
          <button
            key={spot.kind}
            className="hotspot"
            style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
            aria-label={spot.label()}
            onClick={() => onObject(spot.kind)}
          >
            <span className="hotspot-glint" aria-hidden="true">
              <span className="glint-main">{ICONS.sparkle}</span>
              <span className="glint-side">{ICONS.sparkle}</span>
            </span>
            <span className="hotspot-tag" aria-hidden="true">{spot.label()}</span>
          </button>
        ))}
      </div>

      <nav className="rail" aria-label={text.settings}>
        {RAIL.map((item, i) => (
          <button
            key={item.name}
            className={`rail-button tone-${i}`}
            aria-label={item.label()}
            aria-expanded={panel === item.name}
            onClick={() => setPanel(panel === item.name ? null : item.name)}
          >
            {ICONS[item.icon]}
            <span>{item.short}</span>
          </button>
        ))}
      </nav>

      <Stage
        name={state.character.name}
        greeting={state.character.greeting}
        mood={state.mood}
        emotion={state.emotion}
        line={state.line}
        spoken={state.spoken}
        voiceSource={state.voiceSource}
        gesture={state.gesture}
        action={state.action}
        voiceOn={state.voiceOn}
        onPoke={onPoke}
        onDragStart={onDragStart}
        onDragHold={onDragHold}
        onLand={onLand}
      />
      <Composer state={state} />

      {panel === "calendar" && <CalendarPanel now={now} onClose={close} />}
      {panel === "log" && <SessionPanel state={state} onClose={close} />}
      {panel === "memory" && <MemoryPanel onClose={close} />}
      {panel === "settings" && (
        <SettingsPanel voiceOn={state.voiceOn} ttsLang={state.ttsLang} idleOn={state.idleOn} scene={choice} onScene={choose} onClose={close} />
      )}
    </div>
  );
}
