#!/usr/bin/env python3
"""Take before/after screenshots of the demo page with Firefox.

Starts a local web server for demo/, launches a headless Firefox with a
throwaway profile, and drives it over Marionette (Firefox's built-in automation
protocol). It screenshots the page, installs the extension temporarily (no
signing needed), reloads, and screenshots again.

Needs a Firefox build that accepts Marionette (Developer Edition, Nightly,
regular Firefox all do). Usage:

    python3 build.py && python3 demo/screenshot.py [firefox-binary]
"""
import base64
import functools
import http.server
import json
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEMO = ROOT / "demo"
ADDON = ROOT / "dist" / "firefox"
OUT = ROOT / "screenshots"
FIREFOX = sys.argv[1] if len(sys.argv) > 1 else "firefox-developer-edition"
WIDTH, HEIGHT = 1280, 900


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Marionette:
    def __init__(self, port: int):
        deadline = time.time() + 30
        while True:
            try:
                self.sock = socket.create_connection(("127.0.0.1", port), timeout=60)
                break
            except OSError:
                if time.time() > deadline:
                    raise
                time.sleep(0.3)
        self.buf = b""
        self.msg_id = 0
        self._read()  # handshake

    def _read(self):
        while b":" not in self.buf:
            self.buf += self.sock.recv(65536)
        size, rest = self.buf.split(b":", 1)
        size = int(size)
        while len(rest) < size:
            rest += self.sock.recv(65536)
        self.buf = rest[size:]
        return json.loads(rest[:size])

    def cmd(self, name: str, params: dict | None = None):
        self.msg_id += 1
        data = json.dumps([0, self.msg_id, name, params or {}]).encode()
        self.sock.sendall(str(len(data)).encode() + b":" + data)
        while True:
            msg = self._read()
            if msg[0] == 1 and msg[1] == self.msg_id:
                if msg[2]:
                    raise RuntimeError(f"{name}: {msg[2]}")
                return msg[3]


def compose():
    """Side-by-side comparison, if ImageMagick is installed."""
    import shutil
    if not shutil.which("magick"):
        print("ImageMagick not found; skipping comparison.png")
        return
    label = ["-font", "DejaVu-Sans-Bold", "-pointsize", "34", "-gravity", "north",
             "-background", "#ffffff", "-splice", "0x70", "-annotate", "+0+18"]
    cols = []
    for name, text in [("before", "Before"), ("after", "After: Wallbreaker")]:
        col = OUT / f".{name}-col.png"
        subprocess.run(["magick", str(OUT / f"{name}.png"), *label, text,
                        "-bordercolor", "#d8d4cb", "-border", "2",
                        "-bordercolor", "#efece4", "-border", "20", "+repage", str(col)], check=True)
        cols.append(str(col))
    subprocess.run(["magick", *cols, "-background", "#efece4", "-gravity", "north", "+append",
                    "-bordercolor", "#efece4", "-border", "20",
                    "-resize", "50%", "+repage", str(OUT / "comparison.png")], check=True)
    for c in cols:
        Path(c).unlink()
    print(f"wrote {(OUT / 'comparison.png').relative_to(ROOT)}")


def main():
    if not (ADDON / "manifest.json").exists():
        sys.exit("Run python3 build.py first.")
    OUT.mkdir(exist_ok=True)

    http_port = free_port()
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(DEMO))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", http_port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{http_port}/index.html"

    mn_port = free_port()
    with tempfile.TemporaryDirectory() as profile:
        Path(profile, "user.js").write_text("\n".join([
            f'user_pref("marionette.port", {mn_port});',
            'user_pref("browser.shell.checkDefaultBrowser", false);',
            'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
            'user_pref("browser.startup.homepage_override.mstone", "ignore");',
            'user_pref("extensions.webextensions.restrictedDomains", "");',
        ]) + "\n")
        ff = subprocess.Popen(
            [FIREFOX, "--headless", "--marionette", "--no-remote", "--profile", profile],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        try:
            m = Marionette(mn_port)
            m.cmd("WebDriver:NewSession", {"capabilities": {}})
            m.cmd("WebDriver:SetWindowRect", {"width": WIDTH, "height": HEIGHT})

            def shot(name: str):
                m.cmd("WebDriver:Navigate", {"url": url})
                time.sleep(3)  # let Wallbreaker's delayed sweeps run
                png = m.cmd("WebDriver:TakeScreenshot", {"full": True})["value"]
                path = OUT / f"{name}.png"
                path.write_bytes(base64.b64decode(png))
                print(f"wrote {path.relative_to(ROOT)}")
                return path

            shot("before")
            m.cmd("Addon:Install", {"path": str(ADDON), "temporary": True})
            time.sleep(1)
            shot("after")
            # Report what the extension did, as a sanity check.
            res = m.cmd("WebDriver:ExecuteScript", {"script": """
                const marks = [...document.querySelectorAll('[data-wallbreaker]')].map(e => e.dataset.wallbreaker);
                return { marks, bodyOverflow: getComputedStyle(document.body).overflow };
            """, "args": []})
            print(json.dumps(res["value"]))
            compose()
        finally:
            ff.terminate()
            ff.wait(timeout=15)
            server.shutdown()


if __name__ == "__main__":
    main()
