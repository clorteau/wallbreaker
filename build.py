#!/usr/bin/env python3
"""Build Wallbreaker for Chrome and Firefox.

Writes dist/chrome/ and dist/firefox/ (unpacked, ready to load) and a zip of
each. The two builds differ only in their manifest's background section and
Firefox's add-on id.

    python3 build.py           build both
    python3 build.py --sign    build both, then have Mozilla sign the Firefox
                               build as an unlisted add-on (self-distributed)

Signing reads AMO API credentials from the environment, never from this repo:
    AMO_JWT_ISSUER   the "JWT issuer" from addons.mozilla.org → Manage API Keys
    AMO_JWT_SECRET   the matching "JWT secret"
"""
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
SKIP = {"manifest.base.json", "icon.svg"}

# Permanent: Mozilla ties this id to your account on the first signed upload.
GECKO_ID = "clem@lorteau.fr"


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


def sign_firefox() -> Path:
    """Submit dist/firefox to AMO for unlisted signing; return the signed .xpi."""
    issuer = os.environ.get("AMO_JWT_ISSUER")
    secret = os.environ.get("AMO_JWT_SECRET")
    if not issuer or not secret:
        sys.exit("Set AMO_JWT_ISSUER and AMO_JWT_SECRET first "
                 "(addons.mozilla.org → Tools → Manage API Keys).")
    if not shutil.which("npx"):
        sys.exit("npx not found: install Node.js to sign.")

    version = manifest_for("firefox")["version"]
    signed_dir = DIST / "signed"
    signed_dir.mkdir(exist_ok=True)
    before = set(signed_dir.glob("*.xpi"))

    # web-ext reads the credentials from these variables, which keeps them out
    # of the process list.
    env = {**os.environ, "WEB_EXT_API_KEY": issuer, "WEB_EXT_API_SECRET": secret}
    print(f"signing {GECKO_ID} {version} (unlisted); this usually takes a few minutes…")
    result = subprocess.run(
        ["npx", "--yes", "web-ext", "sign",
         "--source-dir", str(DIST / "firefox"),
         "--artifacts-dir", str(signed_dir),
         "--channel", "unlisted",
         "--timeout", "900000"],
        env=env,
    )
    if result.returncode != 0:
        sys.exit("Signing failed (see web-ext output above). If AMO says the version "
                 "already exists, raise \"version\" in src/manifest.base.json.")

    new = sorted(set(signed_dir.glob("*.xpi")) - before, key=lambda p: p.stat().st_mtime)
    if not new:
        sys.exit(f"web-ext finished but no new .xpi appeared in {signed_dir}.")
    final = DIST / f"wallbreaker-firefox-{version}-signed.xpi"
    shutil.copy2(new[-1], final)
    return final


if __name__ == "__main__":
    DIST.mkdir(exist_ok=True)
    for t in ("chrome", "firefox"):
        print(f"{t:8} -> {build(t).relative_to(ROOT)}")
    if "--sign" in sys.argv[1:]:
        print(f"signed   -> {sign_firefox().relative_to(ROOT)}")
