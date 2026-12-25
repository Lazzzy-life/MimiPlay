"""Final MimiPlay icon — 'Violet Eclipse Halo' (pattern 4), all platform sizes."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from make_icon_variants_violet import v4, make_bg

ROOT = Path(__file__).resolve().parents[1]
WWW = ROOT / "www" / "icons"
WINDOWS = ROOT / "windows"
WWW.mkdir(parents=True, exist_ok=True)
WINDOWS.mkdir(exist_ok=True)
EDGE_BG = (9, 4, 20)

rounded = v4()  # 2048 RGBA, rounded corners
bg = make_bg()
full = Image.alpha_composite(bg, rounded).convert("RGB")  # full-bleed, corners restored
full_rgba = full.convert("RGBA")


def save_rounded(n):
    rounded.resize((n, n), Image.LANCZOS).save(WWW / f"icon-{n}.png")


for n in (1024, 512, 384, 256, 192, 180, 152, 144, 128, 96, 72, 48):
    save_rounded(n)
full.resize((512, 512), Image.LANCZOS).save(WWW / "icon-maskable-512.png")
full.resize((192, 192), Image.LANCZOS).save(WWW / "icon-maskable-192.png")
full.resize((180, 180), Image.LANCZOS).save(WWW / "apple-touch-icon.png")
rounded.resize((256, 256), Image.LANCZOS).save(ROOT / "docs" / "app-icon.png")
full.resize((512, 512), Image.LANCZOS).save(ROOT / "docs" / "app-icon.jpg", "JPEG", quality=92, optimize=True)

rounded.resize((256, 256), Image.LANCZOS).save(
    WINDOWS / "MimiPlay.ico", format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)

# Android adaptive foreground: mark kept inside the safe zone, on transparency.
# A soft circular fade avoids a visible square edge under any launcher mask.
small = full.resize((300, 300), Image.LANCZOS).convert("RGBA")
mask = Image.new("L", (300, 300), 0)
mx, my = np.mgrid[0:300, 0:300]
dist = np.sqrt((mx - 149.5) ** 2 + (my - 149.5) ** 2) / 150.0
alpha = np.clip((1.0 - dist) / 0.08, 0, 1) ** 1.2
marr = np.array(mask)
marr[:, :] = (alpha * 255).astype(np.uint8)
mask = Image.fromarray(marr, "L")
fg = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
fg.paste(small, (66, 64), mask)

res = ROOT / "android" / "app" / "src" / "main" / "res"
for density, n in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    folder = res / f"mipmap-{density}"
    folder.mkdir(parents=True, exist_ok=True)
    rounded.resize((n, n), Image.LANCZOS).save(folder / "ic_launcher.png")
    fg_scaled = fg.resize((n * 2 if density in ("mdpi", "hdpi") else n, n * 2 if density in ("mdpi", "hdpi") else n), Image.LANCZOS)
    # Adaptive foreground densities are 108dp; keep the same proportions by using the 432px asset.
    fg.resize((int(round(n * 108 / 48)), int(round(n * 108 / 48))), Image.LANCZOS).save(folder / "ic_launcher_foreground.png")

# Preview sheet with common sizes.
preview = Image.new("RGB", (760, 310), (12, 7, 20))
big = rounded.resize((190, 190), Image.LANCZOS)
preview.paste(big, (42, 60), big)
x = 280
for n in (128, 96, 64, 48, 32):
    ic = rounded.resize((n, n), Image.LANCZOS)
    preview.paste(ic, (x, 60 + (160 - n) // 2), ic)
    x += n + 14
preview.save(ROOT / "docs" / "icon-preview.jpg", "JPEG", quality=92, optimize=True)
print("final Violet Eclipse Halo icons written")
