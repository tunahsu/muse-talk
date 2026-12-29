#!/usr/bin/env python3
"""Fish Audio voice for one reply: each sentence is synthesized to
<space>/shared/voice/turn-<id>-<n>.mp3, and the page polls readVoice and
plays them sentence by sentence. Sentences are synthesized in parallel
and each file is written as soon as its sentence lands, so the page
starts on the first sentence while the rest are still being made, with
no queueing gap between sentences. If Fish fails on a sentence, that
sentence simply has no voice file and the page shows it as text; the
script exits non-zero and prints the error as JSON on stderr.

The Fish API key is never stored in a file or printed: it is connected
as the custom.fish-audio connector, and the request carries only the
connector surrogate, which the runtime swaps for the real key on the
way to api.fish.audio.
"""
import argparse
import concurrent.futures
import json
import re
import sys
import time
import urllib.request
from pathlib import Path


# Japanese words dropped into Chinese sentences arrive as kana in the
# subtitle (the reply prompt asks for that in Chinese voice mode), so the
# S3 Pro model reads them as Japanese inside one mixed request.
_KANA = r"぀-ヿ"
_CJK = r"㐀-鿿"

# www (w / ww / www / wwww / ｗｗｗ) standing as its own laugh, not inside
# an English word.
_WWW = re.compile(r"(?<![A-Za-z])[wｗ]+(?![A-Za-z]|\.[A-Za-z])", re.IGNORECASE)

# 「草」 written as its own word — the laugh said out loud. 草 inside a
# word (草莓, 青草) is not touched.
_KUSA = re.compile(rf"(?<![{_CJK}])草+(?![{_CJK}])")


def spoken_text(text: str) -> str:
    """The line as the voice should read it. A laugh written www in the
    subtitle is not read at all, so it is dropped along with any
    punctuation it leaves dangling. Only a standalone 草 is read as
    「くさ」. Applied to the Japanese spoken line and to the Chinese
    subtitle alike; the subtitle on screen keeps its www.

    Creators can optionally add character-specific catchphrase reading
    rules here (for example mapping a stylized term in the subtitle to
    its kana pronunciation).
    """
    text = _WWW.sub("", text)
    text = _KUSA.sub("くさ", text)
    text = re.sub(r"\s+", " ", text).strip(" 、,，")
    return text


def mixed_zh_text(text: str) -> str:
    """The subtitle as the Chinese voice should read it: Japanese
    words in kana, and a pause where the language switches so the model
    breaks the phrase there instead of running the two together."""
    text = spoken_text(text)
    # Insert a short pause at each zh<->ja boundary that does not already
    # have punctuation; a subtitle space at the boundary becomes the pause.
    text = re.sub(rf"(?<=[{_CJK}])\s*(?=[{_KANA}])", "、", text)
    text = re.sub(rf"(?<=[{_KANA}〜])\s*(?=[{_CJK}])", "、", text)
    return text


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def fish_speak(cfg: dict, text: str, lang: str) -> bytes:
    # No real key here: the custom.fish-audio connector surrogate stands
    # in for it and is swapped by the runtime, only for api.fish.audio.
    sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
    from dynamic_credentials import add_surrogate_to_request

    request = urllib.request.Request(
        "https://api.fish.audio/v1/tts",
        data=json.dumps(
            {"text": text, "reference_id": cfg[f"referenceId{lang.capitalize()}"], "format": "mp3"}
        ).encode(),
        headers={
            "Content-Type": "application/json",
            "model": cfg["model"],
            # Without a User-Agent the request hangs until timeout;
            # with one it returns in seconds.
            "User-Agent": "curl/8.0",
        },
        method="POST",
    )
    add_surrogate_to_request(request, "custom.fish-audio", allowed_hosts=["api.fish.audio"])
    # Redirects stay disabled for the authenticated request: the
    # surrogate must never be carried to another host.
    opener = urllib.request.build_opener(_NoRedirect)
    with opener.open(request, timeout=12) as response:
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
    parser.add_argument("--start", type=int, default=1,
                        help="file number of the first --segment (streaming: the first sentence was already made as 1, the rest start at 2)")
    args = parser.parse_args()

    config_path = Path(args.config)
    space = config_path.parents[2]
    fish = json.loads((space / "server" / "src" / "fish-voice.json").read_text(encoding="utf-8"))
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

    def make(i: int, text: str) -> dict:
        # Fish latency is uneven (usually ~5s, sometimes it hangs):
        # one retry before giving up on this sentence's voice.
        try:
            audio = fish_speak(fish, text, args.lang)
        except Exception:
            audio = fish_speak(fish, text, args.lang)
        name = f"turn-{args.turn}-{i}.mp3"
        write_atomic(out / name, audio)
        return {"name": name, "readySec": round(time.monotonic() - began, 2)}

    try:
        # All sentences at once (a reply is at most 8; 4 in flight is
        # plenty): sequential synthesis left a silent gap after the
        # first sentence while the second was still being made. Each
        # file lands under its own index as it completes, so the page
        # plays sentence one first regardless of completion order.
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(segments))) as pool:
            futures = [pool.submit(make, i, text) for i, text in enumerate(segments, start=args.start)]
            files = [future.result() for future in futures]
        print(json.dumps({"engine": "fish", "totalSec": round(time.monotonic() - began, 2),
                          "files": files}, ensure_ascii=False))
    except Exception as error:  # noqa: BLE001 - fail plainly; the page shows text
        print(json.dumps({"engine": "fish-failed", "error": f"{type(error).__name__}: {error}"},
                         ensure_ascii=False), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
