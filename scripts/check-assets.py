#!/usr/bin/env python3
"""Check that every generated asset the template imports exists.

This repository ships text only: no faces, rig layers, backgrounds or
preset audio. The skill generates those for the user's character and
places them at the paths in client/assets-required.json (relative to the
space root). Run this before building; it lists what is missing and how
each group is made. client/build.mjs runs the same check and refuses to
build while anything is missing.

Usage: python3 scripts/check-assets.py <space-dir>
Exit 0 when complete, 1 listing the missing files otherwise.
"""
import json
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    space = Path(sys.argv[1])
    manifest_path = space / "client" / "assets-required.json"
    if not manifest_path.exists():
        print(f"missing manifest: {manifest_path} (copy template/client/assets-required.json into the space)")
        return 1
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    missing = []
    for group in manifest["groups"]:
        for rel in group["files"]:
            path = space / rel
            if not path.exists() or path.stat().st_size == 0:
                missing.append((group, rel))
    total = sum(len(g["files"]) for g in manifest["groups"])
    if not missing:
        print(f"assets complete: {total}/{total} generated files present")
        return 0
    print(f"missing {len(missing)} of {total} generated assets — generate them first (none ship with the repo):")
    current = None
    for group, rel in missing:
        if group is not current:
            print(f"\n[{group['name']}] {group['how']}")
            current = group
        print(f"  {rel}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
