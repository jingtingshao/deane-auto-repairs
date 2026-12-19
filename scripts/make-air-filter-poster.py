"""Air-filter poster from the WOF offer artwork.

Keeps the logo, address, phone, validity line, and booking-QR card.
Replaces the offer with AIR FILTER / FROM $45 and points the QR at /book.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(
    r"C:\Users\64214\.cursor\projects\empty-window\assets"
    r"\Deane_Auto_Repairs__49_WOF_Offer-dd4f56b4-a842-41bd-840d-b87800542fed.jpg"
)
OUT = ROOT / "exports" / "ads" / "deane-air-filter-45-poster.png"
FONT_PATH = r"C:\Windows\Fonts\impact.ttf"
WHITE = (255, 255, 255)
YELLOW = (252, 220, 0)
SHADOW = (0, 8, 22)

# Offer block on the 723×1024 source, clear of the logo and the gold rule.
ERASE = (112, 338, 628, 746)
# QR modules detected on this artwork.
QR_BOX = (553, 853, 660, 959)


def navy_at(y: int) -> tuple[int, int, int]:
    """Flat navy behind the offer, slightly darker toward the gold rule."""
    t = (y - 330) / 410
    return (
        int(2 - t * 2),
        int(39 - t * 3),
        int(82 - t * 6),
    )


def erase_offer(poster: Image.Image) -> None:
    px = poster.load()
    x0, y0, x1, y1 = ERASE
    for y in range(y0, y1):
        color = navy_at(y)
        for x in range(x0, x1):
            px[x, y] = color


def render_line(text: str, size: int, fill, max_width: int, stretch: float = 1.18) -> Image.Image:
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    while size > 20:
        font = ImageFont.truetype(FONT_PATH, size)
        box = probe.textbbox((0, 0), text, font=font)
        if box[2] - box[0] <= max_width:
            break
        size -= 2
    mask = Image.new("L", (box[2] - box[0] + 8, box[3] - box[1] + 8), 0)
    ImageDraw.Draw(mask).text((4 - box[0], 4 - box[1]), text, font=font, fill=255)
    mask = mask.crop(mask.getbbox())
    if stretch != 1:
        mask = mask.resize((mask.width, max(1, round(mask.height * stretch))), Image.Resampling.LANCZOS)
    color = Image.new("RGBA", mask.size, fill + (0,))
    color.putalpha(mask)
    return color


def paste_shadow(poster: Image.Image, glyph: Image.Image, xy: tuple[int, int]) -> None:
    shadow = glyph.getchannel("A").filter(ImageFilter.GaussianBlur(2.2))
    shadow = shadow.point(lambda v: int(v * 0.72))
    poster.paste(SHADOW, (xy[0] + 5, xy[1] + 7), shadow)
    poster.paste(glyph, xy, glyph)


def draw_offer(poster: Image.Image) -> None:
    # Same two-line structure as WOF / $49: white name, yellow price.
    headline = render_line("AIR FILTER", 200, WHITE, 560, stretch=1.28)
    price = render_line("FROM $45", 200, YELLOW, 520, stretch=1.22)
    print(f"headline {headline.size} price {price.size}")
    gap = 22
    block_h = headline.height + gap + price.height
    top = 346 + max(0, (390 - block_h) // 2)
    cx = poster.width // 2
    paste_shadow(poster, headline, (cx - headline.width // 2, top))
    paste_shadow(poster, price, (cx - price.width // 2, top + headline.height + gap))


def booking_modules() -> list[list[int]]:
    script = """
const QR = require('qrcode');
const q = QR.create('https://www.deaneauto.co.nz/book', { errorCorrectionLevel: 'H' });
const n = q.modules.size;
const rows = [];
for (let y = 0; y < n; y++) {
  const row = [];
  for (let x = 0; x < n; x++) row.push(q.modules.data[y * n + x] ? 1 : 0);
  rows.push(row);
}
process.stdout.write(JSON.stringify(rows));
"""
    raw = subprocess.check_output(["node", "-e", script], cwd=ROOT)
    return json.loads(raw)


def replace_qr(poster: Image.Image) -> None:
    x0, y0, x1, y1 = QR_BOX
    draw = ImageDraw.Draw(poster)
    draw.rectangle((x0, y0, x1 - 1, y1 - 1), fill=WHITE)
    modules = booking_modules()
    n = len(modules)
    scale = 3
    side = n * scale
    left = x0 + (x1 - x0 - side) // 2
    top = y0 + (y1 - y0 - side) // 2
    dark = (2, 21, 52)
    px = poster.load()
    for y, row in enumerate(modules):
        for x, bit in enumerate(row):
            if not bit:
                continue
            for dy in range(scale):
                for dx in range(scale):
                    px[left + x * scale + dx, top + y * scale + dy] = dark


def main() -> None:
    poster = Image.open(SRC).convert("RGB")
    erase_offer(poster)
    draw_offer(poster)
    replace_qr(poster)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    poster.save(OUT, "PNG")
    print(f"wrote {OUT} {poster.size}")


if __name__ == "__main__":
    main()
