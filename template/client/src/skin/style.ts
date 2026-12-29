// The skin's stylesheet, as a string the skin puts in a <style>.
//
// The look is her scrapbook come to life: the pixel room is the page, and
// every control is a physical thing stuck onto it — die-cut stickers with
// white borders and a slight tilt, washi tape, a cat-eared clock plaque,
// notebook-paper panels with a plaid cover, paw stamps for checkboxes.
// Paper and stickers keep their cream color at every hour (they are objects
// in the room, not glass), so only the room's light changes with the scene.
// Touching the furniture is hinted by a twinkling sparkle glint, never a
// label plastered over the art; the name tag only pops on hover/focus.
export const CSS = `
.mt {
  --ink: #5a3348;
  --ink-dim: #a5718c;
  --paper: #fff9f1;
  --paper-line: rgba(232, 106, 146, 0.22);
  --pink: #f27ba7;
  --pink-deep: #e0507f;
  --pink-soft: #ffd9e7;
  --mint: #63c7ab;
  --mint-soft: #c9efe2;
  --lav: #b9a7e8;
  --lav-soft: #e4dcfb;
  --butter: #f2c14e;
  --butter-soft: #fdeec9;
  --accent: var(--pink-deep);
  --halo: rgba(255, 170, 205, 0.55);
  --bubble: #fffafc;
  --on-bubble: #4a2436;
  --bubble-line: #f2a7c3;
  --shade: linear-gradient(rgba(38, 18, 44, 0.42), transparent 24%, transparent 58%, rgba(38, 18, 44, 0.55));
  /* Only a whisper of depth: the room stays readable behind her. */
  --room-filter: blur(0.8px) brightness(0.93) saturate(0.98) contrast(1.02);
  --base: #2c1c34;
  /* Her dress plaid: pink bands crossed by mint, on cream. */
  --plaid:
    repeating-linear-gradient(90deg, rgba(242, 123, 167, 0.34) 0 14px, rgba(255, 255, 255, 0.35) 14px 28px),
    repeating-linear-gradient(0deg, rgba(99, 199, 171, 0.32) 0 7px, rgba(255, 249, 241, 0.4) 7px 28px),
    #ffeef5;
  --sticker-shadow: 0 3px 0 rgba(90, 51, 72, 0.14), 0 10px 22px rgba(120, 50, 85, 0.28);

  /* Fixed to the screen: the host adds its own insets around the page, so a
     page as tall as the viewport would slide under its header. The height
     is the locked --app-h from useSceneLayout, not the live viewport: the
     software keyboard shrinking the viewport must not reflow the grid or
     rescale the room behind it — it only translates the composer, bubble
     and panel up by --kb. The dvh fallback covers the first paint. */
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  height: var(--app-h, 100dvh);
  display: grid;
  grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr);
  overflow: hidden;
  background: var(--base);
  color: var(--ink);
  font: 15px/1.6 "Huninn", "Hiragino Maru Gothic ProN", "Yuanti TC", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
}
.mt.scene-evening {
  --halo: rgba(255, 180, 160, 0.6);
  --bubble: #fff8f2;
  --bubble-line: #f4b183;
  --shade: linear-gradient(rgba(74, 30, 48, 0.3), transparent 24%, transparent 58%, rgba(74, 30, 48, 0.45));
  --room-filter: blur(0.8px) brightness(0.95) saturate(0.99) contrast(1.02);
  --base: #5a3049;
}
.mt.scene-day {
  --halo: rgba(255, 170, 205, 0.5);
  --shade: linear-gradient(rgba(255, 240, 246, 0.22), transparent 24%, transparent 62%, rgba(255, 226, 238, 0.42));
  --room-filter: blur(0.6px) brightness(0.97) saturate(1) contrast(1.03);
  --base: #fdeef4;
}

/* ---------- basics ---------- */
.mt *, .mt *::before, .mt *::after { box-sizing: border-box; }
/* :where keeps the resets weaker than every rule below. */
:where(.mt) :where(h1, h2, h3, p, ul) { margin: 0; padding: 0; font: inherit; list-style: none; }
:where(.mt) :where(button) { min-height: 0; margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.mt button:disabled { cursor: default; opacity: 0.45; }
.mt :focus-visible { outline: 2.5px dashed var(--pink-deep); outline-offset: 3px; }
.mt svg { width: 22px; height: 22px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.mt svg.solid { fill: currentColor; stroke: none; }

.round { display: grid; place-items: center; flex: none; width: 44px; height: 44px; border-radius: 50%; transition: background 0.2s, color 0.2s, opacity 0.2s, transform 0.15s; }
.button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 8px 18px;
  border: 2px solid #fff; border-radius: 999px; background: var(--pink-soft); color: var(--ink);
  font-size: 14px; font-weight: 700; line-height: 1.4; white-space: nowrap;
  box-shadow: 0 2px 0 rgba(90, 51, 72, 0.15), 0 6px 14px rgba(120, 50, 85, 0.18);
  transition: background 0.2s, transform 0.15s;
}
.mt .button svg { width: 18px; height: 18px; }
.button.small { min-height: 32px; padding: 5px 13px; font-size: 12.5px; background: #fff; color: var(--ink-dim); }
.mt .button.small svg { width: 14px; height: 14px; }
.button.primary { background: linear-gradient(135deg, var(--pink), var(--pink-deep)); color: #fff; box-shadow: 0 3px 0 rgba(160, 40, 90, 0.35), 0 8px 20px rgba(224, 80, 127, 0.4); }
.button.danger { background: #d94f5c; color: #fff; }
.round:not(:disabled):active, .button:not(:disabled):active { transform: scale(0.94) rotate(-2deg); }
/* A strip of washi tape: translucent plaid, torn ends. */
.tape {
  position: absolute; z-index: 2; width: 54px; height: 17px; pointer-events: none;
  background:
    repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.45) 0 6px, transparent 6px 12px),
    rgba(127, 216, 195, 0.55);
  clip-path: polygon(2% 12%, 98% 0, 100% 82%, 0 100%);
  opacity: 0.9;
}
.said {
  width: fit-content; max-width: 84%; margin-left: auto; padding: 9px 15px;
  border: 2px solid #fff; border-radius: 18px 18px 5px 18px;
  background: var(--mint-soft); color: #14463a; font-size: 14px;
  box-shadow: 0 3px 0 rgba(20, 70, 58, 0.12), 0 8px 18px rgba(63, 174, 148, 0.28); overflow-wrap: anywhere;
}

/* ---------- the room ---------- */
/* The room is cover-fitted by useSceneLayout (scene.tsx), which sets the
   --scene-* box; the character is placed in the same coordinates, so the
   two never drift apart at any window size. The fallbacks only cover the
   first paint before that runs. */
.room {
  position: absolute; left: var(--scene-x, 0); top: var(--scene-y, 0);
  width: var(--scene-w, 100%); height: var(--scene-h, 100%);
}
.room picture, .room .shade { position: absolute; inset: 0; }
.room picture { opacity: 0; transition: opacity 1.6s; }
.room picture.shown { opacity: 1; }
/* Barely softened behind her, scaled a touch so the blur's soft edge
   never shows where the room exactly fits the window. */
.room img { display: block; width: 100%; height: 100%; object-fit: cover; filter: var(--room-filter); transform: scale(1.015); }
.room .shade {
  background:
    radial-gradient(ellipse at 50% 42%, transparent 46%, rgba(52, 24, 52, 0.24) 100%),
    var(--shade);
}

/* ---------- top-left: her name sticker and the cat clock plaque ---------- */
.topbar { position: relative; z-index: 3; display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: calc(14px + env(safe-area-inset-top)) 16px 8px; pointer-events: none; }
.top-left { display: grid; justify-items: start; gap: 14px; pointer-events: auto; }
.who {
  position: relative; display: flex; align-items: center; gap: 10px; min-width: 0;
  padding: 6px 16px 6px 6px; border: 3px solid #fff; border-radius: 999px;
  background: var(--paper); box-shadow: var(--sticker-shadow); transform: rotate(-1.2deg);
}
.who .tape { top: -9px; left: 34px; transform: rotate(-4deg); }
.who img { width: 40px; height: 40px; border: 2.5px solid var(--pink-soft); border-radius: 50%; object-fit: cover; }
.who > div { min-width: 0; }
.who h1 { overflow: hidden; font-size: 15.5px; font-weight: 800; line-height: 1.3; letter-spacing: 0.04em; text-overflow: ellipsis; white-space: nowrap; }
.who p { display: flex; align-items: center; gap: 6px; min-width: 8.5em; color: var(--ink-dim); font-size: 11.5px; line-height: 1.4; white-space: nowrap; }
.who p::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #45c486; box-shadow: 0 0 0 2px #d9f5e6; transition: background 0.3s; }
.who p.is-waiting::before { background: var(--pink); box-shadow: 0 0 0 2px var(--pink-soft); animation: blink 1.2s ease-in-out infinite; }
.who p.is-speaking::before { background: var(--mint); box-shadow: 0 0 0 2px var(--mint-soft); }
.who-bow { display: grid; place-items: center; color: var(--pink-deep); transform: rotate(10deg); }
.who-bow svg { width: 22px; height: 22px; }
@keyframes blink { 50% { opacity: 0.3; } }

/* A little wooden plaque with cat ears, like the clock on her wall.
   The drop-shadow follows the whole silhouette, ears included. */
.home-clock {
  position: relative; display: flex; align-items: center; gap: 10px;
  margin-left: 8px; padding: 9px 16px 8px 18px; border-radius: 18px;
  background: var(--paper); color: var(--ink); text-align: left;
  filter: drop-shadow(0 3px 0 rgba(90, 51, 72, 0.16)) drop-shadow(0 10px 20px rgba(120, 50, 85, 0.3));
  transform: rotate(0.8deg); transition: transform 0.15s;
}
.home-clock::before {
  /* Stitched inner border, like embroidery on the plaque's cushion. */
  content: ""; position: absolute; inset: 4px; border: 1.5px dashed var(--paper-line); border-radius: 14px; pointer-events: none;
}
.home-clock:active { transform: rotate(0deg) scale(0.96); }
.clock-ear {
  position: absolute; top: -13px; width: 24px; height: 22px; z-index: -1;
  background: var(--paper); clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
.clock-ear::after {
  content: ""; position: absolute; inset: 8px 6px 0; background: var(--pink-soft);
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
.ear-l { left: 16px; transform: rotate(-13deg); }
.ear-r { right: 16px; transform: rotate(13deg); }
.clock-face { display: grid; line-height: 1.15; }
.clock-face strong { font-size: 23px; font-weight: 800; letter-spacing: 0.05em; font-variant-numeric: tabular-nums; }
.clock-date { color: var(--ink-dim); font-size: 11.5px; font-weight: 700; white-space: nowrap; }
.clock-paw { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: var(--pink-soft); color: var(--pink-deep); transform: rotate(-10deg); }
.clock-paw svg { width: 20px; height: 20px; }
.home-clock[aria-expanded="true"] { background: var(--pink-soft); }
.home-clock[aria-expanded="true"] .clock-ear { background: var(--pink-soft); }
.home-clock[aria-expanded="true"] .clock-paw { background: #fff; }

/* ---------- room hotspots: a glint on the furniture, nothing more ---------- */
/* The hotspot layer shares the room's exact box, so each glint stays on
   its furniture however the room is cropped. Only the glints take taps;
   the layer itself lets drags and pokes through to her. The button is a
   generous invisible target; what shows is one twinkling sparkle with a
   soft halo, and a washi name tag that only pops on hover or focus. */
.hotspots {
  position: absolute; left: var(--scene-x, 0); top: var(--scene-y, 0); z-index: 2;
  width: var(--scene-w, 100%); height: var(--scene-h, 100%); pointer-events: none;
}
.hotspot {
  position: absolute; display: grid; place-items: center; width: 64px; height: 64px;
  transform: translate(-50%, -50%); pointer-events: auto;
}
.hotspot-glint { position: relative; display: grid; place-items: center; width: 40px; height: 40px; }
.hotspot-glint::before {
  content: ""; position: absolute; inset: -6px; border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 214, 232, 0.85), rgba(255, 214, 232, 0) 68%);
  animation: glint-halo 3.4s ease-in-out infinite;
}
.glint-main { display: grid; place-items: center; color: #fff; filter: drop-shadow(0 0 5px rgba(242, 123, 167, 0.95)) drop-shadow(0 2px 3px rgba(120, 50, 85, 0.45)); animation: glint-twinkle 3.4s ease-in-out infinite; }
.glint-main svg { width: 24px; height: 24px; }
.glint-side { position: absolute; top: 0; right: 0; display: grid; place-items: center; color: var(--pink-soft); filter: drop-shadow(0 0 4px rgba(242, 123, 167, 0.9)); animation: glint-twinkle 3.4s ease-in-out -1.7s infinite; }
.glint-side svg { width: 12px; height: 12px; }
.hotspot:nth-child(2) .glint-main, .hotspot:nth-child(2) .hotspot-glint::before { animation-delay: -0.9s; }
.hotspot:nth-child(3) .glint-main, .hotspot:nth-child(3) .hotspot-glint::before { animation-delay: -1.8s; }
.hotspot:nth-child(4) .glint-main, .hotspot:nth-child(4) .hotspot-glint::before { animation-delay: -2.6s; }
.hotspot:nth-child(5) .glint-main, .hotspot:nth-child(5) .hotspot-glint::before { animation-delay: -1.3s; }
@keyframes glint-twinkle {
  0%, 100% { opacity: 0.55; transform: scale(0.78) rotate(-8deg); }
  50% { opacity: 1; transform: scale(1.12) rotate(10deg); }
}
@keyframes glint-halo { 0%, 100% { opacity: 0.35; transform: scale(0.85); } 50% { opacity: 0.9; transform: scale(1.1); } }
.hotspot-tag {
  position: absolute; top: calc(50% + 24px); left: 50%; z-index: 1; padding: 2px 12px 3px;
  border-radius: 4px; background: var(--paper); color: var(--ink);
  font-size: 11.5px; font-weight: 800; letter-spacing: 0.14em; white-space: nowrap;
  box-shadow: 0 4px 12px rgba(120, 50, 85, 0.3);
  opacity: 0; transform: translate(-50%, -4px) rotate(-2deg); transition: opacity 0.18s, transform 0.18s; pointer-events: none;
}
.hotspot-tag::before {
  content: ""; position: absolute; top: -6px; left: 50%; width: 26px; height: 9px;
  background: rgba(242, 123, 167, 0.5); transform: translateX(-50%) rotate(-3deg);
}
.hotspot:hover .hotspot-tag, .hotspot:focus-visible .hotspot-tag, .hotspot:active .hotspot-tag {
  opacity: 1; transform: translate(-50%, 0) rotate(-2deg);
}
.hotspot:active .glint-main { color: var(--pink-soft); }

/* ---------- the side rail: die-cut stickers down the right edge ---------- */
.rail {
  position: absolute; right: 12px; top: 44%; z-index: 3; display: grid; gap: 12px;
  transform: translateY(-50%); transition: right 0.3s ease;
}
.rail-button {
  position: relative; display: grid; place-items: center; gap: 0; width: 58px; height: 58px;
  border: 3px solid #fff; border-radius: 20px; color: var(--ink);
  box-shadow: var(--sticker-shadow); transition: transform 0.15s, background 0.2s, color 0.2s;
}
.rail-button svg { width: 22px; height: 22px; }
.rail-button span { font-size: 10.5px; font-weight: 800; letter-spacing: 0.1em; line-height: 1.25; white-space: nowrap; }
.rail-button.tone-0 { background: var(--pink-soft); transform: rotate(-3deg); }
.rail-button.tone-1 { background: var(--mint-soft); transform: rotate(2.5deg); }
.rail-button.tone-2 { background: var(--lav-soft); transform: rotate(-2deg); }
.rail-button.tone-3 { background: var(--butter-soft); transform: rotate(3deg); }
.rail-button:active { transform: rotate(0deg) scale(0.92); }
.rail-button[aria-expanded="true"] {
  background: linear-gradient(150deg, var(--pink), var(--pink-deep)); color: #fff;
  transform: rotate(0deg) scale(1.06);
  box-shadow: 0 3px 0 rgba(160, 40, 90, 0.35), 0 12px 26px rgba(224, 80, 127, 0.45);
}
/* ---------- the stage: she stands close, the bubble floats ---------- */
/* She stands close to the camera, galgame-style: --fig-top and --fig-h
   come from useSceneLayout as fractions of the window, centred, filling
   most of its height with her feet behind the bubble and composer.
   Fixed, not stage-relative, so the keyboard shrinking the layout
   viewport moves neither her nor the room; the bubble grows upward over
   her skirt and legs, never her face, so she never moves, whatever she
   says. She layers under the room glints, the sticker rail, the panels
   and the composer, so nothing tappable is hidden behind her. */
.stage { position: relative; isolation: isolate; min-height: 0; }
.figure {
  position: fixed; top: var(--fig-top, 16dvh); left: 50%; z-index: 1;
  height: var(--fig-h, 82dvh); aspect-ratio: 1728 / 2304;
  /* Dragging (Stage.tsx) moves the whole figure rigidly: --drag-x/y is
     the spring offset from home, --drag-rot the dangle about the grab
     point (--grab-x/y). Head, neck and body never move against each
     other. touch-action none so a touch drag never scrolls the page. */
  transform: translate(calc(-50% + var(--drag-x, 0px)), var(--drag-y, 0px)) rotate(var(--drag-rot, 0deg));
  transform-origin: var(--grab-x, 50%) var(--grab-y, 20%);
  container-type: size;
  touch-action: none;
  transition: left 0.35s ease, top 0.35s ease, height 0.35s ease;
  cursor: grab;
  -webkit-user-select: none; user-select: none;
  -webkit-touch-callout: none;
  /* One rig-canvas unit (the rig is 1728x2304) in px, for JS transforms. */
  --rig-u: calc(100cqh / 2304);
}
.figure.is-dragging { z-index: 5; cursor: grabbing; transition: none; }
/* A panel opening slides her aside and shrinks her a little, so she
   peeks out from behind it instead of being swallowed by it. */
.has-panel .figure { left: calc(50% - 17vw); top: calc(var(--fig-top, 16dvh) + 10px); height: calc(var(--fig-h, 82dvh) * 0.9); }
.figure.is-dragging .halo { opacity: 0.95; }
.halo {
  position: absolute; inset: -10% -42%; z-index: -1; border-radius: 50%;
  background: radial-gradient(ellipse, var(--halo) 0%, transparent 68%);
  opacity: calc(0.35 + var(--level, 0) * 0.65);
  transform: scale(calc(0.95 + var(--level, 0) * 0.14));
}
.is-waiting .halo { animation: think 2.4s ease-in-out infinite; }
@keyframes think { 50% { opacity: 0.8; transform: scale(1.05); } }
/* The FK rig: a canvas (engine.ts) filling the figure box; the
   45-slot FK layers render inside it in fixed Z-Order. The img rule is only the
   no-Canvas2D static fallback stack. */
.rig { position: absolute; inset: 0; }
.rig canvas { display: block; }
.rig img {
  position: absolute; height: auto; pointer-events: none;
  -webkit-user-select: none; user-select: none; -webkit-user-drag: none;
}
/* Collapsible joint debug drawer: a small sticker tab on her left,
   opening a paper panel of sliders + action buttons. */
.rig-debug { position: absolute; left: max(4px, calc(50% - 50vw + 8px)); top: 34%; z-index: 6; pointer-events: none; }
.rig-debug-toggle {
  pointer-events: auto; writing-mode: vertical-rl; letter-spacing: 0.2em;
  padding: 10px 5px; border: 2px solid #fff; border-radius: 12px;
  background: var(--pink-soft, #f7c8dc); color: #7a2c4e; font-size: 12px;
  font-weight: 700; box-shadow: 0 3px 10px rgba(160, 40, 90, 0.3); cursor: pointer;
}
.rig-debug-drawer {
  pointer-events: auto; position: absolute; left: 34px; top: -30px;
  width: min(270px, 72vw); max-height: 62dvh; overflow-y: auto;
  padding: 12px; border: 2px solid #fff; border-radius: 16px;
  background: rgba(255, 248, 251, 0.96); color: #6b3550;
  box-shadow: 0 10px 28px rgba(120, 30, 70, 0.35); font-size: 13px;
}
.rig-debug-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.rig-debug-actions button, .rig-debug-row button {
  border: 1.5px solid #f2a7c3; border-radius: 999px; background: #fff;
  color: #a03a68; padding: 4px 10px; font-size: 12.5px; font-weight: 700; cursor: pointer;
}
.rig-debug-actions button:active, .rig-debug-row button:active { background: #ffe3ef; }
.rig-debug-row { display: grid; grid-template-columns: 52px 1fr 40px; align-items: center; gap: 8px; padding: 3px 0; }
.rig-debug-row input[type="range"] { width: 100%; accent-color: #e45d93; }
.rig-debug-row button { padding: 2px 4px; font-size: 11.5px; }
.rig-debug-row button:disabled { opacity: 0.35; }
/* Hearts that float up when her head is patted. */
.heart {
  position: absolute; z-index: 3; width: 22px; height: 22px; margin: -11px 0 0 -11px;
  color: var(--pink-deep); pointer-events: none; opacity: 0;
  animation: heart-float 1.45s ease-out forwards;
  filter: drop-shadow(0 3px 8px rgba(217, 79, 126, 0.45));
}
.heart svg { width: 100%; height: 100%; }
@keyframes heart-float {
  0% { opacity: 0; transform: translate(0, 6px) scale(0.5) rotate(-8deg); }
  18% { opacity: 1; transform: translate(calc(var(--heart-dx, 0px) * 0.3), -26px) scale(1.08) rotate(4deg); }
  100% { opacity: 0; transform: translate(var(--heart-dx, 0px), -104px) scale(0.92) rotate(10deg); }
}
.shadow {
  position: absolute; right: 12%; bottom: -6px; left: 12%; height: 26px; border-radius: 50%;
  background: radial-gradient(ellipse, rgba(110, 45, 80, 0.45), transparent 70%);
  /* The shadow stays on the ground while she is carried: it counteracts
     the drag's vertical offset and the dangle, follows her sideways,
     and shrinks/fades as --lift grows. */
  transform: translateY(calc(-1 * var(--drag-y, 0px))) rotate(calc(-1 * var(--drag-rot, 0deg)))
    scale(calc((1 - var(--level, 0) * 0.14) * (1 - var(--lift, 0) * 0.38)), calc(1 - var(--lift, 0) * 0.3));
  opacity: calc((1 - var(--level, 0) * 0.25) * (1 - var(--lift, 0) * 0.55));
}

/* --kb is the software keyboard's height (scene.tsx measures it against
   the locked page height, overlay or resizing keyboard alike); the bubble
   and composer ride up over it, the scene behind them stays put. */
.speech {
  position: absolute; right: 0; bottom: 10px; left: 0; z-index: 2; display: flex; justify-content: center; padding: 0 16px; pointer-events: none;
  transform: translateY(calc(-1 * var(--kb, 0px))); transition: transform 0.25s ease;
}
.bubble {
  position: relative; z-index: 0; display: grid; align-self: flex-end; place-items: center;
  width: min(100%, 620px); min-height: 76px; max-height: calc(var(--app-h, 100dvh) * 0.36);
  padding: 24px 24px 14px; border: 3px solid #fff; border-radius: 28px;
  /* A plaid ribbon along the top edge, over the bubble's own color, and a
     stitched seam inside like the frill on her dress. */
  background:
    repeating-linear-gradient(90deg, rgba(232, 106, 146, 0.4) 0 12px, rgba(255, 255, 255, 0.25) 12px 24px) top / 100% 15px no-repeat,
    repeating-linear-gradient(0deg, rgba(127, 216, 195, 0.45) 0 5px, transparent 5px 15px) top / 100% 15px no-repeat,
    var(--bubble);
  color: var(--on-bubble); box-shadow: 0 4px 0 rgba(90, 51, 72, 0.12), 0 18px 44px rgba(120, 50, 85, 0.32);
  pointer-events: auto;
}
.bubble::after {
  content: ""; position: absolute; inset: 5px; border: 1.5px dashed rgba(242, 167, 195, 0.75);
  border-radius: 23px; pointer-events: none;
}
.bubble::before {
  content: ""; position: absolute; top: -14px; left: calc(50% - 12px); z-index: -1;
  width: 24px; height: 14px; background: #fff;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
}
.nameplate {
  position: absolute; top: -15px; left: 20px; z-index: 1; padding: 3px 16px;
  border: 2.5px solid #fff; border-radius: 999px;
  background: linear-gradient(135deg, var(--pink), var(--pink-deep));
  color: #fff; font-size: 12.5px; font-weight: 800; letter-spacing: 0.14em; line-height: 1.5;
  box-shadow: 0 3px 0 rgba(160, 40, 90, 0.3), 0 6px 16px rgba(217, 79, 126, 0.4);
  transform: rotate(-2deg);
}
.bubble p { max-height: 100%; overflow-y: auto; font-size: 17.5px; line-height: 1.75; text-align: center; overflow-wrap: anywhere; word-break: auto-phrase; text-wrap: balance; animation: appear 0.25s ease-out; }
@keyframes appear { from { opacity: 0; } }
.dots { display: flex; gap: 7px; padding: 6px 0; }
.dots i { width: 9px; height: 9px; border-radius: 50%; background: var(--pink-deep); animation: hop 1.2s ease-in-out infinite; }
.dots i:nth-child(2) { animation-delay: 0.15s; }
.dots i:nth-child(3) { animation-delay: 0.3s; }
@keyframes hop { 0%, 60%, 100% { opacity: 0.45; } 30% { opacity: 1; transform: translateY(-5px); } }

/* ---------- the composer: a paper strip with a paw send stamp ---------- */
.composer {
  position: relative; z-index: 3; width: 100%; max-width: 668px; margin: 0 auto; padding: 0 14px calc(10px + env(safe-area-inset-bottom));
  transform: translateY(calc(-1 * var(--kb, 0px))); transition: transform 0.25s ease;
}
.messages { position: absolute; right: 14px; bottom: 100%; left: 14px; display: flex; justify-content: center; padding-bottom: 10px; pointer-events: none; }
.messages > * { pointer-events: auto; animation: appear 0.25s ease-out; }
.messages .said { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.note {
  padding: 5px 16px; border: 2px solid #fff; border-radius: 999px;
  background: var(--paper); color: var(--ink); font-size: 12.5px; font-weight: 700; text-align: center;
  box-shadow: var(--sticker-shadow); transform: rotate(-1deg);
}
.composer form {
  display: flex; align-items: center; gap: 4px; padding: 5px;
  border: 3px solid #fff; border-radius: 999px; background: var(--paper);
  box-shadow: 0 4px 0 rgba(90, 51, 72, 0.12), 0 14px 34px rgba(120, 50, 85, 0.3);
  transition: box-shadow 0.2s;
}
.composer form:focus-within { box-shadow: 0 4px 0 rgba(90, 51, 72, 0.12), 0 14px 34px rgba(120, 50, 85, 0.3), 0 0 0 3px var(--pink-soft); }
/* The whole pill shows the focus. The host's own focus frame on the field is a
   rectangle that does not fit it, and needs !important to go. */
.composer input, .composer input:focus, .composer input:focus-visible {
  flex: 1; min-width: 0; height: 44px; margin: 0; padding: 0 8px 0 16px; border: 0 !important; border-radius: 999px; outline: 0 !important; box-shadow: none !important;
  background: transparent !important; color: var(--ink); font: inherit; font-size: 16px; -webkit-appearance: none; appearance: none;
}
.composer input::placeholder { color: var(--ink-dim); opacity: 1; }
.act {
  background: linear-gradient(150deg, var(--pink), var(--pink-deep)); color: #fff;
  border: 2.5px solid #fff; box-shadow: 0 3px 0 rgba(160, 40, 90, 0.35), 0 8px 18px rgba(224, 80, 127, 0.45);
}
.act svg { width: 24px; height: 24px; }
.act:disabled { background: var(--pink-soft); color: #fff; box-shadow: none; }
.mic { background: var(--mint-soft); color: #1d7a63; border: 2.5px solid #fff; box-shadow: 0 2px 0 rgba(20, 70, 58, 0.15); }
.mic.is-loading { color: var(--pink-deep); animation: blink 1.2s ease-in-out infinite; }
.mic.is-listening { background: var(--mint); color: #fff; animation: listen 1.8s ease-in-out infinite; }
@keyframes listen { 50% { box-shadow: 0 0 0 6px rgba(99, 199, 171, 0.35); } }

/* ---------- panels: a notebook page in a plaid cover, taped in ---------- */
.scrim { position: absolute; inset: 0; z-index: 1; }
.panel {
  position: absolute; right: 10px; bottom: calc(186px + env(safe-area-inset-bottom)); left: auto; z-index: 4;
  display: flex; flex-direction: column; width: min(84vw, 348px);
  max-height: calc(var(--app-h, 100dvh) - 286px - env(safe-area-inset-top));
  padding: 9px; border: 3px solid #fff; border-radius: 24px; background: var(--plaid);
  box-shadow: 0 5px 0 rgba(90, 51, 72, 0.14), 0 22px 54px rgba(120, 50, 85, 0.4);
  animation: rise 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.2);
  transform: translateY(calc(-1 * var(--kb, 0px))) rotate(-0.4deg);
}
@keyframes rise { from { opacity: 0; transform: translateY(26px) rotate(1.5deg) scale(0.97); } }
.panel .tape { top: -9px; width: 64px; }
.panel .tape-l { left: 22px; transform: rotate(-7deg); }
.panel .tape-r { right: 22px; transform: rotate(6deg); background: repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.45) 0 6px, transparent 6px 12px), rgba(242, 193, 78, 0.55); }
.panel-paper {
  display: flex; flex-direction: column; min-height: 0; padding: 12px 16px 14px;
  border-radius: 16px; color: var(--ink);
  /* Dotted notebook paper. */
  background:
    radial-gradient(circle, rgba(232, 106, 146, 0.2) 1.3px, transparent 1.4px) 0 0 / 19px 19px,
    var(--paper);
  box-shadow: inset 0 0 0 1.5px rgba(232, 106, 146, 0.14);
}
.panel header { display: flex; align-items: center; justify-content: space-between; padding-left: 2px; }
.panel h2 { display: flex; align-items: center; gap: 8px; font-size: 16.5px; font-weight: 800; letter-spacing: 0.06em; }
.panel-paw { display: grid; place-items: center; width: 30px; height: 30px; border: 2px solid #fff; border-radius: 50%; background: var(--pink-soft); color: var(--pink-deep); transform: rotate(-10deg); box-shadow: 0 3px 8px rgba(224, 80, 127, 0.3); }
.panel-paw svg { width: 17px; height: 17px; }
.panel-close { width: 36px; height: 36px; border: 2.5px solid #fff; background: var(--pink); color: #fff; box-shadow: 0 3px 0 rgba(160, 40, 90, 0.3), 0 6px 14px rgba(224, 80, 127, 0.4); transform: rotate(3deg); }
.panel-close svg { width: 17px; height: 17px; stroke-width: 2.6; }
.panel-close:active { transform: rotate(-6deg) scale(0.92); }
.panel-body { overflow-y: auto; overscroll-behavior: contain; padding: 4px; }
.hint { padding: 8px 0; color: var(--ink-dim); font-size: 14px; }
.panel article { display: grid; gap: 10px; padding: 10px 0 14px; border-bottom: 1.5px dashed var(--paper-line); }
.panel article:last-of-type { border-bottom: 0; }
.reply { display: flex; align-items: flex-start; gap: 10px; max-width: 94%; }
.reply img { width: 38px; height: 38px; flex: none; border: 2.5px solid #fff; border-radius: 50%; object-fit: cover; box-shadow: 0 3px 8px rgba(120, 50, 85, 0.25); transform: rotate(-3deg); }
.reply p {
  margin-bottom: 6px; padding: 9px 15px; border: 2px solid #fff; border-radius: 5px 18px 18px 18px;
  background: #fff; font-size: 14px; box-shadow: 0 3px 0 rgba(90, 51, 72, 0.08), 0 6px 14px rgba(120, 50, 85, 0.12);
  overflow-wrap: anywhere;
}
.panel li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1.5px dashed var(--paper-line); font-size: 14px; }
.panel li:last-child { border-bottom: 0; }
.panel li span { min-width: 0; overflow-wrap: anywhere; }
.setting { display: grid; justify-items: start; padding: 13px 0; border-bottom: 1.5px dashed var(--paper-line); }
.setting:last-child { border-bottom: 0; }
.setting.inline { grid-template-columns: 1fr auto; align-items: center; gap: 16px; }
.setting h3 { font-weight: 800; }
.setting p { color: var(--ink-dim); font-size: 13px; }
.setting > .button, .setting > .choices, .segments { margin-top: 10px; }
/* The soul editor sits last and collapsed: notebook fields for who she is
   and how she talks, behind a full-width toggle row. */
.soul-setting { justify-items: stretch; }
.soul-toggle {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  width: 100%; min-height: 44px; padding: 2px 2px; text-align: left;
  font: inherit; font-weight: 800; color: var(--ink);
}
.soul-chevron { display: grid; place-items: center; flex: none; color: var(--ink-dim); }
.soul-chevron svg { width: 18px; height: 18px; transform: rotate(180deg); transition: transform 0.2s; }
.soul-toggle[aria-expanded="true"] .soul-chevron svg { transform: rotate(0deg); }
.soul-body { margin-top: 2px; }
.soul-form { display: grid; gap: 12px; width: 100%; margin-top: 12px; }
.soul-field { display: grid; gap: 5px; }
.soul-field > span { font-size: 12.5px; font-weight: 800; color: #7a63c9; }
.soul-field input, .soul-field textarea {
  width: 100%; box-sizing: border-box; padding: 9px 13px;
  border: 2px dashed rgba(185, 167, 232, 0.8); border-radius: 14px;
  background: #fff; color: var(--ink); font: inherit; font-size: 14px; line-height: 1.55;
  -webkit-appearance: none; appearance: none; resize: vertical;
}
.soul-field input { border-radius: 999px; }
.soul-actions { flex-wrap: wrap; }
.soul-feedback { color: #1d7a63; font-size: 13px; font-weight: 700; }
.choices { display: flex; gap: 8px; }
.segments { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; width: 100%; padding: 5px; border: 2px dashed var(--paper-line); border-radius: 16px; background: rgba(255, 255, 255, 0.65); }
.segments-2 { grid-template-columns: repeat(2, 1fr); }
.segments button { min-height: 38px; border-radius: 11px; font-size: 14px; font-weight: 700; color: var(--ink-dim); transition: background 0.2s, color 0.2s, transform 0.15s; }
.segments button:active { transform: scale(0.95); }
.segments button[aria-pressed="true"] {
  background: linear-gradient(150deg, var(--pink), var(--pink-deep)); color: #fff;
  box-shadow: 0 2px 0 rgba(160, 40, 90, 0.3), 0 6px 14px rgba(224, 80, 127, 0.35);
}
/* The switch knob carries her paw. */
.switch { position: relative; width: 56px; height: 33px; border: 2.5px solid #fff; border-radius: 999px; background: #e8d5de; box-shadow: inset 0 2px 5px rgba(90, 51, 72, 0.18); transition: background 0.2s; }
.switch::after {
  content: ""; position: absolute; top: 2px; left: 3px; width: 25px; height: 25px; border-radius: 50%;
  background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cg fill='%23e0507f'%3E%3Cellipse cx='12' cy='15.6' rx='4.7' ry='3.7'/%3E%3Cellipse cx='5.2' cy='11' rx='1.9' ry='2.4'/%3E%3Cellipse cx='9' cy='7.6' rx='2' ry='2.6'/%3E%3Cellipse cx='13.6' cy='7.3' rx='2' ry='2.6'/%3E%3Cellipse cx='18.2' cy='10.4' rx='1.9' ry='2.4'/%3E%3C/g%3E%3C/svg%3E") center / 16px no-repeat;
  box-shadow: 0 2px 6px rgba(90, 51, 72, 0.3); transition: transform 0.22s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.switch[aria-checked="true"] { background: var(--pink); }
.switch[aria-checked="true"]::after { transform: translateX(23px) rotate(14deg); }

/* ---------- calendar, on the notebook page ---------- */
.cal-head { display: flex; align-items: center; justify-content: space-between; padding: 6px 0 10px; }
.cal-head h3 { font-size: 16.5px; font-weight: 800; letter-spacing: 0.05em; }
.cal-head .round { width: 38px; height: 38px; border: 2.5px solid #fff; background: var(--mint-soft); color: #1d7a63; box-shadow: 0 3px 0 rgba(20, 70, 58, 0.15), 0 6px 12px rgba(63, 174, 148, 0.3); }
.cal-head .round svg { width: 18px; height: 18px; transform: rotate(-90deg); }
.cal-head .round.cal-next svg { transform: rotate(90deg); }
.cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; text-align: center; }
.cal-grid span { display: grid; place-items: center; aspect-ratio: 1; font-size: 14px; font-weight: 600; border-radius: 50%; }
.cal-week span { aspect-ratio: auto; padding: 3px 0; color: #1d7a63; font-size: 12.5px; font-weight: 800; }
.cal-grid span.is-today {
  background: linear-gradient(150deg, var(--pink), var(--pink-deep)); color: #fff; font-weight: 800;
  border: 2.5px solid #fff; box-shadow: 0 3px 0 rgba(160, 40, 90, 0.3), 0 7px 16px rgba(224, 80, 127, 0.45);
  transform: rotate(-4deg) scale(1.08);
}
.cal-today { text-align: center; padding-top: 12px; font-weight: 700; }

/* ---------- sessions: a washi-tag chip and notebook rows ---------- */
.session-chip {
  position: relative; display: flex; align-items: center; gap: 7px; max-width: 210px;
  margin-left: 10px; padding: 6px 14px 6px 11px; border: 2.5px solid #fff; border-radius: 999px;
  background: var(--lav-soft); color: var(--ink); font-size: 12.5px; font-weight: 800;
  box-shadow: var(--sticker-shadow); transform: rotate(-1.6deg); transition: transform 0.15s, background 0.2s;
}
.session-chip .tape { top: -8px; left: 18px; width: 38px; height: 13px; transform: rotate(-5deg); }
.session-chip svg { width: 16px; height: 16px; flex: none; color: #7a63c9; }
.session-chip-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-chip:active { transform: rotate(0deg) scale(0.95); }
.session-chip[aria-expanded="true"] { background: var(--lav); color: #fff; }
.session-chip[aria-expanded="true"] svg { color: #fff; }
.new-session { width: 100%; margin: 6px 0 4px; }
.new-session svg { width: 16px; height: 16px; stroke-width: 2.6; }
.session-list li { gap: 8px; padding: 7px 8px; border: 2px dashed transparent; border-radius: 16px; }
.session-list li.is-active {
  border-color: rgba(185, 167, 232, 0.75); background: rgba(228, 220, 251, 0.55);
  box-shadow: 0 3px 0 rgba(90, 51, 72, 0.08); transform: rotate(-0.4deg);
}
.session-main { display: grid; gap: 1px; flex: 1; min-width: 0; text-align: left; }
.session-title { overflow: hidden; font-size: 14.5px; font-weight: 800; text-overflow: ellipsis; white-space: nowrap; }
.session-meta { color: var(--ink-dim); font-size: 11.5px; font-weight: 600; }
.session-now {
  display: inline-block; margin-right: 6px; padding: 0 8px; border-radius: 999px;
  background: linear-gradient(135deg, var(--pink), var(--pink-deep)); color: #fff;
  font-size: 10.5px; font-style: normal; font-weight: 800; transform: rotate(-2deg);
}
.session-actions { display: flex; align-items: center; gap: 5px; flex: none; }
.session-act { width: 32px; height: 32px; border: 2px solid #fff; background: var(--mint-soft); color: #1d7a63; box-shadow: 0 2px 0 rgba(20, 70, 58, 0.15); }
.session-act svg { width: 15px; height: 15px; }
.session-rename { display: flex; gap: 6px; width: 100%; }
.session-rename input {
  flex: 1; min-width: 0; height: 38px; padding: 0 12px; border: 2px dashed rgba(185, 167, 232, 0.8);
  border-radius: 999px; background: #fff; color: var(--ink); font: inherit; font-size: 14px;
  -webkit-appearance: none; appearance: none;
}
.session-summary {
  margin: 10px 0 2px; padding: 10px 14px; border: 2px dashed rgba(185, 167, 232, 0.7); border-radius: 16px;
  background: repeating-linear-gradient(0deg, transparent 0 23px, rgba(185, 167, 232, 0.3) 23px 24.5px), #fff;
  transform: rotate(0.4deg);
}
.session-summary h3 { font-size: 12.5px; font-weight: 800; color: #7a63c9; }
.session-summary p { font-size: 13px; line-height: 24.5px; overflow-wrap: anywhere; }

@media (min-width: 960px) {
  .scrim { display: none; }
  .panel { top: calc(72px + env(safe-area-inset-top)); right: 20px; bottom: 88px; left: auto; width: 384px; max-height: none; }
  /* Desktop has room to slide her clear of the panel at full size. */
  .has-panel .figure { left: calc(50% - 210px); top: var(--fig-top, 16dvh); height: var(--fig-h, 82dvh); }
  .has-panel .rail { right: 420px; }
  .has-panel .speech { padding-right: 436px; }
}

@media (prefers-reduced-motion: reduce) {
  .mt *, .mt *::before { animation: none !important; transition: none !important; }
}
`;
