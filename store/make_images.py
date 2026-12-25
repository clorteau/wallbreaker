#!/usr/bin/env python3
"""Make store images from the demo screenshots (needs ImageMagick).

    python3 demo/screenshot.py && python3 store/make_images.py

Writes, in store/:
  screenshot-1-comparison.png  1280x800  before/after side by side
  screenshot-2-article.png     1280x800  the restored article
  promo-tile-440x280.png       440x280   Chrome Web Store small promo tile
"""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
OUT = ROOT / "store"
PAGE_BG = "#faf8f3"
FONT = "DejaVu-Sans-Bold"


def magick(*args):
    subprocess.run(["magick", *map(str, args)], check=True)


def comparison():
    # Each column: a 1280x1460 crop of the page under a 140px label, so two
    # columns (2560x1600) scale by exactly half to 1280x800.
    cols = []
    for name, label, color in [("before", "Before", "#6a675f"), ("after", "With Wallbreaker", "#b3261e")]:
        col = OUT / f".{name}.png"
        magick(SHOTS / f"{name}.png", "-crop", "1280x1460+0+0", "+repage",
               "-background", PAGE_BG, "-gravity", "north", "-extent", "1280x1460",
               "-background", "#ffffff", "-splice", "0x140",
               "-font", FONT, "-pointsize", "64", "-fill", color, "-annotate", "+0+34", label,
               col)
        cols.append(col)
    magick(*cols, "+append",
           "-fill", "#d8d4cb", "-draw", "rectangle 1278,0 1281,1600",
           "-resize", "1280x800!", OUT / "screenshot-1-comparison.png")
    for c in cols:
        c.unlink()


def article():
    # The restored part of the article, under a caption band.
    magick(SHOTS / "after.png", "-crop", "1280x700+0+1180", "+repage",
           "-background", "#b3261e", "-gravity", "north", "-splice", "0x100",
           "-font", FONT, "-pointsize", "38", "-fill", "#ffffff",
           "-annotate", "+0+28", "Restored: the rest of the article, from the page itself",
           OUT / "screenshot-2-article.png")


def promo_tile():
    svg = OUT / ".tile.svg"
    svg.write_text(f"""<svg xmlns="http://www.w3.org/2000/svg" width="440" height="280" viewBox="0 0 440 280">
  <rect width="440" height="280" fill="#b3261e"/>
  <image href="{(ROOT / 'src/icons/icon128.png').as_uri()}" x="28" y="92" width="96" height="96"/>
  <text x="140" y="132" font-family="DejaVu Sans" font-weight="bold" font-size="36" fill="#ffffff">Wallbreaker</text>
  <text x="142" y="164" font-family="DejaVu Sans" font-size="17" fill="#ffd8d4">Clears paywall pop-ups.</text>
  <text x="142" y="188" font-family="DejaVu Sans" font-size="17" fill="#ffd8d4">Runs only in your browser.</text>
</svg>""")
    magick("-background", "none", svg, "-flatten", OUT / "promo-tile-440x280.png")
    svg.unlink()


if __name__ == "__main__":
    comparison()
    article()
    promo_tile()
    for f in sorted(OUT.glob("*.png")):
        out = subprocess.run(["magick", "identify", "-format", "%wx%h", f], capture_output=True, text=True).stdout
        print(f"{f.relative_to(ROOT)}  {out}")
