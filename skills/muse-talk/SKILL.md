---
name: muse-talk
description: Make, update and change a Muse space for talking with a character by voice — Traditional Chinese subtitles, Fish Audio cloud Japanese/Chinese speech (via the custom.fish-audio secure connector), two-stage streaming replies, a pure Canvas 2D 45-slot FK skeletal rig (33 core + 12 optional layers, 2.5D forearm foreshortening, 14 body actions, 22 continuous gestures, voice-duration time-warping), a clickable room homepage, Moonshine Chinese mic recognition, multi-session chat with summary compaction, shared memories, and an editable persona. Use when given this repo, or asked to make a talking companion Space (和角色聊天、繁中角色房間、Live2D FK 骨架).
---

# muse-talk（繁中 Fish Audio ＋ Canvas 2D FK 骨架版）

This skill builds a TypeScript Muse Space where the user chats with a character standing in a clickable room. replies stream in two stages: the agent sends sentence 1 first (`saveReply` with `done: false`) and kicks off parallel Fish Audio TTS (`scripts/fish-reply.py`), then writes and sends the remaining sentences (`done: true`) while sentence 1 plays.

Fork of [nyosegawa/muse-talk](https://github.com/nyosegawa/muse-talk) (Apache-2.0). **This repo ships code and workflow docs only — zero personal character assets, backgrounds, voice files, API keys, or Fish voice IDs.**

## Architecture Summary

- **FK Rig**: Pure native HTML5 Canvas 2D (`client/src/skin/engine.ts` + `rig-data.ts` + `rig.tsx`), NO PixiJS, NO static emotion pose images. 45 canonical slots (33 required core + 12 optional accessories). Supports 2.5D forearm foreshortening (`armDepthL/R`), dynamic forward-arm layering, 10 emotions, 14 actions (`ACTIONS`), 22 continuous gestures (`GESTURE_TRACKS`), voice-synced time-warping (`durationMs`), and 22-column mesh-warped eyelashes.
- **Voice**: **Fish Audio only** (`model: "s3-pro"`), authenticated via Muse's **`custom.fish-audio` secure connector** (`tts:write`). `server/src/fish-voice.json` contains **no `apiKey` field** — only `model`, `referenceIdJa`, and `referenceIdZh`. No local TTS engine or 1.7 GB model download is required; if Fish fails, that sentence falls back cleanly to text.
- **Microphone**: Moonshine Chinese model in the browser (`onnxruntime-web`, ~32 MB first download), Simplified converted to Traditional (`s2t.ts`).
- **Database**: Only 4 tables (`sessions`, `turns`, `memories`, `settings`). **No journal / todo / reminder / schedule implementation** — dispatched tasks cannot own crons, so schedule requests are redirected to the main Muse chat.

| Where | What |
|---|---|
| `/home/hatch/muse-talk/` | clone of this repository (`template/`, `scripts/`, this skill) |
| `/home/hatch/workspace/ts-spaces/<slug>/` | the Space directory |
| `<space>/server/src/character.json` | persona defaults + `install.spaceDir` |
| `<space>/server/src/fish-voice.json` | Fish `model` + `referenceIdJa` / `referenceIdZh` (**no `apiKey` field!**) |
| `<space>/shared/voice/` | runtime Fish MP3 cache (`turn-*.mp3`, `preset-*.mp3`) |
| `<space>/live2d-source/` | optional archive of full-canvas `#FF00FF` master PNGs + `rig-skeleton.json` |

## 0. Every time: update the clone, read from there

Clone or pull this repo to `/home/hatch/muse-talk`, then read this file again from the clone.

## Choose the workflow

| The user asks | Do |
|---|---|
| to make a new character Space | [Make a new space](#make-a-new-space) |
| Live2D FK layers / pivots / clip polygons / gestures | [references/live2d.md](references/live2d.md) |
| to change how the space looks (room, UI, hotspots) | [references/skin.md](references/skin.md) |
| to change or remake expression icons | [references/faces.md](references/faces.md), then rebuild |
| to configure or switch Fish Audio voices | [references/voice.md](references/voice.md) |
| to change name/persona/speaking style | edit `character.json` defaults, call `updateCharacter`, or use Settings → 人設（靈魂） |
| remember / forget something | Space `remember` / `listMemories` / `forget` actions |
| why voice is silent/missing | [When something goes wrong](#when-something-goes-wrong) |

## Make a new space

### 1. Outline the plan once
Tell the user in a few lines and confirm: generate 10 expression face icons, 33 required FK rig layers (plus any optional accessories the character actually has), and 6 room backgrounds; connect their Fish Audio account via Muse's `custom.fish-audio` secure connector (key is never pasted in chat or saved to a file); build the Space; test one streaming reply.

### 2. Ask about the character
Collect: name + ASCII slug; look (reference image strongly preferred); personality, speaking style, first person, what to call the user, greeting; Fish Audio Japanese and/or Chinese voice `reference_id`s (from fish.audio model URLs).

### 3. Generate faces, FK rig layers, and room backgrounds
- **Faces**: [references/faces.md](references/faces.md) → 10 square `512×512` WebP icons at `client/src/character/faces/`.
- **FK Rig**: [references/live2d.md](references/live2d.md) → generate full-canvas A-pose layers on pure `#FF00FF`, QA every batch against the master image (alignment, inpainting, joint caps, isolation, clean magenta key), then run:
  ```sh
  python3 /home/hatch/muse-talk/scripts/build-rig.py --input <live2d-source> --out-space <space>
  ```
  This exports tight-cropped transparent WebP layers to `client/src/skin/assets/rig/` and auto-generates `client/src/skin/rig-data.ts` with exact pivots and crops.
- **Room backgrounds**: [references/skin.md](references/skin.md) → 6 WebP images (`day`/`evening`/`night` × `portrait`/`landscape`) at `client/src/skin/assets/`.

### 4. Set up Fish Audio voice
[references/voice.md](references/voice.md):
- Connect the user's Fish Audio API key through Muse's `custom.fish-audio` connector (`tts:write` permission only).
- Write `<space>/server/src/fish-voice.json` with `model: "s3-pro"`, `referenceIdJa`, and `referenceIdZh` (NO `apiKey` field).
- Optional: customize catchphrase reading rules in `scripts/fish-reply.py` (`spoken_text()`).

### 5. Assemble & build the Space
[references/space.md](references/space.md):
- Create the TypeScript Space and copy `template/` + `scripts/fish-reply.py` + `scripts/preset-voice.py` into `<space>`.
- Write `server/src/character.json` with exact `install.spaceDir`.
- Run `python3 /home/hatch/muse-talk/scripts/check-assets.py <space>` (must report all required files present; optional accessory groups are safely skipped).
- Build using your Space tools (`client/build.mjs` runs the same required-asset check and bundles Moonshine Chinese ASR worker).
- Keep the Space private unless the user chooses otherwise.

### 6. Test one streaming reply
Call the Space's `talk` action with a short greeting and verify:
- `getTurn` receives sentence 1 first, then full reply with `repliedAt` set.
- `<space>/shared/voice/turn-<id>-1.mp3` exists and plays smoothly.
- Test emotion/action transitions, hotspot taps, drag/drop reaction, session switching, memory panel, and Settings → 人設（靈魂）.
- Remind the user that preset lines synthesize automatically on first load/use and cache in `shared/voice/preset-{ja,zh}-<key>.mp3`.

### 7. Hand over
Briefly summarize: PC uses typing + Enter; phone apps show the Chinese mic button; Fish Audio key lives strictly in the `custom.fish-audio` connector; schedules/reminders belong in the main Muse chat; they can ask anytime to tweak poses, persona, backgrounds, or Fish voice IDs.

## Update a space

Pull `/home/hatch/muse-talk`. Copy updated core files from `template/` (`client/src/core/`, `client/src/App.tsx`, `server/src/actions.ts`, `privileged.ts`, `schema.ts`, `talk.ts`, `client/build.mjs`) and `scripts/`. Never overwrite `character.json`, `fish-voice.json`, approved faces/backgrounds, or generated `rig/` assets unless regenerating the rig. For `client/src/skin/`, check whether the user customized clip polygons (`CUFF_CLIP_POLY`, `HAIR_SIDE_CLIP_POLY`), `PAW_BACK_ENABLED`, or room hotspots before overwriting.

## When something goes wrong

| Symptom | Check | Fix |
|---|---|---|
| No reply | task spawned for turn? | verify `spawnTask` succeeded and agent called `saveReply` |
| Reply shows text only (no voice) | `custom.fish-audio` connector & `fish-voice.json` | verify connector is active (`tts:write`), `referenceIdJa`/`referenceIdZh` are filled, and quota remains; test `scripts/fish-reply.py` stderr JSON |
| Schedule request rejected in room | by design | dispatched tasks cannot own crons; direct user to main Muse chat |
| Cuff clipping on L-bend elbows | `CUFF_CLIP_POLY` / `SLEEVE_ONLY_CLIP_POLY` in `engine.ts` | add character-specific sleeve clip polygons (see `live2d.md`) |
| Side hair peeking at root during sway | `HAIR_SIDE_CLIP_POLY` / `BRAID_ROOT_CAP_POLY` in `engine.ts` | clip `hair_side_*` below the root seam and add root cap polygons |
| Hands turn wrong color when flipped | `PAW_BACK_ENABLED` in `engine.ts` | keep `false` for non-paw hands (default), or adjust RGB palette for plush paw gloves |
| Page reloads after reply | `actions.ts` | agent-called actions must never call `ctx.invalidateQueries()` |
