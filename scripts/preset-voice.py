#!/usr/bin/env python3
"""One preset line's cloud voice, cached for good.

Preset lines are the short things she says when poked, dragged, dropped
or left alone. In local mode they are bundled recordings, so this script
is only for the cloud voice: Fish Audio synthesizes the line once to
<space>/shared/voice/preset-<lang>-<key>.mp3 and every later poke plays
the cached file, so the Fish quota is spent at most once per line per
language. The reading fixes (www dropped, standalone 草 read くさ, zh/ja
mixed reading) are fish-reply.py's own, imported rather than copied.
The API key is read by fish-reply.py's loader path the same way and is
never printed.
"""
import argparse
import importlib.util
import json
import sys
from pathlib import Path


def load_fish_reply(space: Path):
    path = space / "scripts" / "fish-reply.py"
    spec = importlib.util.spec_from_file_location("fish_reply", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, help="the space's server/src/character.json")
    parser.add_argument("--lang", choices=["ja", "zh"], required=True)
    parser.add_argument("--key", required=True, help="preset line key, e.g. head-1")
    parser.add_argument("--segment", required=True, help='one line as JSON {"emotion","text","spoken"}')
    args = parser.parse_args()

    config_path = Path(args.config)
    space = config_path.parents[2]
    out = space / "shared" / "voice"
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"preset-{args.lang}-{args.key}.mp3"
    if target.exists() and target.stat().st_size > 1024:
        print(json.dumps({"engine": "fish", "cached": True, "name": target.name}))
        return

    item = json.loads(args.segment)
    fish_reply = load_fish_reply(space)
    fish = json.loads((space / "server" / "src" / "fish-voice.json").read_text())
    if args.lang == "zh":
        text = fish_reply.mixed_zh_text(str(item.get("text") or ""))
    else:
        text = fish_reply.spoken_text(str(item.get("spoken") or item.get("text") or ""))
    text = text or "…"
    try:
        audio = fish_reply.fish_speak(fish, text, args.lang)
    except Exception:
        # Fish latency is uneven; one retry, like fish-reply.py.
        audio = fish_reply.fish_speak(fish, text, args.lang)
    fish_reply.write_atomic(target, audio)
    print(json.dumps({"engine": "fish", "cached": False, "name": target.name, "bytes": len(audio)}))


if __name__ == "__main__":
    main()
