#!/usr/bin/env python3
"""Check that every required generated asset the template imports exists.

This repository ships text only: no faces, rig layers, or room backgrounds.
The skill generates those for the user's character and places them at the
paths in client/assets-required.json (relative to the space root). Run this
before building; it lists what is missing and how each group is made.
Optional groups (marked "optional": true) are summarized but do not fail
the check. client/build.mjs runs the same check and refuses to build while
any required asset is missing.

Usage: python3 scripts/check-assets.py <space-dir>
Exit 0 when all required assets exist, 1 listing missing required files.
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
    req_total = 0
    opt_summaries = []
    for group in manifest["groups"]:
        files = group["files"]
        if group.get("optional"):
            present = sum(1 for rel in files if (space / rel).exists() and (space / rel).stat().st_size > 0)
            opt_summaries.append(f"{group['name']}: {present}/{len(files)}")
            continue
        req_total += len(files)
        for rel in files:
            path = space / rel
            if not path.exists() or path.stat().st_size == 0:
                missing.append((group, rel))
    if not missing:
        suffix = f" ({'; '.join(opt_summaries)})" if opt_summaries else ""
        print(f"assets complete: {req_total}/{req_total} required generated files present{suffix}")
        return 0
    print(f"missing {len(missing)} of {req_total} required generated assets — generate them first (none ship with the repo):")
    current = None
    for group, rel in missing:
        if group is not current:
            print(f"\n[{group['name']}] {group['how']}")
            current = group
        print(f"  {rel}")
    if opt_summaries:
        print(f"\noptional groups: {'; '.join(opt_summaries)}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
