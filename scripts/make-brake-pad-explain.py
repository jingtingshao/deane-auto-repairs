"""Three brake noises, and what a pad looks like from the side.

The wear tab is drawn only on the middle stage. Not every car has one:
some use a dashboard warning instead.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "exports" / "ads" / "deane-brake-pad-explain.png"

W, H = 1080, 1440
PAPER = (244, 240, 232)
INK = (22, 24, 28)
MUTED = (98, 92, 84)
CARD = (255, 252, 248)
LINE = (214, 206, 194)
WHITE = (255, 255, 255)
GREEN = (24, 102, 68)
AMBER = (140, 78, 20)
RED = (158, 52, 40)
STEEL = (176, 180, 186)
FRICTION = (36, 38, 42)
DISC = (72, 76, 80)
TAB = (186, 112, 42)
SCORE = (158, 64, 48)

FONT_CN = r"C:\Windows\Fonts\Deng.ttf"
FONT_CN_B = r"C:\Windows\Fonts\Dengb.ttf"
FONT_EN = r"C:\Windows\Fonts\segoeui.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def text_size(draw, text, face) -> tuple[int, int]:
    box = draw.textbbox((0, 0), text, font=face)
    return box[2] - box[0], box[3] - box[1]


def draw_center(draw, text, cx, y, face, fill) -> None:
    tw, _ = text_size(draw, text, face)
    draw.text((cx - tw / 2, y), text, font=face, fill=fill)


def noise_card(draw, box, title, colour, line_a, line_b, line_c) -> None:
    x, y, w, h = box
    draw.rounded_rectangle((x, y, x + w, y + h), radius=22, fill=CARD)
    draw_center(draw, title, x + w / 2, y + 28, font(FONT_CN_B, 36), colour)
    draw_center(draw, line_a, x + w / 2, y + 100, font(FONT_CN, 26), INK)
    draw_center(draw, line_b, x + w / 2, y + 142, font(FONT_CN, 26), INK)
    draw_center(draw, line_c, x + w / 2, y + 210, font(FONT_CN_B, 28), colour)


def pad_side(draw, box, stage: str) -> None:
    """Disc on the right. Pad presses toward it from the left."""
    x, y, w, h = box
    draw.rounded_rectangle((x, y, x + w, y + h), radius=16, fill=CARD)
    disc_w = 26
    disc_x = x + w - 70
    top, bot = y + 28, y + h - 28
    draw.rectangle((disc_x, top, disc_x + disc_w, bot), fill=DISC)
    plate_w = 18
    friction_w = {"new": 78, "thin": 20, "gone": 0}[stage]
    pad_h = 92
    pad_y = y + (h - pad_h) / 2
    plate_x = disc_x - friction_w - plate_w - (0 if stage == "gone" else 2)
    if stage == "gone":
        plate_x = disc_x - plate_w
    draw.rectangle((plate_x, pad_y, plate_x + plate_w, pad_y + pad_h), fill=STEEL)
    if friction_w:
        draw.rectangle(
            (plate_x + plate_w, pad_y, plate_x + plate_w + friction_w, pad_y + pad_h),
            fill=FRICTION,
        )
    if stage == "thin":
        # Wear tab: a finger of the backing plate that reaches the disc.
        draw.polygon(
            [
                (plate_x + plate_w - 2, pad_y + 6),
                (disc_x + 1, pad_y - 10),
                (disc_x + 1, pad_y + 2),
                (plate_x + plate_w - 2, pad_y + 18),
            ],
            fill=TAB,
        )
    if stage == "gone":
        for i in range(5):
            yy = top + 18 + i * 22
            draw.line((disc_x + 3, yy, disc_x + disc_w - 3, yy + 7), fill=SCORE, width=2)


def main() -> None:
    base = Image.new("RGB", (W, H), PAPER)
    draw = ImageDraw.Draw(base)

    draw.text((56, 52), "不是每一声叫，都代表刹车片已经没了", font=font(FONT_CN, 26), fill=MUTED)
    draw.text((56, 100), "刹车的叫声，要分三种", font=font(FONT_CN_B, 64), fill=INK)

    margin, gap = 48, 18
    card_w = (W - margin * 2 - gap * 2) // 3
    card_y, card_h = 200, 280
    cards = [
        ("叫一下就没了", GREEN, "早上第一脚", "或刚下过雨", "多半是浮锈"),
        ("每次都又尖又细", AMBER, "像金属在唱歌", "提醒铁片蹭到盘", "该预约了"),
        ("变成刮铁", RED, "沙沙地响，脚会颤", "铁底板在刮盘", "别再拖"),
    ]
    for i, spec in enumerate(cards):
        x = margin + i * (card_w + gap)
        noise_card(draw, (x, card_y, card_w, card_h), *spec)

    draw.text((56, 516), "从侧面看，片是这样变薄的", font=font(FONT_CN_B, 32), fill=INK)
    draw.text((56, 562), "灰色是铁板，黑色是摩擦材料。橙色小片是提醒铁片，不是每辆车都有。", font=font(FONT_CN, 24), fill=MUTED)

    view_y, view_h = 620, 250
    view_w = card_w
    labels = [
        ("还厚", "材料比铁板厚"),
        ("该换了", "铁片开始蹭盘"),
        ("磨穿了", "铁板直接刮盘"),
    ]
    for i, (title, caption) in enumerate(labels):
        x = margin + i * (view_w + gap)
        pad_side(draw, (x, view_y, view_w, view_h), ("new", "thin", "gone")[i])
        draw_center(draw, title, x + view_w / 2, view_y + view_h + 18, font(FONT_CN_B, 30), INK)
        draw_center(draw, caption, x + view_w / 2, view_y + view_h + 58, font(FONT_CN, 24), MUTED)

    draw.text((56, 980), "从轮毂空隙只能看见外面那块。", font=font(FONT_CN, 28), fill=INK)
    draw.text((56, 1024), "里面那块可能先磨完，外面看着还厚也不算数。", font=font(FONT_CN, 28), fill=INK)
    draw.text((56, 1080), "一边磨完就只换一边，刹车时车会跑偏。", font=font(FONT_CN, 28), fill=INK)
    draw.text((56, 1124), "同一根轴，左右两块一起换。", font=font(FONT_CN, 28), fill=INK)

    note_y = 1200
    draw.rounded_rectangle((48, note_y, W - 48, note_y + 118), radius=16, fill=CARD)
    draw.text((76, note_y + 22), "刚换完就叫，两边却还很厚：", font=font(FONT_CN_B, 26), fill=INK)
    draw.text((76, note_y + 62), "多半是材料或少了消音片，不是又磨没了。", font=font(FONT_CN, 26), fill=MUTED)

    draw_center(draw, "DEANE AUTO REPAIRS     0800 625 9827", W / 2, 1368, font(FONT_EN, 22), MUTED)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    base.save(OUT, "PNG", optimize=True)
    print(OUT)


if __name__ == "__main__":
    main()
