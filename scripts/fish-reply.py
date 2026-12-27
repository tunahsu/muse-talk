#!/usr/bin/env python3
"""Cloud voice for one reply: Fish Audio synthesizes each sentence to
<space>/shared/voice/turn-<id>-<n>.mp3, the same place speak-reply.py
leaves the local .wav files, so the page polls and plays them the same
way. If Fish fails on any sentence, the local voice (speak-reply.py)
makes the whole reply instead; sentences already written as .mp3 stay,
and the page prefers them, so only the rest change voice.

The API key lives in <space>/server/src/fish-voice.json and is never
printed. Arguments mirror speak-reply.py so the agent's step 2 is the
same command with a different script.
"""
import argparse
import json
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path


# Japanese words she drops into Chinese sentences arrive as kana in the
# subtitle (the reply prompt asks for that in cloud Chinese mode), so the
# S3 Pro model reads them as Japanese inside one mixed request (the user
# verified it supports same-request zh/ja mixing).
_KANA = r"぀-ヿ"
_CJK = r"㐀-鿿"

# www (the user's fixed three lowercase; w / ww / wwww / ｗｗｗ too)
# standing as its own laugh, not inside an English word.
_WWW = re.compile(r"(?<![A-Za-z])[wｗ]+(?![A-Za-z]|\.[A-Za-z])", re.IGNORECASE)

# 「草」 written as its own word — the laugh said out loud. 草 inside a
# word （草莓， 青草） is not touched.
_KUSA = re.compile(rf"(?<![{_CJK}])草+(?![{_CJK}])")

# The example teasing word 「雜魚～」 is read in Japanese, ざこ〜, in both
# cloud languages: the subtitle keeps 雜魚， the voice says zako. Any
# wave the subtitle already carries is swallowed so it is not doubled.
_ZAKO = re.compile(r"(?:雜魚|雑魚)[〜～~]?")


def spoken_text(text: str) -> str:
    """The line as the voice should read it. A laugh written www in the
    subtitle is not read at all — reading it as くさ sounded wrong to the
    user — so it is dropped, along with any punctuation it leaves
    dangling. Only a 草 actually written as its own word is read as
    「くさ」, and her example teasing word 雜魚～ is read ざこ〜. Applied
    to the Japanese spoken line and to the Chinese subtitle alike; the
    subtitle on screen keeps its www and its teasing word."""
    text = _WWW.sub("", text)
    text = _KUSA.sub("くさ", text)
    text = _ZAKO.sub("ざこ〜", text)
    text = re.sub(r"\s+", " ", text).strip(" 、,，")
    return text


def mixed_zh_text(text: str) -> str:
    """The subtitle as the Chinese cloud voice should read it: Japanese
    words in kana, and a pause where the language switches so the model
    breaks the phrase there instead of running the two together."""
    text = spoken_text(text)
    # 哦來了、ざこ〜、今天… — punctuation at each zh<->ja boundary that
    # does not already have some; a subtitle space at the boundary
    # (「雜魚～ 今天」) becomes the pause instead of staying a space.
    text = re.sub(rf"(?<=[{_CJK}])\s*(?=[{_KANA}])", "、", text)
    text = re.sub(rf"(?<=[{_KANA}〜])\s*(?=[{_CJK}])", "、", text)
    return text


def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def fish_speak(cfg: dict, text: str, lang: str) -> bytes:
    request = urllib.request.Request(
        "https://api.fish.audio/v1/tts",
        data=json.dumps(
            {"text": text, "reference_id": cfg[f"referenceId{lang.capitalize()}"], "format": "mp3"}
        ).encode(),
        headers={
            "Authorization": f"Bearer {cfg['apiKey']}",
            "Content-Type": "application/json",
            "model": cfg["model"],
            # Without a User-Agent the request hangs until timeout
            # (measured 2026-12-27); with one it returns in seconds.
            "User-Agent": "curl/8.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        audio = response.read()
    # An MP3 starts with an ID3 tag or a frame sync; anything else (an
    # error page with a 200, an empty body) counts as failure.
    if len(audio) < 1024 or not (audio.startswith(b"ID3") or audio[0] == 0xFF):
        raise ValueError(f"not mp3 ({len(audio)} bytes)")
    return audio


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, help="the space's server/src/character.json")
    parser.add_argument("--turn", type=int, required=True)
    parser.add_argument("--lang", choices=["ja", "zh"], default="ja",
                        help="ja reads spoken with the Japanese voice; zh reads the subtitle text itself with the Chinese voice")
    parser.add_argument("--segment", action="append", default=[],
                        help='one sentence as JSON {"emotion","text","spoken"}')
    args = parser.parse_args()

    config_path = Path(args.config)
    space = config_path.parents[2]
    character = json.loads(config_path.read_text())
    fish = json.loads((space / "server" / "src" / "fish-voice.json").read_text())
    out = space / "shared" / "voice"
    out.mkdir(parents=True, exist_ok=True)

    segments = []
    for raw in args.segment:
        item = json.loads(raw)
        # zh: the Traditional Chinese subtitle itself is read aloud, with
        # Japanese words rewritten as kana for mixed zh/ja reading.
        # ja: the Japanese spoken line, falling back to the subtitle.
        field = "text" if args.lang == "zh" else "spoken"
        text = str(item.get(field) or item.get("text") or "").strip()
        # zh goes through the mixed reading; the Japanese spoken line
        # just gets www dropped (spoken_text in both).
        text = mixed_zh_text(text) if args.lang == "zh" else spoken_text(text)
        # A sentence that was only www still gets its file, as a pause,
        # so the turn-<id>-<n> numbering stays aligned with the page.
        segments.append(text or "…")
    if not segments:
        sys.exit("--segment がありません")

    began = time.monotonic()
    files = []
    try:
        for i, text in enumerate(segments, start=1):
            asked = time.monotonic()
            # Fish latency is uneven (usually ~5s, sometimes it hangs):
            # one retry before giving up to the local voice.
            try:
                audio = fish_speak(fish, text, args.lang)
            except Exception:
                audio = fish_speak(fish, text, args.lang)
            name = f"turn-{args.turn}-{i}.mp3"
            write_atomic(out / name, audio)
            files.append({"name": name, "readySec": round(time.monotonic() - asked, 2)})
        print(json.dumps({"engine": "fish", "totalSec": round(time.monotonic() - began, 2),
                          "files": files}, ensure_ascii=False))
    except Exception as error:  # noqa: BLE001 - any failure falls back to local
        print(json.dumps({"engine": "fish-failed", "error": f"{type(error).__name__}: {error}"},
                         ensure_ascii=False), file=sys.stderr)
        local = [
            sys.executable,
            # The space's own wrapper, so the fallback local voice also
            # drops www before delegating to the repo script.
            str(space / "scripts" / "speak-reply.py"),
            "--config", str(config_path),
            "--turn", str(args.turn),
        ]
        for raw in args.segment:
            local += ["--segment", raw]
        result = subprocess.run(local)
        sys.exit(result.returncode)


if __name__ == "__main__":
    main()
