"""Generate a small, fully synthetic demo library used for tests and screenshots.

The audio is soft generated tones/noise, the covers are generated graphics and the
subtitle text is original. Nothing here is copyrighted third-party material.
"""
from pathlib import Path
import subprocess
import sys
import math
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "samples"
AUDIO = SAMPLES / "audio"
SUBS = SAMPLES / "subtitles"
COVERS = SAMPLES / "covers"
for p in (AUDIO, SUBS, COVERS):
    p.mkdir(parents=True, exist_ok=True)

FFMPEG = r"C:\ffmpeg\bin\ffmpeg.exe"
FFPROBE = r"C:\ffmpeg\bin\ffprobe.exe"
FONT_CN = r"C:\Windows\Fonts\msyh.ttc"
FONT_CN_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_SERIF = r"C:\Windows\Fonts\georgia.ttf"
FONT_SERIF_I = r"C:\Windows\Fonts\georgiai.ttf"

DURATION = 40.0
STARTS = [0.0, 5.5, 11.0, 16.5, 22.0, 27.5, 33.0]

TRACKS = [
    {
        "title": "星夜的呢喃", "cv": "夜澜", "tags": ["助眠", "治愈", "轻语"],
        "album": "声笺 · 夜色篇", "format": "lrc", "subname": "星夜的呢喃.lrc",
        "palette": ("#071126", "#15294f", "#58c8e8"), "music": "sine:174,261.6",
        "lines": [
            "夜很静，风把云吹成了柔软的被子。",
            "把今天的疲惫，轻轻放在枕边吧。",
            "听见了吗？远处的星星正在打盹。",
            "让呼吸慢下来，跟着夜色一起起伏。",
            "明天的事，就交给明天的阳光。",
            "今晚，只管安心睡去。",
            "晚安，好梦。",
        ],
    },
    {
        "title": "雨后的耳语", "cv": "夜澜", "tags": ["治愈", "白噪音"],
        "album": "声笺 · 夜色篇", "format": "vtt", "subname": "雨后的耳语.zh.vtt",
        "palette": ("#05141d", "#0e2b3a", "#63d2d0"), "music": "noise:pink,1100",
        "lines": [
            "雨停之后，窗台上的光变得很轻。",
            "“你听，屋檐下还有最后一滴水。”",
            "我把声音放低，像怕惊动了空气。",
            "泥土和青草的味道，慢慢漫进来。",
            "如果今天很累，就在这里停一会儿。",
            "不用急着说话，我陪你听一会儿雨。",
            "雨会停，人的心情也会。",
        ],
        "voice": "叙述者",
    },
    {
        "title": "午后书房", "cv": "青禾", "tags": ["陪伴", "学习"],
        "album": "声笺 · 日常篇", "format": "lrc", "subname": "午后书房.lrc",
        "palette": ("#0b1221", "#1d2747", "#8f9de4"), "music": "sine:220,330",
        "lines": [
            "午后的光落在书页上，灰尘也变得很慢。",
            "翻页的声音，是今天最安静的节拍。",
            "写累了，就抬头看看窗外的树影。",
            "不用一次记住太多，慢慢来就好。",
            "我在旁边，陪你把这页读完。",
            "等风把云推远，我们再休息。",
            "专注一会儿，也温柔一会儿。",
        ],
    },
    {
        "title": "月下散步", "cv": "青禾", "tags": ["助眠", "陪伴"],
        "album": "声笺 · 日常篇", "format": "vtt", "subname": "月下散步.vtt",
        "palette": ("#0d1024", "#231f45", "#a6a0ec"), "music": "sine:196,293.7",
        "lines": [
            "月亮升起来了，路边的影子被拉得很长。",
            "晚风有一点凉，记得把手放进外套口袋。",
            "我们沿着小路慢慢走，不赶时间。",
            "树叶沙沙响，像是在和夜色说悄悄话。",
            "你看，远处的灯一盏一盏亮起来了。",
            "有些心事，走着走着就轻了。",
            "回家以后，记得喝一杯温水。",
        ],
        "voice": "轻声",
    },
    {
        "title": "清晨电台", "cv": "阿澈", "tags": ["日常", "治愈"],
        "album": "声笺 · 日常篇", "format": "lrc", "subname": "清晨电台.lrc",
        "palette": ("#081521", "#133047", "#75c9e8"), "music": "sine:261.6,392",
        "lines": [
            "早上好，这里是只为你一个人开播的清晨电台。",
            "窗外的天刚亮，城市还在伸懒腰。",
            "先别急着看消息，给自己倒一杯温水。",
            "今天不一定事事顺利，但你可以慢慢开始。",
            "出门的时候，替我带上一小束风。",
            "愿你在今天的某个时刻，忽然觉得开心。",
            "我们晚一点，再在声音里见面。",
        ],
    },
    {
        "title": "深夜列车", "cv": "阿澈", "tags": ["助眠", "环境音"],
        "album": "声笺 · 夜色篇", "format": "vtt", "subname": "深夜列车.vtt",
        "palette": ("#07101e", "#172a45", "#7ab3e3"), "music": "mix:brown,900,130.8",
        "lines": [
            "列车穿过夜色，车轮在铁轨上轻轻打拍子。",
            "车厢的灯暗了下来，只剩下窗外流动的星点。",
            "把耳机戴好，靠窗坐稳。",
            "每一站都会过去，你不需要一直醒着。",
            "广播的声音很远了，像隔着一层雾。",
            "如果困了，就闭上眼睛吧。",
            "到站之前，我会替你看着路。",
        ],
        "voice": "广播",
    },
    {
        "title": "海边的信", "cv": "知夏", "tags": ["陪伴", "治愈"],
        "album": "声笺 · 远方篇", "format": "lrc", "subname": "海边的信.zh.lrc",
        "palette": ("#071521", "#132c42", "#e3cbb8"), "music": "sine:146.8,220",
        "lines": [
            "海浪把一封信送到岸边，又轻轻收了回去。",
            "信上写着：今天也辛苦你了。",
            "风从很远的地方来，带着咸咸的潮气。",
            "把没说出口的话，交给海吧。",
            "你看，云散开的地方，有光落下来。",
            "无论今天怎样，海都会等你回来。",
            "下次见面，我们再一起听潮声。",
        ],
        "lines2": [
            "波が手紙を岸に運んで、そっと持ち帰った。",
            "手紙には「今日もお疲れさま」と書いてあった。",
            "風は遠くから来て、塩の匂いを運んでいた。",
            "言えなかった言葉は、海に預けよう。",
            "ほら、雲の切れ間から光が降りている。",
            "今日がどんな日でも、海は待っている。",
            "また会えたら、一緒に波の音を聞こう。",
        ],
    },
    {
        "title": "雨后森林", "cv": "知夏", "tags": ["白噪音", "环境音"],
        "album": "声笺 · 远方篇", "format": None, "subname": None,
        "palette": ("#06171a", "#112f33", "#6fd6c0"), "music": "noise:pink,1800",
        "lines": [],
    },
]


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def linear_gradient(size, c1, c2):
    w, h = size
    ys, xs = np.mgrid[0:h, 0:w]
    t = np.clip(xs / (w - 1) * 0.35 + ys / (h - 1) * 0.65, 0, 1)
    a = np.array(c1, dtype=float)
    b = np.array(c2, dtype=float)
    arr = np.zeros((h, w, 3), dtype=np.uint8)
    for i in range(3):
        arr[:, :, i] = (a[i] + (b[i] - a[i]) * t).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def leaf_points(cx, cy, length, width, angle, steps=22):
    """A pointed, curved leaf around (cx, cy), rotated by angle degrees."""
    upper = []
    lower = []
    for i in range(steps + 1):
        t = i / steps
        half = width * (math.sin(math.pi * t) ** 0.8)
        x = (t - 0.5) * length
        upper.append((x, -half))
        lower.append((x, half))
    pts = upper + list(reversed(lower))
    a = math.radians(angle)
    ca, sa = math.cos(a), math.sin(a)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]


def paint_foliage(size, index, base_accent):
    rng = random.Random(7301 + index * 97)
    cyan = hex_rgb("#43b8e6")
    sky = hex_rgb("#7ccbea")
    peri = hex_rgb("#929fdf")
    teal = hex_rgb("#3cc2ba")
    cream = hex_rgb("#efd2c0")
    accent = base_accent
    colors = [cyan, teal, peri, sky, accent, peri, cyan, cream]

    # Soft out-of-focus watercolor blooms.
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow, "RGBA")
    for _ in range(14):
        x = rng.randint(-80, size + 80)
        y = rng.randint(-90, int(size * 0.72))
        r = rng.randint(70, 190)
        col = rng.choice(colors)
        gd.ellipse((x - r, y - r, x + r, y + r), fill=col + (rng.randint(22, 46),))
    glow = glow.filter(ImageFilter.GaussianBlur(68))
    img = Image.alpha_composite(Image.new("RGBA", (size, size), (0, 0, 0, 0)), glow)

    # Leaves: denser at the top and right, leaving the bottom-left for the title.
    crisp = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(crisp, "RGBA")
    for i in range(46):
        if i < 28:
            cx = rng.randint(-30, size + 30)
            cy = rng.randint(-50, int(size * 0.58))
        else:
            cx = rng.randint(int(size * 0.46), size + 50)
            cy = rng.randint(int(size * 0.45), int(size * 0.9))
        length = rng.randint(62, 185)
        width = rng.randint(24, 62)
        angle = rng.randint(-180, 180)
        col = rng.choice(colors)
        alpha = rng.randint(46, 122)
        d.polygon(leaf_points(cx, cy, length, width, angle), fill=col + (alpha,))
        # A thin, lighter midrib gives the leaves the watercolor-ink feeling.
        a = math.radians(angle)
        dx, dy = math.cos(a) * length * 0.42, math.sin(a) * length * 0.42
        rib = (min(255, col[0] + 28), min(255, col[1] + 28), min(255, col[2] + 24), min(210, alpha + 35))
        d.line((cx - dx, cy - dy, cx + dx, cy + dy), fill=rib, width=2)
    crisp = crisp.filter(ImageFilter.GaussianBlur(0.55))

    # Tiny drifting pale dots, like dust in water.
    dots = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dots, "RGBA")
    for _ in range(38):
        x = rng.randint(0, size)
        y = rng.randint(0, int(size * 0.78))
        r = rng.choice([1, 1, 1, 2])
        dd.ellipse((x - r, y - r, x + r, y + r), fill=(236, 242, 255, rng.randint(55, 150)))
    return img, crisp, dots


_ART_BASE = None


def get_art_base(size=640):
    global _ART_BASE
    if _ART_BASE is None:
        from make_icon_variants_violet import v4, make_bg
        full = Image.alpha_composite(make_bg(), v4()).convert("RGB")
        _ART_BASE = full.resize((1024, 1024), Image.LANCZOS)
    return _ART_BASE.resize((size, size), Image.LANCZOS).convert("RGBA")


def make_cover(track, index, out):
    size = 640
    img = get_art_base(size)
    # A soft per-track violet tint in one corner keeps the covers related but distinct.
    from make_icon_variants_violet import radial_glow
    corners = [(0.14, 0.16), (0.86, 0.18), (0.14, 0.84), (0.86, 0.84)]
    tints = [(116, 72, 255), (171, 118, 255), (215, 140, 235), (124, 104, 255)]
    c = corners[index % len(corners)]
    img = Image.alpha_composite(img, radial_glow((size, size), tints[index % len(tints)], c, 0.55, 0.2))

    # Darken the lower half so the title and tags read cleanly.
    ys = np.linspace(0, 1, size)[:, None]
    scrim_a = np.clip((ys - 0.28) / 0.72, 0, 1) ** 1.35 * 225
    scrim = np.zeros((size, size, 4), dtype=np.uint8)
    scrim[:, :, 0:3] = np.array([10, 5, 22], dtype=np.uint8)
    scrim[:, :, 3] = scrim_a.astype(np.uint8)
    img = Image.alpha_composite(img, Image.fromarray(scrim, "RGBA"))

    draw = ImageDraw.Draw(img, "RGBA")
    f_small = ImageFont.truetype(FONT_SERIF_I, 20)
    f_index = ImageFont.truetype(FONT_SERIF, 24)
    f_title = ImageFont.truetype(FONT_CN_BOLD, 60)
    f_cv = ImageFont.truetype(FONT_CN, 25)
    f_tag = ImageFont.truetype(FONT_CN, 18)
    cream = (243, 235, 255)
    lilac = (205, 184, 255)
    accent = (184, 155, 255)

    draw.text((42, 34), "MIMI  ·  ASMR", font=f_small, fill=cream + (225,))
    draw.text((size - 42, 34), f"{index:02d}", font=f_index, fill=accent + (240,), anchor="ra")

    title = track["title"]
    lines = [title[:5], title[5:]] if len(title) > 5 else [title]
    y = size - 205 - (len(lines) - 1) * 72
    for line in lines:
        draw.text((40, y), line, font=f_title, fill=cream + (250,), stroke_width=1, stroke_fill=(8, 4, 20, 90))
        y += 72

    draw.text((44, size - 106), f"CV  {track['cv']}", font=f_cv, fill=lilac + (250,))

    x = 44
    for tag in track["tags"][:3]:
        label = f"# {tag}"
        w = draw.textlength(label, font=f_tag) + 24
        draw.rounded_rectangle((x, size - 66, x + w, size - 34), radius=16, fill=(20, 11, 40, 160), outline=accent + (130,), width=1)
        draw.text((x + 12, size - 62), label, font=f_tag, fill=cream + (238,))
        x += w + 8

    img = img.convert("RGB")
    img.save(out, "JPEG", quality=91, optimize=True)


def lrc_text(track, include_meta=True):
    out = []
    if include_meta:
        out += [f"[ti:{track['title']}]", f"[ar:{track['cv']}]"]
    for i, start in enumerate(STARTS):
        mm = int(start // 60)
        ss = start - mm * 60
        stamp = f"[{mm:02d}:{ss:05.2f}]"
        line = track["lines"][i]
        if track.get("lines2"):
            out.append(stamp + line)
            out.append(stamp + track["lines2"][i])
        else:
            out.append(stamp + line)
    return "\n".join(out) + "\n"


def vtt_ts(sec):
    ms = int(round(sec * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def vtt_text(track):
    out = ["WEBVTT", "", f"NOTE {track['title']} · 声笺示例字幕", ""]
    voice = track.get("voice")
    for i, start in enumerate(STARTS):
        end = start + 5.0
        out.append(str(i + 1))
        out.append(f"{vtt_ts(start)} --> {vtt_ts(end)}")
        line = track["lines"][i]
        if voice and i == 0:
            line = f"<v 讲述者>{line}</v>"
        if i == 3:
            line = f"<i>{line}</i>"
        out.append(line)
        out.append("")
    return "\n".join(out)


def make_audio(track, cover):
    mp3 = AUDIO / f"{track['title']}.mp3"
    kind = track["music"]
    inputs = []
    if kind.startswith("sine:"):
        freqs = kind.split(":", 1)[1].split(",")
        for f in freqs:
            inputs += ["-f", "lavfi", "-i", f"sine=frequency={f}:duration={DURATION}"]
        graph = f"[0:a][1:a]amix=inputs=2:normalize=0,volume=0.12"
    elif kind.startswith("noise:"):
        _, rest = kind.split(":", 1)
        colour, cutoff = rest.split(",")
        inputs += ["-f", "lavfi", "-i", f"anoisesrc=color={colour}:duration={DURATION}:amplitude=0.075"]
        graph = f"[0:a]lowpass=f={cutoff},volume=0.85"
    elif kind.startswith("mix:"):
        _, rest = kind.split(":", 1)
        colour, cutoff, freq = rest.split(",")
        inputs += ["-f", "lavfi", "-i", f"anoisesrc=color={colour}:duration={DURATION}:amplitude=0.07"]
        inputs += ["-f", "lavfi", "-i", f"sine=frequency={freq}:duration={DURATION}"]
        graph = (
            f"[0:a]lowpass=f={cutoff},volume=0.85[n];"
            f"[n][1:a]amix=inputs=2:normalize=0,volume=0.85"
        )
    else:
        raise ValueError(kind)
    cover_index = inputs.count("-i")
    graph += f",tremolo=f=0.11:d=0.22,afade=t=in:st=0:d=2.5,afade=t=out:st={DURATION - 2.5}:d=2.5[a]"

    args = [
        FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
        *inputs,
        "-i", str(cover),
        "-filter_complex", graph,
        "-map", "[a]", "-map", f"{cover_index}:v",
        "-c:a", "libmp3lame", "-b:a", "64k", "-ar", "44100", "-ac", "1",
        "-id3v2_version", "3", "-write_id3v1", "1",
        "-metadata", f"title={track['title']}",
        "-metadata", f"artist={track['cv']}",
        "-metadata", f"album={track['album']}",
        "-metadata", "genre=" + ";".join(track["tags"]),
        "-metadata", f"track={TRACKS.index(track) + 1}/{len(TRACKS)}",
        "-metadata", "date=2026",
        "-metadata", "comment=声笺示例：合成音频，仅用于播放器演示。",
        "-c:v", "copy",
        "-metadata:s:v", "title=Album cover",
        "-metadata:s:v", "comment=Cover (front)",
        str(mp3),
    ]
    subprocess.run(args, check=True)
    return mp3


def main():
    for i, track in enumerate(TRACKS, 1):
        cover = COVERS / f"{track['title']}.jpg"
        make_cover(track, i, cover)
        mp3 = make_audio(track, cover)
        if track["format"] == "lrc":
            (SUBS / track["subname"]).write_text(lrc_text(track), encoding="utf-8")
        elif track["format"] == "vtt":
            (SUBS / track["subname"]).write_text(vtt_text(track), encoding="utf-8", newline="\n")
        print(f"[{i:02d}] {mp3.name} ({mp3.stat().st_size // 1024} KB) / subtitle={track['format'] or '-'}")
    print("samples written")


if __name__ == "__main__":
    main()
