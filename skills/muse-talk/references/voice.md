# Making the voice

| The character speaks | Engine | Voice file | Fetches |
|---|---|---|---|
| Japanese | irodori-cpu | `/home/hatch/irodori/voices/<id>.voice.gguf` | 1.7 GB |
| another language | koneko-cpu | `/home/hatch/muse-talk-data/<id>/voice.json` | 1.6 GB; making the voice, 0.6 GB more; a voice in words, irodori-cpu's 1.7 GB too |

No voice file ships with this repo: every character's voice is made in sections 2–3 below and kept outside
the repo (paths in the table). Do not assume any ready-made sample voice exists.

**A recording** must be the user's own voice, or the voice of someone who agreed: the models' licenses forbid imitating
a person without consent. Decline otherwise.

## 1. Set up the engine

For Japanese, and to design a voice in words, irodori-cpu. It has its own skill; clone it and follow its "1. Set up,
every time":

```sh
if [ -d /home/hatch/irodori-cpu/.git ]; then git -C /home/hatch/irodori-cpu pull -q --ff-only
else git clone -q --depth 1 https://github.com/nyosegawa/irodori-cpu /home/hatch/irodori-cpu; fi
```

Then read `/home/hatch/irodori-cpu/skills/irodori-cpu/SKILL.md` and set up as it says. For a Japanese character, also
fetch what muse-talk uses:

```sh
~/.local/bin/irodori-cpu pull irodori-tts-v5-mf fast-24k
```

For the other languages, koneko-cpu, into `/home/hatch/muse-talk-data/koneko-cpu/`:

```sh
python3 /home/hatch/muse-talk/scripts/fetch-koneko.py           # engine only; the voice itself is made in section 3
python3 /home/hatch/muse-talk/scripts/fetch-koneko.py --clone   # to make a voice as well
```

## 2. A Japanese character's voice

Follow irodori-cpu's skill, "2. The voice" and "3. Making a voice to keep":

- **A recording**: make the voice file from it.
- **Words**: make candidates with `candidates.py --caption "<words>"`, give the user the files, and let them choose.
  You cannot hear them.
- Keep the chosen voice as `/home/hatch/irodori/voices/<id>.voice.gguf`, with its line in `voices/notes.md`.

## 3. The voice of a character of another language

koneko-cpu takes a voice from a recording and its exact words. The recording may be in another language than the
character's: a voice made from Japanese speaks the other languages.

1. **Get a recording** of one person, 10 to 20 seconds, as WAV.
   - *From the user*: ask for the words spoken in it. Best is a recording in the character's language.
   - *From words*: koneko-cpu cannot design a voice, so design it with irodori-cpu as in section 2, up to the voice file
     the user chose. Then record a line with it:

     ```sh
     ~/.local/bin/irodori-cpu say irodori-tts-v5-mf --voice /home/hatch/irodori/voices/<id>.voice.gguf --threads 2 \
       --text "はじめまして。今日からあなたのお手伝いをすることになりました。予定の確認やメールの下書き、ちょっとした調べ物などで気軽に頼んでくださいね。" \
       -o /home/hatch/muse-talk-data/<id>/recording.wav
     ```
2. **Make the voice**, in `/home/hatch/muse-talk-data/koneko-cpu/`:

   ```sh
   python3 tools/clone.py /home/hatch/muse-talk-data/<id>/recording.wav --weights data/voice.bin --prompt-seconds 10 \
     --transcript "<the words in the recording>" --output /home/hatch/muse-talk-data/<id>/voice.json
   ```

   For a Chinese character and a recording that is not in Chinese, add
   `--read-like ChineseNewsCctv --voices data/cpp/default/voices.json`. Without it the Chinese cannot be understood.
3. **Let the user hear it**, saying two sentences in the character's language:

   ```sh
   python3 tools/generate.py --assets data --voice-file /home/hatch/muse-talk-data/<id>/voice.json --threads 2 --steps 2 \
     --text "<a glad sentence>" --wav /home/hatch/muse-talk-data/<id>/try-1.wav \
     --text "<a calm sentence>" --wav /home/hatch/muse-talk-data/<id>/try-2.wav --output /home/hatch/muse-talk-data/<id>/try.json
   ```

Stop any `irodori-cpu serve` first if memory is short.

## 4. Use it

Write the path into the space's `server/src/character.json`, as `voice.irodori.voiceFile` for Japanese or
`voice.koneko.voiceFile` for another language, then (re)start the server:

```sh
python3 /home/hatch/muse-talk/scripts/speak-reply.py --config <space>/server/src/character.json --setup
```

`speak-reply.py` restarts the server by itself when the voice file changes, but `--setup` does it now, so that the next
reply does not wait for it.

For Japanese only: `voice.styleByEmotion` sets how each emotion is spoken (irodori-cpu's `instructions`). Change the
words if the user finds an emotion overdone or too flat. The spare voice (chibi-tts) has two voices, `mio` and `yamato`,
and sounds like another person; choose `voice.chibi.voice` by asking the user which is closer; `mio` is the default.
koneko-cpu speaks every emotion alike.

## 5. Fish Audio cloud voice (this fork, optional)

Local irodori-cpu stays the default. For cloud Chinese/Japanese voices:

1. The user registers at fish.audio, tops up, creates an API key, and picks Chinese and/or Japanese voice
   models; each model page URL ends with its `reference_id`.
2. Put them in the space's `server/src/fish-voice.json` (see `fish-voice.example.json`):
   `{ "apiKey": "...", "model": "s3-pro", "referenceIdJa": "...", "referenceIdZh": "..." }`.
   The key lives only in that server config — never in client code, never committed to a public repo,
   never pasted into chat; collect it through Muse's secure input.
3. `scripts/fish-reply.py` POSTs `https://api.fish.audio/v1/tts` (model `s3-pro`, mp3, Bearer key),
   12 s timeout with one retry; the page waits ~22 s for cloud, then falls back to local with a notice.
4. Language rules: cloud Japanese reads `spoken`; cloud Chinese reads the Traditional Chinese `text`
   directly, with kana words in `text` pronounced Japanese (mixed zh/ja), `www` stripped (display only),
   and the example teasing word 雜魚～ mapped to ざこ〜. Edit the mapping in `fish-reply.py`/`actions.ts`
   if the character has different catchphrases.
5. UI toggle: 本地／雲端 and 中文／日文 (cloud only; local is fixed Japanese), saved in DB settings,
   applies from the next turn. Changing a Fish model: clear that language's preset-voice cache in
   `<space>/shared/voice/preset-<lang>-*.mp3` so preset lines re-synthesize in the new voice.
6. Preset lines (tap/drag/idle): no preset audio ships with the repo. Synthesize the local mp3s listed in
   `client/assets-required.json` from `preset-lines.json` with the chosen local voice
   (`scripts/preset-voice.py`) into `client/src/core/assets/preset/` before building — the build check
   fails while any are missing. Regenerate after changing lines/voice; cloud presets synthesize on first
   trigger and cache.

## 6. Chinese microphone (this fork)

Recognition is Moonshine Chinese (`zh-Hans` model, ~32 MB first download) regardless of speech language;
Simplified results are converted to Traditional (`client/src/core/s2t.ts`) before display/submit.
Keep `language: "ja"` in character.json for the local engine; do not switch ears back to Japanese chibi-asr.
