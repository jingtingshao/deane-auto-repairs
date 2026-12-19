import os
import re
from pathlib import Path
from PIL import Image

src = Path(r"D:\project\deane-auto-repairs\exports\ads\linglong-src")
for n in sorted(os.listdir(src)):
    im = Image.open(src / n)
    print(n, im.size, im.mode)

html_path = Path(os.environ["TEMP"]) / "ll.html"
html = html_path.read_text(encoding="utf-8", errors="ignore") if html_path.exists() else ""
print("html", len(html))
urls = set(re.findall(r"https://cdn\.prod\.website-files\.com/[^\"'\s>]+\.(?:png|jpg|jpeg|webp|avif)", html, re.I))
for u in sorted(urls):
    print(u[:260])
