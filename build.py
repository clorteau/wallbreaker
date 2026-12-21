#!/usr/bin/env python3
"""Build Wallbreaker for Chrome and Firefox.

Writes dist/chrome/ and dist/firefox/ (unpacked, ready to load) and a zip of
each. The two builds differ only in their manifest's background section and
Firefox's add-on id.
"""
import json
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
SKIP = {"manifest.base.json", "icon.svg"}

GECKO_ID = "wallbreaker@example.org"


def manifest_for(target: str) -> dict:
    m = json.loads((SRC / "manifest.base.json").read_text())
    if target == "chrome":
        m["background"] = {"service_worker": "background.js"}
    else:
        m["background"] = {"scripts": ["background.js"]}
        m["browser_specific_settings"] = {
            "gecko": {
                "id": GECKO_ID,
                "strict_min_version": "128.0",
                "data_collection_permissions": {"required": ["none"]},
            }
        }
    return m


def build(target: str) -> Path:
    out = DIST / target
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(SRC, out, ignore=lambda d, names: [n for n in names if n in SKIP])
    (out / "manifest.json").write_text(json.dumps(manifest_for(target), indent=2) + "\n")

    version = manifest_for(target)["version"]
    archive = DIST / f"wallbreaker-{target}-{version}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(out).as_posix())
    return archive


if __name__ == "__main__":
    DIST.mkdir(exist_ok=True)
    for t in ("chrome", "firefox"):
        print(f"{t:8} -> {build(t).relative_to(ROOT)}")
