"""Kumho poster: studio wheel plus the five sizes this workshop fits most.

Prices are the cheapest in-stock Kumho on deaneauto.co.nz, 14 Dec 2026.
Per tyre, fitted, incl. GST and Tyrewise.
"""
from __future__ import annotations

import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(
    r"C:\Users\64214\.grok\agent-host-daemon\projects"
    r"\D-project-deane-auto-repairs\assets\kumho-tyre-studio.jpg"
)
TYRE_COPY = ROOT / "exports" / "ads" / "kumho-src" / "tyre-front.jpg"
LOGO = ROOT / "assets" / "logo-deane.png"
QR = ROOT / "assets" / "qr" / "tyre-prices.png"
OUT = ROOT / "exports" / "ads" / "deane-kumho-poster.png"

W, H = 1080, 1560
BLACK = (0, 0, 0)
NAVY = (0, 28, 74)
NAVY_ROW = (0, 40, 98)
YELLOW = (252, 204, 0)
WHITE = (255, 255, 255)
MUTED = (186, 198, 214)
RULE = 648

FONT_EN = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_PRICE = r"C:\Windows\Fonts\impact.ttf"
FONT_CN = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_CN_REG = r"C:\Windows\Fonts\msyh.ttc"

# Cheapest in-stock Kumho for the five sizes fitted most often in Auckland.
ROWS = [
    ("185/65R15", "Solus TA21", "飞度 / 雨燕", "191"),
    ("195/65R15", "Solus TA21", "卡罗拉 / 普锐斯", "198"),
    ("205/55R16", "Solus TA21", "马自达3 / 思域", "194"),
    ("215/55R17", "Solus TA31", "凯美瑞 / 新卡罗拉", "186"),
    ("225/65R17", "Solus TA21", "RAV4 / CX-5", "289"),
]


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def text_box(draw: ImageDraw.ImageDraw, text: str, face) -> tuple[int, int, int, int]:
    return draw.textbbox((0, 0), text, font=face)


def text_width(draw: ImageDraw.ImageDraw, text: str, face) -> int:
    box = text_box(draw, text, face)
    return box[2] - box[0]


def paste_top(base: Image.Image, glyph: Image.Image, xy: tuple[int, int]) -> None:
    base.paste(glyph, xy, glyph)


def deblack(im: Image.Image, thresh: int = 12) -> Image.Image:
    rgba = im.convert("RGBA")
    arr = np.array(rgba)
    dark = arr[:, :, :3].max(axis=2) <= thresh
    arr[:, :, 3] = np.where(dark, 0, 255)
    return Image.fromarray(arr)


def crop_alpha(im: Image.Image, pad: int = 8) -> Image.Image:
    arr = np.array(im)
    ys, xs = np.where(arr[:, :, 3] > 16)
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    return im.crop(
        (
            max(0, x0 - pad),
            max(0, y0 - pad),
            min(im.width, x1 + pad + 1),
            min(im.height, y1 + pad + 1),
        )
    )


def load_logo() -> Image.Image:
    logo = deblack(Image.open(LOGO))
    logo = crop_alpha(logo, pad=0)
    width = 460
    height = round(logo.height * (width / logo.width))
    return logo.resize((width, height), Image.Resampling.LANCZOS)


def load_tyre() -> Image.Image:
    src_path = TYRE_COPY if TYRE_COPY.exists() else SRC
    if not TYRE_COPY.exists() and SRC.exists():
        TYRE_COPY.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SRC, TYRE_COPY)
        src_path = TYRE_COPY
    tyre = crop_alpha(deblack(Image.open(src_path)))
    side = 500
    scale = side / max(tyre.width, tyre.height)
    return tyre.resize(
        (round(tyre.width * scale), round(tyre.height * scale)),
        Image.Resampling.LANCZOS,
    )


def draw_hero(base: Image.Image, draw: ImageDraw.ImageDraw, logo: Image.Image, tyre: Image.Image) -> None:
    base.paste(logo, ((W - logo.width) // 2, 18), logo)
    base.paste(tyre, (W - tyre.width - 8, 148), tyre)

    x = 52
    y = 168
    kumho = font(FONT_PRICE, 78)
    draw.text((x, y), "KUMHO", font=kumho, fill=WHITE)
    y += 86
    cn = font(FONT_CN, 52)
    draw.text((x, y), "锦湖轮胎", font=cn, fill=YELLOW)
    y += 72
    sub = font(FONT_CN_REG, 26)
    draw.text((x, y), "舒适系列  ·  现货安装", font=sub, fill=MUTED)
    y += 48
    price = font(FONT_PRICE, 132)
    draw.text((x, y), "$186", font=price, fill=YELLOW)
    price_w = text_width(draw, "$186", price)
    qi = font(FONT_CN, 40)
    # Sit 起 on the same baseline as the big price.
    price_box = text_box(draw, "$186", price)
    qi_box = text_box(draw, "起", qi)
    qi_y = y + (price_box[3] - qi_box[3]) - 10
    draw.text((x + price_w + 10, qi_y), "起", font=qi, fill=YELLOW)
    y += 132
    draw.text((x, y), "每条含安装", font=sub, fill=WHITE)


def draw_table(draw: ImageDraw.ImageDraw) -> int:
    head = font(FONT_CN, 28)
    draw.text((52, RULE + 22), "最常用 5 个尺寸", font=head, fill=WHITE)
    note = font(FONT_CN_REG, 20)
    draw.text((52, RULE + 60), "每条含安装、动平衡、GST 与 Tyrewise", font=note, fill=MUTED)

    size_f = font(FONT_EN, 30)
    mid_f = font(FONT_REG, 20)
    car_f = font(FONT_CN_REG, 22)
    price_f = font(FONT_PRICE, 40)
    top = RULE + 108
    row_h = 86
    left, right = 36, W - 36
    for i, (size, pattern, cars, price) in enumerate(ROWS):
        y = top + i * row_h
        if i % 2 == 0:
            draw.rectangle((left, y, right, y + row_h - 8), fill=NAVY_ROW)
        if price == "186":
            draw.rectangle((left, y, left + 6, y + row_h - 8), fill=YELLOW)
        size_box = text_box(draw, size, size_f)
        text_y = y + (row_h - 8 - (size_box[3] - size_box[1])) // 2 - size_box[1]
        draw.text((64, text_y), size, font=size_f, fill=WHITE)
        draw.text((300, text_y + 4), pattern, font=mid_f, fill=MUTED)
        draw.text((500, text_y + 2), cars, font=car_f, fill=MUTED)
        label = f"${price}"
        pw = text_width(draw, label, price_f)
        pbox = text_box(draw, label, price_f)
        draw.text((right - 28 - pw, text_y - pbox[1] + size_box[1]), label, font=price_f, fill=YELLOW)
    return top + len(ROWS) * row_h


def draw_footer(base: Image.Image, draw: ImageDraw.ImageDraw, y: int) -> None:
    draw.rectangle((0, y, W, H), fill=(0, 18, 48))
    draw.rectangle((0, y, W, y + 4), fill=YELLOW)

    phone = font(FONT_PRICE, 46)
    cn = font(FONT_CN, 24)
    reg = font(FONT_CN_REG, 22)
    web = font(FONT_EN, 24)
    x = 48
    yy = y + 22
    draw.text((x, yy), "0800 625 9827", font=phone, fill=YELLOW)
    yy += 58
    draw.text((x, yy), "Deane Auto Repairs（BP 加油站旁边）", font=cn, fill=WHITE)
    yy += 36
    draw.text((x, yy), "63 Hayr Road, Mt Roskill", font=reg, fill=WHITE)
    yy += 32
    draw.text((x, yy), "周一至周六  9:30am – 5:00pm", font=reg, fill=MUTED)
    yy += 36
    draw.text((x, yy), "www.deaneauto.co.nz", font=web, fill=YELLOW)
    yy += 32
    draw.text((x, yy), "在线自助查询轮胎价格，方便快捷！", font=reg, fill=WHITE)

    qr = Image.open(QR).convert("RGB")
    side = 168
    qr = qr.resize((side, side), Image.Resampling.NEAREST)
    card = Image.new("RGB", (side + 16, side + 16), WHITE)
    card.paste(qr, (8, 8))
    qx = W - card.width - 40
    qy = y + 28
    base.paste(card, (qx, qy))
    label = font(FONT_CN, 18)
    caption = "扫码查价格"
    cw = text_width(draw, caption, label)
    draw.text((qx + (card.width - cw) // 2, qy + card.height + 8), caption, font=label, fill=MUTED)


def main() -> None:
    logo = load_logo()
    tyre = load_tyre()
    base = Image.new("RGB", (W, H), BLACK)
    draw = ImageDraw.Draw(base)
    draw_hero(base, draw, logo, tyre)
    draw.rectangle((0, RULE, W, H), fill=NAVY)
    draw.rectangle((0, RULE, W, RULE + 6), fill=YELLOW)
    table_bottom = draw_table(draw)
    draw_footer(base, draw, table_bottom + 8)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    base.save(OUT, "PNG", optimize=True)
    print(OUT, base.size, "logo", logo.size, "tyre", tyre.size, "table", table_bottom)


if __name__ == "__main__":
    main()
