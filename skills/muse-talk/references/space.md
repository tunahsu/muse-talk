# Building the Space

Create a TypeScript fullstack Space named after your character (e.g. 「和小葵聊天」) at `/home/hatch/workspace/ts-spaces/<slug>/` (referred to below as `<space>`). Build and publish only through your Space tools.

## 1. Files to Copy

Let `R` = `/home/hatch/muse-talk` and `T` = `$R/template`.

| Source | Destination in `<space>` | Kind |
|---|---|---|
| `T/server/src/actions.ts`, `privileged.ts`, `schema.ts`, `talk.ts` | `server/src/` (replace) | core |
| `T/server/src/character.json` | `server/src/` (edit for this character) | user |
| `T/server/src/fish-voice.example.json` | `server/src/fish-voice.json` (fill IDs only, NO `apiKey`) | user |
| `T/drizzle/0002_muse_talk.sql` | `drizzle/` (with journal entry) | core |
| `T/client/build.mjs`, `assets-required.json` | `client/` (replace) | core |
| `T/client/src/App.tsx`, `core/` | `client/src/` (replace) | core |
| `T/client/src/skin/` (`Skin.tsx`, `Stage.tsx`, `Composer.tsx`, `panels.tsx`, `scene.tsx`, `style.ts`, `icons.tsx`, `engine.ts`, `rig.tsx`, `rig-data.ts`) | `client/src/skin/` | look / rig |
| `R/scripts/fish-reply.py`, `R/scripts/preset-voice.py` | `<space>/scripts/` | core |
| (generated, `faces.md`) | `client/src/character/faces/*.webp` (10 files) | user |
| (generated, `skin.md`) | `client/src/skin/assets/{day,evening,night}-{portrait,landscape}.webp` (6 files) | user |
| (generated, `live2d.md` + `build-rig.py`) | `client/src/skin/assets/rig/*.webp` + auto-generated `rig-data.ts` | user |

Keep the scaffold's `main.tsx`, `api.ts`, `theme.css`, `index.html` (update `<title>`), and `spaceTarget.ts`. `main.tsx` must keep both `className="hatch-space-root"` and `data-hatch-space-root`.

## 2. Dependencies (`package.json`)

Ensure these dependencies are installed (no local TTS runtime packages, no local `file:` paths, no unused `recharts`):
- `@hatch/space-sdk`
- `@tanstack/react-query`
- `drizzle-orm`
- `onnxruntime-web` (`1.31.1`)
- `react` (`19.2.5`) / `react-dom` (`19.2.5`)

See `template/package.example.json` and `template/space.example.json` for reference.

## 3. Configuration

1. Write `<space>/server/src/character.json`:
   - `name`, `title`, `firstPerson`, `userName`, `greeting`, `persona`, `speakingStyle`
   - `install.spaceDir`: must match `<space>` **exactly** (used by `replyPrompt` and `requestPresetVoices` to invoke `<space>/scripts/fish-reply.py` and `preset-voice.py`).
2. Write `<space>/server/src/fish-voice.json`:
   - `{ "model": "s3-pro", "referenceIdJa": "...", "referenceIdZh": "..." }` — **never add an `apiKey` field**.
3. Create runtime audio folder: `mkdir -p <space>/shared/voice`.
4. Ensure `custom.fish-audio` connector is configured (`tts:write` permission).

## 4. Pre-build Asset Check & Build Rules

Before building, run:
```sh
python3 /home/hatch/muse-talk/scripts/check-assets.py <space>
```
- All **required** groups (10 faces, 6 room backgrounds, 33 core FK rig layers) must exist.
- The **optional** group (12 optional accessories) is summarized and skipped safely if absent.
- `client/build.mjs` runs the same required-asset check automatically, then bundles Moonshine Chinese ASR worker into `dist/assets/ears.worker.data` and `ears.wasm.data`.

Platform build rules already followed by the template:
- In `privileged.ts`, inline every Zod schema inside its contract definition.
- Keep `{...FIELDS.talk.text}` / `{...FIELDS.renameSession.title}` / `{...FIELDS.updateCharacter[key]}` on form fields (`actionFields<typeof Actions>()` with `{ type: "macro" }`).
- Agent-called actions (`saveReply`, `remember`, `voiceReady`, `saveSummary`) must **never** call `ctx.invalidateQueries()`.
- Database schema has only 4 tables: `sessions`, `turns`, `memories`, `settings`.

## 5. Verification Checklist

- [ ] `talk` returns streamed sentence 1 (`done: false`), then full reply (`done: true`, `repliedAt` set).
- [ ] `shared/voice/turn-<id>-1.mp3` is created and played in browser.
- [ ] Preset lines auto-warm into `shared/voice/preset-{ja,zh}-*.mp3`.
- [ ] Room clock speaks current date/time and opens calendar; old clock cache files get pruned.
- [ ] Sessions create / switch / rename / delete cleanly; memories add / list / delete cleanly.
- [ ] Settings toggles voice on/off, `ttsLang` (中文／日文), idle actions, room time, clear history, and collapsed **人設（靈魂）** editor.
- [ ] Debug drawer（「骨架」）toggles cleanly, sliders move joints without glitches, all 14 action buttons animate cleanly.
- [ ] On phone viewport, opening the software keyboard does **not** rescale the room or character.
