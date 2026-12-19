"""Add a scannable Scan to Book card to the air-filter and cabin-filter posters.

Logo, address, and phone stay as printed. The card sits in the empty navy
at the bottom right of the footer.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path(r"C:\Users\64214\.cursor\projects\d-project-deane-auto-repairs\assets")
OUT_DIR = ROOT / "exports" / "ads"
BOOK_URL = "https://www.deaneauto.co.nz/book"
NAVY = (2, 21, 52)
WHITE = (255, 255, 255)
YELLOW = (252, 214, 0)
WINDOWS_FONTS = Path(r"C:/Windows/Fonts")

POSTERS = [
    (
        ASSETS / "f9ee16e4-68bb-4845-a378-096e9ff882ae-43ec3bde-11df-4658-8e1a-539bd76af86d.jpg",
        OUT_DIR / "deane-air-filter-45-photo-qr.png",
    ),
    (
        ASSETS / "fcb3aeed-f5ba-4bee-a79c-c1121ae0cdb9-095e6f96-ef4d-48e0-accc-9947c30db712.jpg",
        OUT_DIR / "deane-cabin-filter-55-photo-qr.png",
    ),
]


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    names = ["arialbd.ttf", "segoeuib.ttf"] if bold else ["arial.ttf", "segoeui.ttf"]
    for name in names:
        try:
            return ImageFont.truetype(str(WINDOWS_FONTS / name), size)
        except OSError:
            continue
    raise OSError(f"No usable font among {names}")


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


def qr_image(modules: list[list[int]], scale: int = 3) -> Image.Image:
    n = len(modules)
    img = Image.new("RGB", (n * scale, n * scale), WHITE)
    px = img.load()
    for y, row in enumerate(modules):
        for x, bit in enumerate(row):
            if not bit:
                continue
            for dy in range(scale):
                for dx in range(scale):
                    px[x * scale + dx, y * scale + dy] = NAVY
    return img


def make_card(modules: list[list[int]]) -> Image.Image:
    title = "SCAN TO BOOK"
    url = "deaneauto.co.nz/book"
    title_font = font(15, bold=True)
    url_font = font(12, bold=True)
    qr = qr_image(modules, 3)
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    t_box = probe.textbbox((0, 0), title, font=title_font)
    u_box = probe.textbbox((0, 0), url, font=url_font)
    title_w, title_h = t_box[2] - t_box[0], t_box[3] - t_box[1]
    url_w, url_h = u_box[2] - u_box[0], u_box[3] - u_box[1]
    pad = 10
    gap = 6
    inner_w = max(qr.width, title_w, url_w)
    width = inner_w + pad * 2
    height = pad + title_h + gap + qr.height + gap + url_h + pad
    card = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(card)
    draw.rounded_rectangle((1, 1, width - 2, height - 2), radius=12, fill=WHITE + (255,), outline=YELLOW + (255,), width=4)
    draw.text(((width - title_w) / 2 - t_box[0], pad - t_box[1]), title, fill=NAVY, font=title_font)
    card.paste(qr, ((width - qr.width) // 2, pad + title_h + gap))
    url_y = pad + title_h + gap + qr.height + gap
    draw.text(((width - url_w) / 2 - u_box[0], url_y - u_box[1]), url, fill=NAVY, font=url_font)
    return card


def paste_card(poster: Image.Image, card: Image.Image) -> None:
    margin_x, margin_y = 16, 12
    x = poster.width - card.width - margin_x
    y = poster.height - card.height - margin_y
    poster.paste(card, (x, y), card)
    print(f"card {card.size} at {(x, y)} on {poster.size}")


def main() -> None:
    modules = booking_modules()
    card = make_card(modules)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for src, dest in POSTERS:
        poster = Image.open(src).convert("RGB")
        paste_card(poster, card)
        poster.save(dest, "PNG")
        print(f"wrote {dest.name}")


if __name__ == "__main__":
    main()
