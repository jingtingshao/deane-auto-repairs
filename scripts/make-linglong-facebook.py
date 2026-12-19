"""Facebook image: Linglong Sport Master on its own black studio background.

The official photo is shot on black. Keeping that black avoids a cut-out
floating on grey, and the logo sits in the margin above the tyre.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
TYRE = ROOT / "exports" / "ads" / "linglong-src" / "sport-side-black.png"
LOGO = ROOT / "assets" / "logo-deane.png"
OUT = ROOT / "exports" / "ads" / "deane-linglong-facebook.png"

W, H = 1080, 1350
BLACK = (0, 0, 0)
NAVY = (0, 32, 82)
YELLOW = (252, 204, 0)
WHITE = (255, 255, 255)
MUTED = (186, 198, 214)
BAND = 1008

FONT_EN = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_PRICE = r"C:\Windows\Fonts\impact.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def center(draw: ImageDraw.ImageDraw, text: str, y: int, face, fill) -> None:
    box = draw.textbbox((0, 0), text, font=face)
    draw.text(((W - (box[2] - box[0])) // 2, y), text, font=face, fill=fill)


def main() -> None:
    src = Image.open(TYRE).convert("RGB")
    arr = np.array(src)
    ys, xs = np.where(arr.max(axis=2) > 16)
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    pad = 36
    tyre = src.crop(
        (
            max(0, x0 - pad),
            max(0, y0 - pad),
            min(src.width, x1 + pad + 1),
            min(src.height, y1 + pad + 1),
        )
    )

    logo = Image.open(LOGO).convert("RGBA")
    logo_w = 340
    logo_h = round(logo.height * (logo_w / logo.width))
    logo = logo.resize((logo_w, logo_h), Image.Resampling.LANCZOS)
    top = 16 + logo_h + 8

    max_w, max_h = W - 48, BAND - top - 16
    scale = min(max_w / tyre.width, max_h / tyre.height)
    tyre = tyre.resize(
        (round(tyre.width * scale), round(tyre.height * scale)),
        Image.Resampling.LANCZOS,
    )

    base = Image.new("RGB", (W, H), BLACK)
    base.paste(tyre, ((W - tyre.width) // 2, top + (max_h - tyre.height) // 2))
    base.paste(logo, ((W - logo_w) // 2, 16), logo)

    draw = ImageDraw.Draw(base)
    draw.rectangle((0, BAND, W, H), fill=NAVY)
    draw.rectangle((0, BAND, W, BAND + 6), fill=YELLOW)

    center(draw, "LINGLONG", BAND + 22, font(FONT_EN, 22), YELLOW)
    center(draw, "$80", BAND + 48, font(FONT_PRICE, 108), YELLOW)
    center(draw, "each, fitted", BAND + 158, font(FONT_EN, 28), WHITE)
    center(draw, "Incl. GST and Tyrewise", BAND + 196, font(FONT_REG, 22), MUTED)
    center(draw, "0800 625 9827", BAND + 230, font(FONT_PRICE, 42), YELLOW)
    center(draw, "63 Hayr Road, Mt Roskill", BAND + 282, font(FONT_REG, 22), WHITE)
    center(draw, "Next to BP Petrol Station", BAND + 310, font(FONT_REG, 20), MUTED)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    base.save(OUT, "PNG", optimize=True)
    print(OUT, tyre.size, "band", BAND, "bottom", BAND + 310 + 20)


if __name__ == "__main__":
    main()
