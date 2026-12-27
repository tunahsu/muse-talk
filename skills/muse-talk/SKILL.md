---
name: muse-talk
description: Make, update and change a Muse space for talking with a character by voice — Traditional Chinese subtitles with Japanese (local irodori-cpu) or Fish Audio cloud Chinese/Japanese speech, a Live2D-style layered 2.5D rig (blink, breathing, hair/ear/tail pendulum, emotion faces + arm poses, drag/tap/idle reactions), a clickable room homepage, multi-session chat with summary compaction, shared memories, and an editable persona (the character can edit its own). Use when given this repo, or asked to make a space to talk with a character, a talking companion, an AI friend with a voice and face (和角色聊天、繁中角色房間、Live2D 角色、話し相手のスペース), or to change such a space's character, layers, faces, voice or look. Not for reading text aloud once, or spaces with no character.
---

# muse-talk（繁中增強 fork）

This skill makes a space where the user talks with a character in a room. The user types (or, in the phone apps,
speaks Chinese); your Muse agent answers as the character in a dispatched task; each sentence carries an emotion,
a Traditional Chinese subtitle (`text`) and a Japanese spoken line (`spoken`); the page shows the subtitle, changes
face + arm pose, and plays the voice sentence by sentence, motion bound to audio start.

Fork of [nyosegawa/muse-talk](https://github.com/nyosegawa/muse-talk) (Apache-2.0). The original languages
(`en`, `zh-Hans`, `ko`, `es`, plain `ja`) still work via the original flow in the references; the enhanced
Traditional Chinese flow below is the default of this fork.

## How it works

- The page's `talk` action starts a task with `ctx.agent.spawnTask`. **Another agent** takes it, so the prompt
  (`server/src/talk.ts`) carries the persona, the session's summary + recent turns, shared memories, and the
  current voice settings. That agent may also look things up, do tasks, `remember`/`forget`, and edit its own
  persona via `updateCharacter` — but it must **never create schedules/reminders**: dispatched tasks have no
  durable chat owner and cron creation is rejected (`resolve cron chat owner`). Tell the user to ask in the main
  Muse chat for schedules. There is no journal/todo/reminder implementation; DB tables are only
  `sessions`, `turns`, `memories`, `settings`.
- Reply segments: `{ emotion, text, spoken }`, emotion one of neutral/happy/laugh/shy/surprised/sad/angry/
  thinking/troubled/sleepy; speaking sentences never use `neutral` (closed-mouth idle face; speaking faces open).
- Voice: local irodori-cpu via `scripts/speak-reply.py --segment` (reads `spoken`), or Fish Audio cloud via
  `scripts/fish-reply.py` (Chinese reads `text` with kana words pronounced Japanese; Japanese reads `spoken`).
  `www` is display-only, never read; only a literal 草 is read くさ. Cloud failure falls back to local with a
  notice. Settings (engine local/cloud, cloud language zh/ja) live in DB `settings`, toggled in the UI.
- Microphone: Moonshine Chinese recognition in the browser (~32 MB first download), Simplified output converted
  to Traditional before display/submit, independent of speech language.
- Character rendering: layered rig in `client/src/skin/rig.tsx` — see [references/live2d.md](references/live2d.md).
  Room homepage, hotspots, panels, cute UI: [references/skin.md](references/skin.md).

| Where | What |
|---|---|
| `/home/hatch/muse-talk-zhtw/` | a clone of this repository: `template/`, `scripts/`, this skill |
| `/home/hatch/workspace/ts-spaces/<slug>/` | the space folder |
| `/home/hatch/irodori/voices/<id>.voice.gguf` | local Japanese voice file |
| `<space>/server/src/character.json` | persona defaults + voice paths |
| `<space>/server/src/fish-voice.json` | Fish API key + model reference_ids (**server only, never commit a real key**) |
| `<space>/shared/voice/` | generated reply/preset audio (runtime, not source) |

## 0. Every time: update the clone, read it from there

A GitHub page you read on the web may be an old cache. Clone or pull this repo to `/home/hatch/muse-talk-zhtw`,
then read this file again from the clone.

## Choose the workflow

| The user asks | Do |
|---|---|
| to make a space to talk with a character | [Make a new space](#make-a-new-space) |
| Live2D layers / poses / drag / motion fixes | [references/live2d.md](references/live2d.md) |
| to change how the space looks (room, background, UI) | [references/skin.md](references/skin.md) |
| to change faces / remake an expression | [references/faces.md](references/faces.md), then rebuild |
| to change the voice, or set up Fish Audio | [references/voice.md](references/voice.md) |
| to change name/personality/speaking style | edit `character.json` defaults, or tell the character in-room (`updateCharacter`); UI: settings, bottom collapsed 人設（靈魂） |
| remember / forget something | space `remember` / `listMemories` + `forget` actions |
| why voice is late/missing | [When something goes wrong](#when-something-goes-wrong) |

## Make a new space

### 1. Say what you will do, once

Tell the user in a few lines and ask once to go ahead: install irodori-cpu + model (~1.7 GB) if absent; generate
ten expression faces and ~38 rig layers (each batch shown for approval before assembly); design a voice from a
description or the user's own recording (candidates to pick from); optionally set up Fish Audio cloud voice
(user's own key, entered via secure input, never pasted in chat or committed); build the space; test one reply.
External code/downloads run **stage by stage with a safety check and report at each stage**.

### 2. Ask about the character

Only what you cannot decide: name + ASCII id; look (attached image best, or words); personality, speaking style,
first person, what to call the user; greeting; voice description or recording; subtitle/speech languages
(default 繁中字幕＋日文朗讀）. This repo ships **text only — no character assets at all** (no faces, rig layers,
backgrounds, preset audio or voice files); every asset is generated for this character in steps 3–4 and placed
at the paths in `template/client/assets-required.json` before building.

### 3. Make faces and rig layers

[references/faces.md](references/faces.md) for the ten 512px expression faces;
[references/live2d.md](references/live2d.md) for the full layered rig + emotion arm poses + room background.
Hard rules: never paste expression faces onto a separate body; never programmatic mesh deformation; never flat
parts-sheet hard alignment; every layer pixel-registered to the master canvas; verify each generated batch by
compositing back onto the master and showing the user — do not blindly accept generated images, and say early
if alignment cannot be made good instead of shipping glitches.

### 4. Make the voice

[references/voice.md](references/voice.md). Local: irodori-cpu candidates, user picks. Cloud (optional): Fish
Audio `s3-pro`, user supplies key + zh/ja reference_ids into `fish-voice.json`. Never imitate a real person's
voice without consent.

### 5. Build the space

[references/space.md](references/space.md): create a TypeScript space with your space tools, copy `template/` in,
place the approved generated layers/faces/backgrounds at the paths in `client/assets-required.json`, write
`character.json` (+ `fish-voice.json` if cloud), generate the preset-line local audio listed in the manifest
(`scripts/preset-voice.py`, from `preset-lines.json` with the chosen local voice), then run
`python3 scripts/check-assets.py <space>` — it must report complete; `client/build.mjs` runs the same check
and refuses to build while any generated asset is missing. Then build. Keep the space private unless the user decides otherwise; a public share copy cannot call the owner's
agent or local voice, so visitors only see the room.

### 6. Start the voice and check one reply

```sh
python3 /home/hatch/muse-talk-zhtw/scripts/speak-reply.py --config <space>/server/src/character.json --setup
```

Then call the space's `talk` action with a greeting and check within a minute: `getTurn` has segments with
Traditional Chinese `text` + Japanese `spoken`, and `<space>/shared/voice/turn-<id>-1.wav` (or `.mp3` cloud)
exists. Also check: session create/switch, memory panel, persona panel (settings bottom, collapsed), hotspot
clicks, drag reaction, keyboard on phone does not rescale the scene.

### 7. Hand it over

Briefly: PC type + Enter (no microphone in PC frame); phone apps have the mic button (first tap downloads the
Chinese model); VM restarts stop the local voice server, opening the space warms it up (~20 s, spare chibi voice
meanwhile); schedules go through the main Muse chat, not the room; they can ask to change look, layers, voice,
persona, or to remember things.

## Update a space

Pull the clone. Copy from `template/` only core files (`client/src/core/`, `App.tsx`, `Widget.tsx`,
`server/src/actions.ts`, `privileged.ts`, `schema.ts`, `talk.ts`, `client/build.mjs`, new migrations).
Never overwrite `character.json`, `fish-voice.json`, `client/src/character/`, or approved rig/background assets.
For `client/src/skin/`, ask first if the user customized the look. Rebuild; rerun `speak-reply.py --setup` if
scripts changed; clear cloud preset cache when the Fish model changes.

## When something goes wrong

| Symptom | Look at | Usually |
|---|---|---|
| No reply | whether a task ran for the turn | spawnTask failed or agent didn't `saveReply`; retry once |
| Always spare/no voice | `<space>/shared/voice/status.json`, serve log | local server down: `speak-reply.py --setup`; or voice file moved |
| Cloud voice silent | `fish-voice.json`, quota | empty key/reference_id or Fish quota; falls back to local |
| Schedule creation error in room | prompt | by design: dispatched tasks can't own crons; use main chat |
| White patches in hair | rig layers on dark background | enclosed white holes from flood-fill keying; see live2d.md |
| Cross-eyed while speaking | emotion crossfade duration | double image; shorten crossfade to ~1 frame |
| Scene rescales with keyboard | Stage layout lock | scene size must lock; only composer/bubble move |
| Page reloads after reply | `actions.ts` | agent-called actions must not `ctx.invalidateQueries()` |
