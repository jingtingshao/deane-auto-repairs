"""Editorial knowledge card: door-edge photo, quiet type, one idea."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(
    r"C:\Users\64214\.grok\agent-host-daemon\projects"
    r"\D-project-deane-auto-repairs\assets\door-jamb-tyre-sticker.jpg"
)
OUT = ROOT / "exports" / "ads" / "deane-tyre-pressure-knowledge.png"

W, H = 1080, 1440
INK = (8, 10, 14)
WARM = (236, 224, 196)
WHITE = (255, 255, 255)
SOFT = (255, 255, 255, 210)

FONT_TITLE = r"C:\Windows\Fonts\Dengb.ttf"
FONT_TEXT = r"C:\Windows\Fonts\Deng.ttf"
FONT_LIGHT = r"C:\Windows\Fonts\Dengl.ttf"
FONT_EN = r"C:\Windows\Fonts\segoeuil.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def tracked(draw: ImageDraw.ImageDraw, text: str, x: float, y: float, face, fill, gap: float) -> None:
    for ch in text:
        draw.text((x, y), ch, font=face, fill=fill)
        box = draw.textbbox((0, 0), ch, font=face)
        x += (box[2] - box[0]) + gap


def cover(src: Image.Image) -> Image.Image:
    # Drop the blank white label on the door skin. Keep the jamb, seal, and latch.
    # Latch stays in the upper half so the type sits on the darker door, not on the metal.
    cropped = src.crop((248, 280, 864, 1101))
    scale = max(W / cropped.width, H / cropped.height)
    resized = cropped.resize(
        (round(cropped.width * scale), round(cropped.height * scale)),
        Image.Resampling.LANCZOS,
    )
    left = (resized.width - W) // 2
    top = max(0, (resized.height - H) // 2 - 30)
    return resized.crop((left, top, left + W, top + H))


def bottom_shade(base: Image.Image) -> None:
    shade = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pix = shade.load()
    start = 760
    for y in range(start, H):
        t = (y - start) / (H - start)
        t = t * t * (3 - 2 * t)
        alpha = int(235 * t)
        row = (INK[0], INK[1], INK[2], alpha)
        for x in range(W):
            pix[x, y] = row
    base.alpha_composite(shade)


def main() -> None:
    photo = ImageEnhance.Color(cover(Image.open(SRC).convert("RGB"))).enhance(0.92)
    photo = ImageEnhance.Contrast(photo).enhance(1.04)
    base = photo.convert("RGBA")
    bottom_shade(base)
    draw = ImageDraw.Draw(base)

    # Type sits on the dark right side, clear of the metal latch.
    left = 500
    kicker = font(FONT_LIGHT, 24)
    draw.line((left, 868, left + 32, 868), fill=WARM, width=1)
    tracked(draw, "学徒笔记", left + 46, 852, kicker, WARM, 7)

    title_face = font(FONT_TITLE, 84)
    draw.text((left, 900), "轮胎气压", font=title_face, fill=WHITE)
    draw.text(
        (left, 1008),
        "冷车测量，以门框贴纸为准",
        font=font(FONT_LIGHT, 28),
        fill=(255, 255, 255, 225),
    )

    steps = ("打开驾驶座门", "找到这张贴纸", "打到贴纸上的数")
    num_face = font(FONT_LIGHT, 24)
    step_face = font(FONT_TEXT, 30)
    for i, text in enumerate(steps):
        y = 1124 + i * 52
        draw.text((left, y), f"{i + 1:02d}", font=num_face, fill=WARM)
        draw.text((left + 64, y - 2), text, font=step_face, fill=WHITE)

    draw.line((left, 1308, left + 40, 1308), fill=(*WARM, 180), width=1)
    tracked(
        draw,
        "DEANE AUTO REPAIRS    0800 625 9827",
        left,
        1376,
        font(FONT_EN, 18),
        (255, 255, 255, 180),
        2.4,
    )

    OUT.parent.mkdir(parents=True, exist_ok=True)
    base.convert("RGB").save(OUT, "PNG", optimize=True)
    print(OUT)


if __name__ == "__main__":
    main()
