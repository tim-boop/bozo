#!/usr/bin/env python3
"""Render the native splash wordmark PNGs (light + dark ink).

Canvas is wordmark.tsx's hatch box with only the letters painted, so the
in-app hatch (components/splash.tsx) lands on the same pixels. Needs Pillow;
venv, install, run: python3 -m venv /tmp/v && /tmp/v/bin/pip install pillow &&
/tmp/v/bin/python tools/make_splash.py
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, "node_modules/@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf")
OUT_DIR = os.path.join(ROOT, "assets/images")

HEIGHT_DP = 72  # matches app/index.tsx's Wordmark height
SCALE = 8
WORD = "bozo"

# wordmark.tsx's own metrics: font and tracking scale with height;
# padding and margin are absolute dp at any size.
FONT_R = 128 / 168
TRACKING_R = -5 / 168
PAD_DP = 6
MARGIN_DP = 1

# global.css --foreground in each scheme
VARIANTS = {
    "splash-icon.png": (10, 10, 10),
    "splash-icon-dark.png": (245, 245, 245),
}


def render(ink, path):
    h = HEIGHT_DP * SCALE
    font = ImageFont.truetype(FONT, round(FONT_R * h))
    tracking = TRACKING_R * h
    pad = PAD_DP * SCALE
    margin = MARGIN_DP * SCALE

    # PIL has no letter-spacing: draw per character, then measure the ink
    adv = font.getlength(WORD[0])
    tmp = Image.new("L", (int((adv + tracking) * len(WORD)) + 64, font.size * 2), 0)
    d = ImageDraw.Draw(tmp)
    x = 32
    for ch in WORD:
        d.text((x, 0), ch, font=font, fill=255)
        x += adv + tracking
    x0, y0, x1, y1 = tmp.getbbox()
    ink_w, ink_h = x1 - x0, y1 - y0

    box_w, box_h = ink_w + 2 * pad, ink_h + 2 * pad
    W, H = math.ceil(box_w + 2 * margin), math.ceil(box_h + 2 * margin)

    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(out)
    tx, ty = margin + pad - x0, margin + pad - y0
    x = tx
    for ch in WORD:
        d2.text((x, ty), ch, font=font, fill=ink + (255,))
        x += adv + tracking
    out.save(path)
    return W, H


def main():
    for name, ink in VARIANTS.items():
        w, h = render(ink, os.path.join(OUT_DIR, name))
        print(f"{name}: {w}x{h}px = {w / SCALE:.1f} x {h / SCALE:.1f} dp")


if __name__ == "__main__":
    sys.exit(main())
