"""Four violet, original, text-free icon directions for MimiPlay.

V1 Violet Hush  — a luminous whisper ribbon flowing through the dark
V2 Violet Mist  — a soft drifting purple nebula / breath
V3 Violet Bloom — translucent violet petals opening like a tingle
V4 Violet Halo  — a quiet eclipse with soft sound halos
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "icon-variants"
OUT.mkdir(parents=True, exist_ok=True)
S = 2048
FONT_CN = r"C:\Windows\Fonts\msyh.ttc"
FONT_CN_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_SERIF = r"C:\Windows\Fonts\georgiai.ttf"

# Violet palette
V_BG_A = (33, 16, 66)
V_BG_B = (7, 3, 15)
V_DEEP = (45, 22, 106)
V_MID = (112, 68, 232)
V_LILAC = (177, 151, 255)
V_LAV = (216, 197, 255)
V_WHITE = (246, 240, 255)
V_MAGENTA = (181, 99, 232)


# --------------------------------------------------------------------------
# shared helpers
# --------------------------------------------------------------------------
def gradient_img(size, c1, c2, diagonal=True, horizontal=0.4):
    w, h = size
    ys, xs = np.mgrid[0:h, 0:w]
    if diagonal:
        t = np.clip(xs / (w - 1) * horizontal + ys / (h - 1) * (1 - horizontal), 0, 1)
    else:
        t = xs / (w - 1)
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    for i in range(3):
        arr[:, :, i] = (c1[i] + (c2[i] - c1[i]) * t).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def radial_glow(size, color, center, radius, strength):
    w, h = size
    ys, xs = np.mgrid[0:h, 0:w]
    cx, cy = center[0] * w, center[1] * h
    dist = np.sqrt(((xs - cx) / (radius * w)) ** 2 + ((ys - cy) / (radius * h)) ** 2)
    a = np.clip(1 - dist, 0, 1) ** 2 * strength
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[:, :, 0] = color[0]
    arr[:, :, 1] = color[1]
    arr[:, :, 2] = color[2]
    arr[:, :, 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def make_bg():
    img = gradient_img((S, S), V_BG_A, V_BG_B)
    img = Image.alpha_composite(img, radial_glow((S, S), V_MID, (0.46, 0.38), 0.6, 0.42))
    img = Image.alpha_composite(img, radial_glow((S, S), V_MAGENTA, (0.86, 0.84), 0.5, 0.22))
    img = Image.alpha_composite(img, radial_glow((S, S), V_LILAC, (0.1, 0.9), 0.4, 0.13))
    arr = np.array(img).astype(np.int16)
    rng = np.random.default_rng(7)
    noise = rng.integers(-4, 5, size=arr.shape[:2], dtype=np.int16)
    arr[:, :, :3] = np.clip(arr[:, :, :3] + noise[:, :, None], 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def rounded(img, radius=0.225, full_bleed=False, bg=True):
    if full_bleed:
        return img.convert("RGB")
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S, S), radius=int(S * radius), fill=255)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def blurred_mask(mask, radius):
    return mask.filter(ImageFilter.GaussianBlur(radius))


def mask_scaled(mask, alpha):
    return mask.point(lambda v: int(v * alpha / 255))


def add_glow(img, mask, color, blur, alpha=120):
    m = mask_scaled(blurred_mask(mask, blur), alpha)
    layer = Image.new("RGBA", (S, S), color + (255,))
    return Image.alpha_composite(img, Image.composite(layer, Image.new("RGBA", (S, S), (0, 0, 0, 0)), m))


def paste_gradient(img, mask, c1, c2, alpha=255, blur=0, horizontal=0.4, diagonal=True):
    m = mask.filter(ImageFilter.GaussianBlur(blur)) if blur else mask
    m = mask_scaled(m, alpha)
    grad = gradient_img((S, S), c1, c2, diagonal=diagonal, horizontal=horizontal)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    layer.paste(grad, (0, 0), m)
    return Image.alpha_composite(img, layer)


def bezier(p0, p1, p2, p3, n=180):
    out = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 3 * p0[0] + 3 * (1 - t) ** 2 * t * p1[0] + 3 * (1 - t) * t * t * p2[0] + t ** 3 * p3[0]
        y = (1 - t) ** 3 * p0[1] + 3 * (1 - t) ** 2 * t * p1[1] + 3 * (1 - t) * t * t * p2[1] + t ** 3 * p3[1]
        out.append((x, y))
    return out


def ribbon_mask(points, width_func, offset=0.0):
    """Build a filled ribbon mask (points in 0..1 coordinates)."""
    n = len(points)
    top, bottom = [], []
    for i, (x, y) in enumerate(points):
        x0, y0 = points[max(0, i - 1)]
        x1, y1 = points[min(n - 1, i + 1)]
        dx, dy = x1 - x0, y1 - y0
        length = (dx * dx + dy * dy) ** 0.5 or 1e-9
        nx, ny = -dy / length, dx / length
        # make the normal point towards the upper/right side consistently
        if ny > 0:
            nx, ny = -nx, -ny
        t = i / (n - 1)
        w = width_func(t)
        cx = x + nx * offset
        cy = y + ny * offset
        top.append(((cx - nx * w) * S, (cy - ny * w) * S))
        bottom.append(((cx + nx * w) * S, (cy + ny * w) * S))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).polygon(top + list(reversed(bottom)), fill=255)
    return mask


def ellipse_mask(cx, cy, rx, ry, rotation_deg=0):
    # draw an axis-aligned ellipse then rotate around the centre
    mask = Image.new("L", (S, S), 0)
    x0, y0 = (cx - rx) * S, (cy - ry) * S
    x1, y1 = (cx + rx) * S, (cy + ry) * S
    if rotation_deg == 0:
        ImageDraw.Draw(mask).ellipse((x0, y0, x1, y1), fill=255)
        return mask
    tmp = Image.new("L", (S, S), 0)
    ImageDraw.Draw(tmp).ellipse((x0, y0, x1, y1), fill=255)
    return tmp.rotate(rotation_deg, resample=Image.BICUBIC, center=(cx * S, cy * S))


def petal_mask(cx, cy, length, width, angle, steps=110):
    a = math.radians(angle)
    top, bottom = [], []
    for i in range(steps + 1):
        t = i / steps
        half = width * math.sin(math.pi * t) ** 0.78
        x = t * length
        top.append(((cx + x * math.cos(a) - half * math.sin(a)) * S, (cy + x * math.sin(a) + half * math.cos(a)) * S))
        bottom.append(((cx + x * math.cos(a) + half * math.sin(a)) * S, (cy + x * math.sin(a) - half * math.cos(a)) * S))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).polygon(top + list(reversed(bottom)), fill=255)
    return mask


# --------------------------------------------------------------------------
# V1 Violet Hush — silk whisper ribbon
# --------------------------------------------------------------------------
def v1():
    img = make_bg()
    pts = []
    n = 240
    for i in range(n):
        t = i / (n - 1)
        x = 0.085 + 0.83 * t
        y = 0.55 - 0.22 * (t - 0.5) + 0.12 * math.sin(t * math.tau * 0.86 + 0.55) + 0.035 * math.sin(t * math.tau * 1.7)
        pts.append((x, y))

    def taper(base, p=0.56):
        return lambda t: base * (math.sin(math.pi * min(1, max(0, t))) ** p)

    # Soft violet aura behind the ribbon.
    aura_mask = ribbon_mask(pts, taper(0.17))
    img = add_glow(img, aura_mask, (114, 64, 255), 80, 150)
    img = add_glow(img, ribbon_mask(pts, taper(0.075)), (173, 143, 255), 22, 100)

    # Secondary echo ribbon drifting just below.
    echo_pts = [(x, y + 0.13) for x, y in pts]
    img = paste_gradient(img, ribbon_mask(echo_pts, taper(0.015)), (108, 72, 224), (215, 196, 255), alpha=140, blur=4)

    # Main silk body, with a cool violet-to-lilac sheen.
    mask = ribbon_mask(pts, taper(0.092))
    img = paste_gradient(img, mask, (42, 19, 112), (102, 58, 226), alpha=255, blur=0, horizontal=0.5)
    # Brighter inner body.
    img = paste_gradient(img, ribbon_mask(pts, taper(0.060)), (94, 50, 224), (213, 190, 255), alpha=235, blur=1, horizontal=0.55)
    # Specular ridge on the upper edge.
    ridge = ribbon_mask(pts, taper(0.020), offset=0.040)
    img = paste_gradient(img, ridge, (203, 180, 255), (255, 252, 255), alpha=185, blur=3, horizontal=0.6)
    # A darker fold for a silky 3D read.
    fold = ribbon_mask(pts, taper(0.013), offset=-0.062)
    img = paste_gradient(img, fold, (26, 11, 74), (65, 32, 150), alpha=150, blur=0)

    # Tiny glints of light, like dust in a whisper.
    rng = np.random.default_rng(31)
    draw = ImageDraw.Draw(img, "RGBA")
    for _ in range(18):
        t = rng.uniform(0.08, 0.92)
        x = (0.085 + 0.83 * t) * S + rng.normal(0, 0.01 * S)
        y = (0.55 - 0.22 * (t - 0.5) + 0.12 * math.sin(t * math.tau * 0.86 + 0.55)) * S + rng.normal(0, 0.075 * S)
        r = rng.uniform(1.2, 4.0)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=V_WHITE + (rng.integers(100, 200),))

    # Soft star near the top right, a little out of focus.
    star = radial_glow((S, S), V_WHITE, (0.83, 0.25), 0.05, 0.55)
    img = Image.alpha_composite(img, star)
    return rounded(img)


# --------------------------------------------------------------------------
# V2 Violet Mist — a soft nebula / breath
# --------------------------------------------------------------------------
def v2():
    img = make_bg()
    cloud = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    rng = np.random.default_rng(41)
    # Interlocking arcs of soft blobs form a slow, breathing spiral.
    for arc_i, (rad, start, end, col) in enumerate([
        (0.235, 200, 500, (120, 70, 240)),
        (0.165, 25, 300, (184, 150, 255)),
        (0.30, 55, 210, (91, 50, 205)),
        (0.11, 120, 420, (215, 190, 255)),
    ]):
        for k in range(26):
            t = k / 25
            ang = math.radians(start + (end - start) * t)
            cx = 0.5 + math.cos(ang) * rad + rng.normal(0, 0.025)
            cy = 0.51 + math.sin(ang) * rad * 0.82 + rng.normal(0, 0.025)
            rr = rng.uniform(0.055, 0.125) * (0.7 + 0.5 * math.sin(math.pi * t))
            blob = radial_glow((S, S), col, (cx, cy), rr, rng.uniform(0.35, 0.65))
            cloud = Image.alpha_composite(cloud, blob)
    cloud = cloud.filter(ImageFilter.GaussianBlur(26))
    img = Image.alpha_composite(img, cloud)

    # Bright, soft central wisp.
    for center, radius, color, strength in [
        ((0.5, 0.5), 0.17, V_LAV, 0.6), ((0.47, 0.46), 0.08, V_WHITE, 0.55), ((0.57, 0.56), 0.12, V_LILAC, 0.35),
    ]:
        img = Image.alpha_composite(img, radial_glow((S, S), color, center, radius, strength))

    # A few pin-sharp stars for the "tingle" sparkle.
    draw = ImageDraw.Draw(img, "RGBA")
    for _ in range(36):
        x, y = rng.uniform(0.12, 0.88) * S, rng.uniform(0.12, 0.88) * S
        # keep stars near the cloud rather than the corners
        if ((x / S - 0.5) ** 2 + (y / S - 0.51) ** 2) > 0.34 ** 2:
            continue
        r = rng.uniform(1.0, 3.6)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=V_WHITE + (rng.integers(90, 190),))

    # A subtle flowing line inside the mist.
    pts = bezier((0.22, 0.69), (0.38, 0.35), (0.58, 0.7), (0.79, 0.32))
    line_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(line_layer).line([(x * S, y * S) for x, y in pts], fill=V_LAV + (120,), width=5, joint="curve")
    line_layer = line_layer.filter(ImageFilter.GaussianBlur(2))
    img = Image.alpha_composite(img, line_layer)
    return rounded(img)


# --------------------------------------------------------------------------
# V3 Violet Bloom — translucent, glowing petals
# --------------------------------------------------------------------------
def v3():
    img = make_bg()
    img = Image.alpha_composite(img, radial_glow((S, S), V_LILAC, (0.5, 0.5), 0.38, 0.4))
    # Back petals, darker and larger.
    for ang in (24, 144, 264):
        mask = petal_mask(0.5, 0.5, 0.39, 0.115, ang)
        img = add_glow(img, mask, (100, 58, 225), 42, 110)
        img = paste_gradient(img, mask, (41, 19, 108), (110, 63, 232), alpha=220, blur=5, horizontal=0.6)
    # Front petals, lit from the centre.
    for ang, c1, c2 in ((84, (108, 62, 228), (223, 204, 255)),
                        (204, (90, 48, 210), (198, 172, 255)),
                        (324, (120, 73, 237), (235, 220, 255))):
        mask = petal_mask(0.5, 0.5, 0.365, 0.118, ang)
        img = add_glow(img, mask, (188, 157, 255), 18, 80)
        img = paste_gradient(img, mask, c1, c2, alpha=238, blur=2, horizontal=0.7)
        # bright central fold
        ridge = petal_mask(0.5, 0.5, 0.31, 0.024, ang)
        img = paste_gradient(img, ridge, (233, 220, 255), (255, 253, 255), alpha=190, blur=5, horizontal=0.8)
    # Glowing core.
    img = Image.alpha_composite(img, radial_glow((S, S), V_WHITE, (0.5, 0.5), 0.135, 0.75))
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer, "RGBA")
    d.ellipse(((0.5 - 0.062) * S, (0.5 - 0.062) * S, (0.5 + 0.062) * S, (0.5 + 0.062) * S), fill=V_LAV + (255,))
    d.ellipse(((0.5 - 0.030) * S, (0.5 - 0.030) * S, (0.5 + 0.030) * S, (0.5 + 0.030) * S), fill=V_WHITE + (255,))
    img = Image.alpha_composite(img, layer.filter(ImageFilter.GaussianBlur(2)))
    # Tingle specks drifting in the gaps.
    rng = np.random.default_rng(88)
    draw = ImageDraw.Draw(img, "RGBA")
    for ang in range(0, 360, 60):
        a = math.radians(ang + 30)
        for rr, r in ((0.43, 3.5), (0.46, 2.4)):
            x = (0.5 + math.cos(a) * rr) * S + rng.normal(0, 4)
            y = (0.5 + math.sin(a) * rr) * S + rng.normal(0, 4)
            draw.ellipse((x - r, y - r, x + r, y + r), fill=V_LAV + (rng.integers(130, 210),))
    return rounded(img)


# --------------------------------------------------------------------------
# V4 Violet Halo — a quiet eclipse and sound halos
# --------------------------------------------------------------------------
def v4():
    img = make_bg()
    img = Image.alpha_composite(img, radial_glow((S, S), V_MID, (0.5, 0.5), 0.52, 0.35))
    cx, cy = 0.5, 0.505

    # Broken halo rings, fading outwards.
    def ring_mask(radius, width, arcs):
        layer = Image.new("L", (S, S), 0)
        d = ImageDraw.Draw(layer)
        for start, end in arcs:
            box = ((cx - radius) * S, (cy - radius) * S, (cx + radius) * S, (cy + radius) * S)
            d.arc(box, start=start, end=end, fill=255, width=int(width * S))
        return layer

    halo1 = ring_mask(0.392, 0.032, [(190, 372), (382, 470)])
    img = add_glow(img, halo1, (144, 100, 255), 18, 120)
    img = paste_gradient(img, halo1, (97, 58, 224), (243, 233, 255), alpha=238, blur=1, horizontal=0.6)

    halo2 = ring_mask(0.458, 0.018, [(200, 340), (350, 420), (438, 495)])
    img = add_glow(img, halo2, (144, 100, 255), 12, 80)
    img = paste_gradient(img, halo2, (86, 49, 204), (217, 200, 255), alpha=185, blur=1, horizontal=0.55)

    # Eclipse disc, dark with a lit crescent rim.
    disc = ellipse_mask(cx, cy, 0.265, 0.265)
    img = add_glow(img, disc, (84, 44, 199), 42, 120)
    # Deep violet body with a soft top-left light.
    body = gradient_img((S, S), (30, 13, 78), (10, 5, 26), diagonal=True, horizontal=0.3)
    body_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    body_layer.paste(body, (0, 0), disc)
    img = Image.alpha_composite(img, body_layer)

    # Crescent rim: white-lilac on the upper-left.
    rim_outer = ellipse_mask(cx - 0.006, cy - 0.006, 0.266, 0.266)
    rim_inner = ellipse_mask(cx + 0.020, cy + 0.020, 0.262, 0.262)
    crescent = ImageChops.subtract(rim_outer, rim_inner)
    crescent = crescent.filter(ImageFilter.GaussianBlur(1.5))
    grad = gradient_img((S, S), (112, 75, 240), (255, 252, 255), horizontal=0.35, diagonal=True)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    layer.paste(grad, (0, 0), crescent)
    img = Image.alpha_composite(img, layer)
    img = add_glow(img, crescent, (191, 162, 255), 9, 130)

    # A small glowing point at the dark core, like a quiet ember.
    img = Image.alpha_composite(img, radial_glow((S, S), V_LILAC, (0.485, 0.60), 0.10, 0.35))
    draw = ImageDraw.Draw(img, "RGBA")
    for x, y, r, a in ((0.71, 0.29, 4.5, 190), (0.28, 0.76, 3.0, 150), (0.79, 0.69, 2.5, 140)):
        draw.ellipse(((x - r / S) * S, (y - r / S) * S, (x + r / S) * S, (y + r / S) * S), fill=V_WHITE + (a,))
    return rounded(img)


def main():
    variants = [
        ("1", "紫绸低语", "一道丝绸般的紫色声带，从暗处轻轻流过", v1),
        ("2", "紫雾呼吸", "像耳边的呼吸与低语，散成一团柔光", v2),
        ("3", "紫罗兰绽放", "通透的紫色花瓣，层层打开酥麻感", v3),
        ("4", "夜蚀光环", "安静的月蚀，周围荡开柔和的声晕", v4),
    ]
    previews = {}
    for key, name, desc, fn in variants:
        art = fn()
        art.resize((1024, 1024), Image.LANCZOS).save(OUT / f"violet-{key}-1024.png")
        art.resize((512, 512), Image.LANCZOS).save(OUT / f"violet-{key}.png")
        art.resize((256, 256), Image.LANCZOS).save(OUT / f"violet-{key}-256.png")
        previews[key] = art

    sheet_w, sheet_h = 1040, 1560
    sheet = Image.new("RGB", (sheet_w, sheet_h), (15, 9, 24))
    sd = ImageDraw.Draw(sheet)
    f_head = ImageFont.truetype(FONT_CN_BOLD, 36)
    f_sub = ImageFont.truetype(FONT_CN, 20)
    f_title = ImageFont.truetype(FONT_CN_BOLD, 29)
    f_desc = ImageFont.truetype(FONT_CN, 20)
    f_key = ImageFont.truetype(FONT_SERIF, 30)
    sd.text((44, 34), "MimiPlay · 紫罗兰图标方案", font=f_head, fill=(242, 235, 255))
    sd.text((46, 88), "无文字 · 无耳机/耳朵等具象图标 · 原创紫罗兰暗色", font=f_sub, fill=(160, 144, 190))
    cell_w, cell_h = 464, 640
    left, top = 44, 140
    for idx, (key, name, desc, _) in enumerate(variants):
        col, row = idx % 2, idx // 2
        x = left + col * (cell_w + 24)
        y = top + row * (cell_h + 16)
        sd.rounded_rectangle((x, y, x + cell_w, y + cell_h), radius=26, fill=(24, 15, 40), outline=(65, 48, 94), width=2)
        icon = previews[key].resize((380, 380), Image.LANCZOS)
        sheet.paste(icon, (x + (cell_w - 380) // 2, y + 24), icon)
        sd.text((x + 28, y + 438), key, font=f_key, fill=(184, 155, 255))
        sd.text((x + 66, y + 436), name, font=f_title, fill=(242, 235, 255))
        sd.text((x + 28, y + 484), desc, font=f_desc, fill=(160, 144, 190))
        small = previews[key].resize((56, 56), Image.LANCZOS)
        sheet.paste(small, (x + cell_w - 92, y + 424), small)
        small2 = previews[key].resize((34, 34), Image.LANCZOS)
        sheet.paste(small2, (x + cell_w - 132, y + 438), small2)
    sd.text((46, sheet_h - 66), "我推荐 1「紫绸低语」：声带/耳语的意象明确，缩小后也最干净。", font=f_sub, fill=(188, 164, 216))
    sheet.save(OUT / "sheet-violet.jpg", "JPEG", quality=92, optimize=True)
    print("violet variants written", OUT)


if __name__ == "__main__":
    main()
