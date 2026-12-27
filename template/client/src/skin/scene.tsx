// The room behind the character: day, evening or night, by the clock or as chosen.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import dayLandscape from "./assets/day-landscape.webp";
import dayPortrait from "./assets/day-portrait.webp";
import eveningLandscape from "./assets/evening-landscape.webp";
import eveningPortrait from "./assets/evening-portrait.webp";
import nightLandscape from "./assets/night-landscape.webp";
import nightPortrait from "./assets/night-portrait.webp";

const ROOMS = {
  day: { portrait: dayPortrait, landscape: dayLandscape },
  evening: { portrait: eveningPortrait, landscape: eveningLandscape },
  night: { portrait: nightPortrait, landscape: nightLandscape },
};

export type Scene = keyof typeof ROOMS;
export type SceneChoice = Scene | "auto";

export const SCENE_CHOICES: SceneChoice[] = ["auto", "day", "evening", "night"];

const STORAGE_KEY = "muse-talk:scene";

function sceneAt(date: Date): Scene {
  const hour = date.getHours();
  if (hour >= 6 && hour < 16) return "day";
  if (hour >= 16 && hour < 19) return "evening";
  return "night";
}

// The choice is this viewer's own, so it stays in the browser, where storage
// may be refused; it then holds until the page closes.
function savedChoice(): SceneChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return SCENE_CHOICES.find((choice) => choice === saved) ?? "auto";
  } catch {
    return "auto";
  }
}

export function useScene() {
  const [choice, setChoice] = useState(savedChoice);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  function choose(value: SceneChoice) {
    setChoice(value);
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // not kept
    }
  }
  return { scene: choice === "auto" ? sceneAt(now) : choice, choice, choose };
}

// The scene layout: the room image cover-fitted to the window as a
// backdrop, and the character placed close to the camera in front of it,
// galgame-style — she fills most of the window's height, her feet fall
// below the speech bubble and composer, and the room behind her is
// only lightly softened (style.ts) so its details stay readable. Her size is
// a fraction of the window, not of the room: portrait aims for 0.84 of
// the height but caps her width at 1.16 of the window's, so on a tall
// phone her paws just reach the edges instead of leaving the frame, and
// her head starts below the name/clock/session stickers stacked at the
// top left. Landscape has room to spare sideways, so she stands 1.06 of
// the height with her head near the top. Either way her face sits well
// above where the bubble can grow to, and the room's clickable glints
// and the sticker UI layer above her (style.ts), so nothing tappable is
// ever hidden behind her. The room itself keeps its old framing: in
// portrait it is zoomed in and anchored by the rug line so the desk,
// bed, clock and shelves stay where the hotspots expect them; in
// landscape it anchors near the top, since the floor no longer matters
// and the window and shelves behind her head do.
//
// The scene size is locked outright: the room, the character and the page
// height (--app-h) are fitted once to the layout viewport and never
// refitted for a height-only shrink on a touch screen, which is the
// software keyboard (or browser chrome) eating height. The keyboard only
// ever pushes the composer, bubble and panel up by --kb, a transform; the
// background and the character do not move or rescale at all. A real
// resize still re-fits everything: a width change (rotation, a dragged
// desktop window, split screen), any resize with a fine pointer, or a
// height taller than the locked one (the keyboard closing after a
// rotation mid-typing, or a first lock taken while it was already open).
// The portrait/landscape choice also comes from the locked size, never
// from a CSS aspect-ratio query: the keyboard shrinking the viewport past
// square used to swap in the landscape room inside the portrait box,
// which read as the background suddenly zooming.
const ROOM_ASPECT = { portrait: 864 / 1536, landscape: 1152 / 648 };
// height/top are fractions of the window height, maxWidth a fraction of
// its width (the rig canvas is 1328x2004); topMin keeps her face clear
// of the fixed-height sticker stack on short portrait windows. feet is
// only the room's anchor line in portrait, not where she stands now.
const FIGURE = {
  portrait: { height: 0.84, maxWidth: 1.16, top: 0.155, topMin: 140, feet: 0.75, zoom: 1.22 },
  landscape: { height: 1.06, maxWidth: 0.66, top: 0.012, topMin: 0, feet: 0.805, zoom: 1 },
};
const RIG_ASPECT = 1328 / 2004;

export function useSceneLayout() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [landscape, setLandscape] = useState(() => window.innerWidth >= window.innerHeight);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const el: HTMLDivElement = root;
    const touch = window.matchMedia("(pointer: coarse)");
    let lockedW = 0;
    let lockedH = 0;
    function apply() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (!lockedW || Math.abs(w - lockedW) > 1 || !touch.matches || h > lockedH + 1) {
        lockedW = w;
        lockedH = h;
      }
      const landscape = lockedW >= lockedH;
      setLandscape(landscape);
      const aspect = landscape ? ROOM_ASPECT.landscape : ROOM_ASPECT.portrait;
      const figure = landscape ? FIGURE.landscape : FIGURE.portrait;
      const sceneW = Math.max(lockedW, lockedH * aspect) * figure.zoom;
      const sceneH = sceneW / aspect;
      const sceneX = (lockedW - sceneW) / 2;
      // Portrait keeps the room anchored by the rug line, so the
      // furniture and its hotspots hold their places and the rug's edge
      // clears the bubble-and-composer block. Landscape anchors near the
      // top instead: on a wide window the room overflows vertically, and
      // the window and shelves behind her head matter more than the
      // floor her feet no longer touch.
      const feetTargetY = Math.min(0.84 * lockedH, Math.max(0.62 * lockedH, lockedH - 250));
      const sceneY = landscape
        ? -Math.min(0.05 * sceneH, Math.max(0, sceneH - lockedH))
        : Math.min(0, Math.max(lockedH - sceneH, feetTargetY - figure.feet * sceneH));
      // Close to the camera: as tall as the window allows, width-capped
      // so she does not swallow the side rail or the room glints, head
      // below the sticker stack in portrait. Her feet land behind the
      // bubble and composer, the way a visual novel crops at the thigh.
      const figH = Math.min(figure.height * lockedH, (figure.maxWidth * lockedW) / RIG_ASPECT);
      const figTop = Math.max(figure.topMin, figure.top * lockedH);
      const set = (name: string, value: number) => el.style.setProperty(name, `${Math.round(value)}px`);
      set("--app-h", lockedH);
      set("--scene-w", sceneW);
      set("--scene-h", sceneH);
      set("--scene-x", sceneX);
      set("--scene-y", sceneY);
      set("--fig-h", figH);
      set("--fig-top", figTop);
      // The keyboard's height, from geometry alone: how much of the locked
      // page height the visual viewport no longer shows. This covers both
      // an overlay keyboard (layout viewport untouched, visual viewport
      // shorter) and one that resizes the layout viewport (innerHeight and
      // the visual viewport shrink together) — either way the composer is
      // translated up by exactly the covered part, and nothing reflows.
      // No focus check: focusout fires while the keyboard is still
      // closing, and reading the size then used to lock in the shrunk
      // height and rescale the room on the way out.
      const vv = window.visualViewport;
      const kb = vv
        ? Math.max(0, lockedH - vv.height - vv.offsetTop)
        : Math.max(0, lockedH - h);
      set("--kb", kb);
    }
    apply();
    window.addEventListener("resize", apply);
    window.visualViewport?.addEventListener("resize", apply);
    window.visualViewport?.addEventListener("scroll", apply);
    return () => {
      window.removeEventListener("resize", apply);
      window.visualViewport?.removeEventListener("resize", apply);
      window.visualViewport?.removeEventListener("scroll", apply);
    };
  }, []);
  return { ref, landscape };
}

export function Room({ scene, landscape }: { scene: Scene; landscape: boolean }) {
  return (
    <div className="room" aria-hidden="true">
      {(Object.keys(ROOMS) as Scene[]).map((name) => (
        <picture key={name} className={name === scene ? "shown" : ""}>
          <img src={landscape ? ROOMS[name].landscape : ROOMS[name].portrait} alt="" />
        </picture>
      ))}
      <div className="shade" />
    </div>
  );
}
