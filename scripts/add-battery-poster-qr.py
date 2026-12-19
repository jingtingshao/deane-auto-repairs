"""Left-align the AA battery poster footer and add a Scan to Book card."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(
    r"C:\Users\64214\.cursor\projects\d-project-deane-auto-repairs\assets"
    r"\unnamed-dc0a0d88-7208-4163-a142-73945f246e9a.jpg"
)
OUT = ROOT / "exports" / "ads" / "deane-aa-battery-181-poster-qr.png"

# Bright glyph bands under the gold rule: address, suburb note, phone.
BANDS = ((774, 816), (826, 858), (874, 960))
# Cap height and top, matched to the air-filter photo poster.
# Heights are a little above the visible cap so antialiasing lands on the same measured size.
TARGETS = ((35, 839), (25, 883), (52, 923))
LEFT = 32


def load_cards():
    path = Path(__file__).with_name("add-filter-poster-qr.py")
    spec = importlib.util.spec_from_file_location("filter_qr", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.booking_modules, mod.make_card


def row_navy(px, y: int) -> tuple[int, int, int]:
    return px[16, y]


def differs(color, navy, tol: int = 24) -> bool:
    return max(abs(color[i] - navy[i]) for i in range(3)) > tol


def bright_mask(poster: Image.Image, y0: int, y1: int) -> np.ndarray:
    px = poster.load()
    w, _ = poster.size
    mask = np.zeros((poster.height, w), np.uint8)
    for y in range(y0, y1):
        for x in range(48, w - 12):
            r, g, b = px[x, y]
            white = r > 180 and g > 180 and b > 160
            yellow = r > 180 and g > 140 and b < 90
            if white or yellow:
                mask[y, x] = 255
    return mask


def sprite_from_bright(poster: Image.Image, bright: np.ndarray) -> tuple[Image.Image, int, int]:
    """Glyphs plus the nearby drop shadow. Returns sprite, paste x offset, paste y."""
    ys, xs = np.nonzero(bright)
    if len(xs) == 0:
        raise SystemExit("no footer text")
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    near = cv2.dilate(bright, kernel)
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    # Keep shadow that hangs past the glyphs, but align later on the glyph edge.
    shadow_x0 = max(0, x0 - 12)
    shadow_x1 = min(poster.width, x1 + 18)
    yy0, yy1 = max(0, int(ys.min()) - 4), min(poster.height, int(ys.max()) + 16)
    sprite = Image.new("RGBA", (shadow_x1 - shadow_x0, yy1 - yy0), (0, 0, 0, 0))
    sp = sprite.load()
    px = poster.load()
    for y in range(yy0, yy1):
        navy = row_navy(px, y)
        for x in range(shadow_x0, shadow_x1):
            if near[y, x] and differs(px[x, y], navy, 16):
                sp[x - shadow_x0, y - yy0] = px[x, y] + (255,)
    glyph_dx = x0 - shadow_x0
    glyph_h = int(ys.max()) - int(ys.min()) + 1
    return sprite, glyph_dx, int(ys.min()), glyph_h


def erase_mask(poster: Image.Image, bright: np.ndarray) -> None:
    """Remove glyphs and the drop shadow, without touching the gold rule."""
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
    cover = cv2.dilate(bright, kernel)
    cover[:760, :] = 0
    px = poster.load()
    h, w = cover.shape
    for y in range(760, h):
        navy = row_navy(px, y)
        cols = np.nonzero(cover[y])[0]
        for x in cols:
            px[int(x), y] = navy


def clear_footer(poster: Image.Image) -> None:
    """Drop any leftover shadow once the glyphs have been copied off."""
    px = poster.load()
    w, h = poster.size
    for y in range(768, h - 4):
        navy = row_navy(px, y)
        for x in range(20, w - 8):
            if differs(px[x, y], navy, 14):
                px[x, y] = navy


def main() -> None:
    booking_modules, make_card = load_cards()
    poster = Image.open(SRC).convert("RGB")
    card = make_card(booking_modules())
    card_x = poster.width - card.width - 16
    max_w = card_x - 14 - LEFT

    pieces = []
    masks = []
    for y0, y1 in BANDS:
        bright = bright_mask(poster, y0, y1)
        sprite, glyph_dx, _top, glyph_h = sprite_from_bright(poster, bright)
        masks.append(bright)
        pieces.append((sprite, glyph_dx, glyph_h))
    for bright in masks:
        erase_mask(poster, bright)
    clear_footer(poster)

    for (sprite, glyph_dx, glyph_h), (target_h, target_top) in zip(pieces, TARGETS):
        scale = target_h / glyph_h
        glyph_dx = round(glyph_dx * scale)
        paste_y = target_top - round(4 * scale)
        size = (max(1, round(sprite.width * scale)), max(1, round(sprite.height * scale)))
        sprite = sprite.resize(size, Image.Resampling.LANCZOS)
        if LEFT - glyph_dx + sprite.width > card_x - 10:
            raise SystemExit(f"footer line overlaps the QR card: width {sprite.width}")
        poster.paste(sprite, (LEFT - glyph_dx, paste_y), sprite)
        print(f"line h {target_h} at y {target_top} scale {scale:.3f}")

    card_y = poster.height - card.height - 12
    poster.paste(card, (card_x, card_y), card)
    print(f"card {card.size} at {(card_x, card_y)}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_name(OUT.stem + "-tmp.png")
    poster.save(tmp, "PNG")
    tmp.replace(OUT)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
