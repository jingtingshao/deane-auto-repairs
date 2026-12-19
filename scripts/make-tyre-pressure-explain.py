"""Teach tyre pressure: where the tread wears, and how to read the placard.

Example numbers are labelled as an example. They are internally consistent
(kPa converted at 6.895 kPa per psi) and typical of a mid-size car, not a
universal setting.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "exports" / "ads" / "deane-tyre-pressure-explain.png"

W, H = 1080, 1440
PAPER = (244, 240, 232)
INK = (22, 24, 28)
MUTED = (98, 92, 84)
CARD = (255, 252, 248)
LINE = (214, 206, 194)
RUBBER = (28, 30, 34)
ROAD = (222, 216, 204)
RED = (158, 52, 40)
GREEN = (24, 102, 68)
BLUE = (28, 58, 96)
AMBER = (243, 214, 156)
WHITE = (255, 255, 255)

FONT_CN = r"C:\Windows\Fonts\Deng.ttf"
FONT_CN_B = r"C:\Windows\Fonts\Dengb.ttf"
FONT_EN = r"C:\Windows\Fonts\segoeui.ttf"
FONT_EN_B = r"C:\Windows\Fonts\segoeuib.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def text_size(draw: ImageDraw.ImageDraw, text: str, face) -> tuple[int, int]:
    box = draw.textbbox((0, 0), text, font=face)
    return box[2] - box[0], box[3] - box[1]


def draw_center(draw, text, cx, y, face, fill) -> None:
    tw, _ = text_size(draw, text, face)
    draw.text((cx - tw / 2, y), text, font=face, fill=fill)


def contact(draw, box, mode: str) -> None:
    """Full tyre width as an outline. Black is the rubber actually on the road."""
    x, y, w, h = box
    radius = 26
    draw.rounded_rectangle((x, y, x + w, y + h), radius=radius, fill=ROAD, outline=LINE, width=2)
    inset = 10
    inner = (x + inset, y + inset, x + w - inset, y + h - inset)
    ix, iy, ix2, iy2 = inner
    iw = ix2 - ix
    if mode == "low":
        band = int(iw * 0.26)
        draw.rounded_rectangle((ix, iy, ix + band, iy2), radius=18, fill=RUBBER)
        draw.rounded_rectangle((ix2 - band, iy, ix2, iy2), radius=18, fill=RUBBER)
    elif mode == "high":
        band = int(iw * 0.34)
        left = ix + (iw - band) // 2
        draw.rounded_rectangle((left, iy, left + band, iy2), radius=18, fill=RUBBER)
    else:
        draw.rounded_rectangle(inner, radius=20, fill=RUBBER)


def wear_card(base, draw, box, title, title_fill, mode, line_a, line_b) -> None:
    x, y, w, h = box
    draw.rounded_rectangle((x, y, x + w, y + h), radius=22, fill=CARD)
    draw_center(draw, title, x + w / 2, y + 22, font(FONT_CN_B, 40), title_fill)
    contact(draw, (x + 28, y + 86, w - 56, 168), mode)
    draw_center(draw, line_a, x + w / 2, y + 274, font(FONT_CN, 26), INK)
    draw_center(draw, line_b, x + w / 2, y + 312, font(FONT_CN, 26), MUTED)


def cell(draw, box, psi, kpa, fill_bg=None, emphasize=False) -> None:
    x, y, w, h = box
    if fill_bg:
        draw.rectangle((x, y, x + w, y + h), fill=fill_bg)
    psi_face = font(FONT_EN_B, 34 if emphasize else 32)
    kpa_face = font(FONT_EN, 20)
    pw, ph = text_size(draw, psi, psi_face)
    kw, kh = text_size(draw, kpa, kpa_face)
    block_h = ph + 6 + kh
    top = y + (h - block_h) / 2 - 2
    draw.text((x + (w - pw) / 2, top), psi, font=psi_face, fill=INK)
    draw.text((x + (w - kw) / 2, top + ph + 4), kpa, font=kpa_face, fill=MUTED)


def main() -> None:
    base = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(base)

    draw.text((56, 52), "门框贴纸上的数字，和胎侧的最大气压，不是一回事", font=font(FONT_CN, 26), fill=MUTED)
    draw.text((56, 100), "打错胎压，胎是这样磨的", font=font(FONT_CN_B, 64), fill=INK)

    margin, gap = 48, 18
    card_w = (W - margin * 2 - gap * 2) // 3
    card_y, card_h = 200, 390
    cards = [
        ("偏低", RED, "low", "受力在两边", "所以两边先磨平"),
        ("正好", GREEN, "ok", "整面都受力", "磨损比较均匀"),
        ("偏高", BLUE, "high", "受力在中间", "所以中间先磨平"),
    ]
    for i, (title, colour, mode, line_a, line_b) in enumerate(cards):
        x = margin + i * (card_w + gap)
        wear_card(base, draw, (x, card_y, card_w, card_h), title, colour, mode, line_a, line_b)

    # Placard
    px, py, pw, ph = 48, 628, W - 96, 620
    draw.rounded_rectangle((px, py, px + pw, py + ph), radius=18, fill=CARD, outline=INK, width=3)
    draw.rounded_rectangle((px, py, px + pw, py + 78), radius=16, fill=INK)
    draw.rectangle((px, py + 48, px + pw, py + 78), fill=INK)
    draw.text((px + 28, py + 18), "冷车气压", font=font(FONT_CN_B, 32), fill=WHITE)
    en = "COLD TYRE PRESSURE"
    ew, _ = text_size(draw, en, font(FONT_EN, 22))
    draw.text((px + pw - 28 - ew, py + 26), en, font=font(FONT_EN, 22), fill=(220, 216, 208))

    draw.text((px + 28, py + 96), "举例。每台车不同，打气以你门上的贴纸为准。", font=font(FONT_CN, 24), fill=MUTED)

    table_x = px + 24
    table_y = py + 150
    table_w = pw - 48
    label_w = 168
    col_w = (table_w - label_w) // 2
    row_h = 108

    headers = [(table_x + label_w, "平时"), (table_x + label_w + col_w, "坐满人 + 行李")]
    for hx, label in headers:
        draw_center(draw, label, hx + col_w / 2, table_y + 8, font(FONT_CN_B, 26), INK)

    rows = [
        ("前轮", "33 psi", "230 kPa", "36 psi", "250 kPa", False),
        ("后轮", "32 psi", "220 kPa", "41 psi", "280 kPa", True),
    ]
    for r, (name, a_psi, a_kpa, b_psi, b_kpa, hot) in enumerate(rows):
        y = table_y + 48 + r * row_h
        draw.line((table_x, y, table_x + table_w, y), fill=LINE, width=1)
        draw.text((table_x + 8, y + 36), name, font=font(FONT_CN_B, 30), fill=INK)
        cell(draw, (table_x + label_w, y, col_w, row_h), a_psi, a_kpa)
        cell(
            draw,
            (table_x + label_w + col_w, y, col_w, row_h),
            b_psi,
            b_kpa,
            fill_bg=AMBER if hot else None,
            emphasize=hot,
        )

    spare_y = table_y + 48 + 2 * row_h
    draw.line((table_x, spare_y, table_x + table_w, spare_y), fill=LINE, width=1)
    draw.text((table_x + 8, spare_y + 22), "备胎", font=font(FONT_CN_B, 30), fill=INK)
    draw.text((table_x + label_w, spare_y + 14), "临时小备胎常见  60 psi", font=font(FONT_CN_B, 28), fill=INK)
    draw.text((table_x + label_w, spare_y + 52), "420 kPa    全尺寸备胎跟正胎走，不要照这个打", font=font(FONT_CN, 22), fill=MUTED)

    note_y = py + ph + 28
    draw.text((56, note_y), "胎侧 MAX 51 psi 是这只胎的上限，不是上面任何一格。", font=font(FONT_CN, 26), fill=RED)
    draw.text((56, note_y + 42), "开热后通常还会再高 3–5 psi，所以要冷车量。", font=font(FONT_CN, 26), fill=INK)

    footer = "DEANE AUTO REPAIRS     0800 625 9827"
    draw_center(draw, footer, W / 2, 1372, font(FONT_EN, 22), MUTED)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    base.save(OUT, "PNG", optimize=True)
    print(OUT)


if __name__ == "__main__":
    main()
