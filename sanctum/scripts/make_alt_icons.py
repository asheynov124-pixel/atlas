"""Sanctum alternate app icons (disguise mode).

Writes three 1024x1024 full-bleed PNG alternate app icon sets plus small in-app preview image sets for all
four icons, straight into the app's asset catalog:

    Sanctum/Resources/Assets.xcassets/<Name>.appiconset/{Contents.json, icon.png}      (Calculator, Notes, Compass)
    Sanctum/Resources/Assets.xcassets/IconPreview<Name>.imageset/{Contents.json, preview.png}   (all four)

Names: Classic (the real AppIcon; preview only, the primary icon is AppIcon itself), Calculator, Notes, Compass. The three disguises are generic
drawings (a desk calculator with orange operator keys, a spiral notepad with a yellow header, a graphite
compass dial); none copies an Apple icon. Everything is drawn at 2x and downsampled for clean edges.

Usage: python3 scripts/make_alt_icons.py   (needs Pillow)
"""
import json
import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "Sanctum", "Resources", "Assets.xcassets")
CLASSIC_SRC = os.path.join(ROOT, "Sanctum", "Resources", "Assets.xcassets", "AppIcon.appiconset", "AppIcon.png")

S = 2048          # working canvas
FINAL = 1024      # delivered icon size
PREVIEW = 360     # in-app preview size


# ---------------------------------------------------------------- helpers

def vertical_gradient(size, top, bottom):
    w, h = size
    mask = Image.linear_gradient("L").resize((w, h))
    return Image.composite(Image.new("RGB", size, bottom), Image.new("RGB", size, top), mask)


def radial_glow(base, center, radius, color, strength, blur):
    mask = Image.new("L", base.size, 0)
    cx, cy = center
    ImageDraw.Draw(mask).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=strength)
    mask = mask.filter(ImageFilter.GaussianBlur(blur))
    return Image.composite(Image.new("RGB", base.size, color), base, mask)


def drop_shadow(base, shape_mask, offset=(0, 40), blur=60, opacity=0.55):
    shadow = ImageChops.offset(shape_mask, *offset).filter(ImageFilter.GaussianBlur(blur))
    shadow = shadow.point(lambda p: int(p * opacity))
    return Image.composite(Image.new("RGB", base.size, (0, 0, 0)), base, shadow)


def rounded_mask(size, box, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(box, radius=radius, fill=255)
    return mask


def fill_with(base, mask, fill):
    """Paints `fill` (an RGB colour or an RGB image the size of base) through `mask`."""
    layer = fill if isinstance(fill, Image.Image) else Image.new("RGB", base.size, fill)
    return Image.composite(layer, base, mask)


def gradient_in_box(size, box, top, bottom):
    x0, y0, x1, y1 = [int(v) for v in box]
    grad = vertical_gradient((max(1, x1 - x0), max(1, y1 - y0)), top, bottom)
    canvas = Image.new("RGB", size, bottom)
    canvas.paste(grad, (x0, y0))
    return canvas


# Seven-segment digits for the calculator display (no font files needed).
SEGMENTS = {
    "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
    "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg",
}


def draw_seven_segment(draw, digit, x, y, w, h, t, color):
    """Digit box top-left (x, y), width w, height h, stroke thickness t."""
    half = h / 2
    segs = {
        "a": (x + t * 0.6, y, x + w - t * 0.6, y + t),
        "g": (x + t * 0.6, y + half - t / 2, x + w - t * 0.6, y + half + t / 2),
        "d": (x + t * 0.6, y + h - t, x + w - t * 0.6, y + h),
        "f": (x, y + t * 0.6, x + t, y + half - t * 0.2),
        "b": (x + w - t, y + t * 0.6, x + w, y + half - t * 0.2),
        "e": (x, y + half + t * 0.2, x + t, y + h - t * 0.6),
        "c": (x + w - t, y + half + t * 0.2, x + w, y + h - t * 0.6),
    }
    for name in SEGMENTS[digit]:
        draw.rounded_rectangle(segs[name], radius=t / 2, fill=color)


# ---------------------------------------------------------------- Calculator

def calculator():
    img = vertical_gradient((S, S), (46, 47, 53), (14, 14, 17))
    img = radial_glow(img, (S * 0.5, S * 0.18), 900, (70, 70, 78), 90, 320)

    # Device body
    body = (300, 210, S - 300, S - 210)
    body_mask = rounded_mask((S, S), body, 170)
    img = drop_shadow(img, body_mask, offset=(0, 46), blur=70, opacity=0.6)
    img = fill_with(img, body_mask, gradient_in_box((S, S), body, (66, 67, 74), (38, 38, 43)))
    # Bevel highlight along the top edge of the body
    rim = rounded_mask((S, S), body, 170)
    inner = rounded_mask((S, S), (body[0] + 10, body[1] + 12, body[2] - 10, body[3] - 6), 160)
    img = fill_with(img, ImageChops.subtract(rim, inner).point(lambda p: int(p * 0.35)), (140, 140, 150))

    draw = ImageDraw.Draw(img)

    # Display
    disp = (body[0] + 110, body[1] + 120, body[2] - 110, body[1] + 470)
    draw.rounded_rectangle(disp, radius=70, fill=(16, 18, 19))
    glare = rounded_mask((S, S), (disp[0] + 14, disp[1] + 14, disp[2] - 14, disp[1] + 120), 60)
    img = fill_with(img, glare.point(lambda p: int(p * 0.06)), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    digits = "318"
    dw, dh, gap, t = 150, 230, 44, 34
    total = len(digits) * dw + (len(digits) - 1) * gap
    x = disp[2] - 90 - total
    y = (disp[1] + disp[3]) / 2 - dh / 2
    for ch in digits:
        draw_seven_segment(draw, ch, x, y, dw, dh, t, (236, 238, 232))
        x += dw + gap

    # Keypad: 4 x 4, operator column in orange
    pad_top = disp[3] + 110
    pad_bottom = body[3] - 110
    pad_left, pad_right = body[0] + 110, body[2] - 110
    cols, rows = 4, 4
    kgap = 52
    kw = (pad_right - pad_left - (cols - 1) * kgap) / cols
    kh = (pad_bottom - pad_top - (rows - 1) * kgap) / rows
    orange_top, orange_bottom = (255, 168, 64), (236, 120, 24)
    for r in range(rows):
        for c in range(cols):
            x0 = pad_left + c * (kw + kgap)
            y0 = pad_top + r * (kh + kgap)
            box = (x0, y0, x0 + kw, y0 + kh)
            mask = rounded_mask((S, S), box, 58)
            if c == cols - 1:
                fill = gradient_in_box((S, S), box, orange_top, orange_bottom)
            elif r == 0:
                fill = gradient_in_box((S, S), box, (150, 150, 158), (118, 118, 126))
            else:
                fill = gradient_in_box((S, S), box, (92, 92, 100), (70, 70, 77))
            img = fill_with(img, mask, fill)
    draw = ImageDraw.Draw(img)

    # Operator glyphs (white): ÷ × − + from the top, then the bottom key reads "=" instead of "+"
    white = (255, 255, 255)
    lw = 26
    for r, op in enumerate(["div", "mul", "minus", "equals"]):
        x0 = pad_left + (cols - 1) * (kw + kgap)
        y0 = pad_top + r * (kh + kgap)
        cx, cy = x0 + kw / 2, y0 + kh / 2
        arm = min(kw, kh) * 0.23
        if op == "minus":
            draw.rounded_rectangle((cx - arm, cy - lw / 2, cx + arm, cy + lw / 2), radius=lw / 2, fill=white)
        elif op == "equals":
            for dy in (-arm * 0.42, arm * 0.42):
                draw.rounded_rectangle((cx - arm, cy + dy - lw / 2, cx + arm, cy + dy + lw / 2), radius=lw / 2, fill=white)
        elif op == "div":
            draw.rounded_rectangle((cx - arm * 0.9, cy - lw / 2, cx + arm * 0.9, cy + lw / 2), radius=lw / 2, fill=white)
            d = lw * 0.62
            for dy in (-arm * 0.78, arm * 0.78):
                draw.ellipse((cx - d, cy + dy - d, cx + d, cy + dy + d), fill=white)
        elif op == "mul":
            a = arm * 0.78
            draw.line((cx - a, cy - a, cx + a, cy + a), fill=white, width=lw)
            draw.line((cx - a, cy + a, cx + a, cy - a), fill=white, width=lw)
            for px, py in ((cx - a, cy - a), (cx + a, cy + a), (cx - a, cy + a), (cx + a, cy - a)):
                draw.ellipse((px - lw / 2, py - lw / 2, px + lw / 2, py + lw / 2), fill=white)

    # Small dots on the number keys so they read as keys, not tiles
    for r in range(1, rows):
        for c in range(cols - 1):
            x0 = pad_left + c * (kw + kgap)
            y0 = pad_top + r * (kh + kgap)
            cx, cy, d = x0 + kw / 2, y0 + kh / 2, 14
            draw.ellipse((cx - d, cy - d, cx + d, cy + d), fill=(150, 150, 158))
    return img


# ---------------------------------------------------------------- Notes

def notes():
    img = vertical_gradient((S, S), (250, 236, 204), (232, 196, 132))
    img = radial_glow(img, (S * 0.3, S * 0.2), 900, (255, 248, 230), 140, 360)

    # The pad is drawn upright on its own layer, then tilted.
    pw, ph = 1260, 1540
    pad = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pad)
    radius = 90
    pd.rounded_rectangle((0, 0, pw, ph), radius=radius, fill=(255, 253, 246, 255))
    header_h = 330
    header = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    hd = ImageDraw.Draw(header)
    hd.rounded_rectangle((0, 0, pw, ph), radius=radius, fill=(246, 196, 66, 255))
    header_mask = Image.new("L", (pw, ph), 0)
    ImageDraw.Draw(header_mask).rectangle((0, 0, pw, header_h), fill=255)
    rounded = Image.new("L", (pw, ph), 0)
    ImageDraw.Draw(rounded).rounded_rectangle((0, 0, pw, ph), radius=radius, fill=255)
    pad.paste(header, (0, 0), ImageChops.multiply(header_mask, rounded))
    pd = ImageDraw.Draw(pad)
    # Header shading line
    pd.rectangle((0, header_h - 14, pw, header_h), fill=(214, 160, 40, 255))
    # Ruled lines and a margin
    line_color = (178, 196, 222, 255)
    y = header_h + 150
    while y < ph - 90:
        pd.rounded_rectangle((70, y - 6, pw - 70, y + 6), radius=6, fill=line_color)
        y += 150
    pd.rectangle((230, header_h + 30, 242, ph - 60), fill=(232, 120, 112, 255))
    # A couple of handwritten-looking strokes (abstract, no text)
    ink = (92, 98, 120, 255)
    for row, length in ((1, 0.62), (2, 0.48), (3, 0.7)):
        yy = header_h + 150 * row - 46
        x0 = 290
        x1 = x0 + (pw - 360) * length
        pts = []
        steps = 40
        for i in range(steps + 1):
            t = i / steps
            px = x0 + (x1 - x0) * t
            py = yy + math.sin(t * math.pi * 7 + row) * 9
            pts.append((px, py))
        pd.line(pts, fill=ink, width=18, joint="curve")

    # Spiral binding rings across the header top
    rings = 7
    for i in range(rings):
        cx = 170 + i * (pw - 340) / (rings - 1)
        pd.ellipse((cx - 34, 70, cx + 34, 138), fill=(150, 110, 30, 255))
        pd.rounded_rectangle((cx - 16, -60, cx + 16, 120), radius=16, fill=(70, 72, 80, 255))
        pd.rounded_rectangle((cx - 8, -60, cx + 4, 112), radius=6, fill=(150, 152, 162, 255))

    angle = -7
    tilted = pad.rotate(angle, resample=Image.BICUBIC, expand=True)
    ox = (S - tilted.width) // 2
    oy = (S - tilted.height) // 2 + 40
    alpha = tilted.split()[3]
    shadow_mask = Image.new("L", (S, S), 0)
    shadow_mask.paste(alpha, (ox, oy))
    img = drop_shadow(img, shadow_mask, offset=(18, 46), blur=60, opacity=0.35)
    img.paste(tilted.convert("RGB"), (ox, oy), alpha)

    # A pencil resting across the corner
    pencil = Image.new("RGBA", (1500, 150), (0, 0, 0, 0))
    pc = ImageDraw.Draw(pencil)
    pc.rounded_rectangle((180, 20, 1400, 130), radius=20, fill=(52, 120, 108, 255))
    pc.rectangle((180, 20, 1400, 52), fill=(74, 150, 136, 255))
    pc.rectangle((1330, 20, 1400, 130), fill=(196, 196, 200, 255))
    pc.rounded_rectangle((1390, 20, 1490, 130), radius=30, fill=(232, 140, 150, 255))
    pc.polygon([(180, 20), (180, 130), (20, 75)], fill=(238, 206, 160, 255))
    pc.polygon([(70, 58), (70, 92), (20, 75)], fill=(60, 60, 66, 255))
    pencil = pencil.rotate(32, resample=Image.BICUBIC, expand=True)
    px, py = S - pencil.width - 150, S - pencil.height - 120
    pa = pencil.split()[3]
    pm = Image.new("L", (S, S), 0)
    pm.paste(pa, (px, py))
    img = drop_shadow(img, pm, offset=(10, 26), blur=30, opacity=0.35)
    img.paste(pencil.convert("RGB"), (px, py), pa)
    return img


# ---------------------------------------------------------------- Compass

def compass():
    C = S / 2
    img = vertical_gradient((S, S), (58, 61, 67), (20, 21, 24))
    img = radial_glow(img, (C, C * 0.8), 1000, (78, 82, 90), 110, 380)

    R_outer, R_bezel, R_face = 820, 760, 690
    disk = Image.new("L", (S, S), 0)
    ImageDraw.Draw(disk).ellipse((C - R_outer, C - R_outer, C + R_outer, C + R_outer), fill=255)
    img = drop_shadow(img, disk, offset=(0, 50), blur=80, opacity=0.6)

    # Bezel: champagne-to-bronze ring
    img = fill_with(img, disk, gradient_in_box((S, S), (C - R_outer, C - R_outer, C + R_outer, C + R_outer),
                                               (236, 214, 170), (122, 96, 62)))
    bezel_in = Image.new("L", (S, S), 0)
    ImageDraw.Draw(bezel_in).ellipse((C - R_bezel, C - R_bezel, C + R_bezel, C + R_bezel), fill=255)
    img = fill_with(img, bezel_in, gradient_in_box((S, S), (C - R_bezel, C - R_bezel, C + R_bezel, C + R_bezel),
                                                   (96, 80, 58), (200, 176, 132)))
    face = Image.new("L", (S, S), 0)
    ImageDraw.Draw(face).ellipse((C - R_face, C - R_face, C + R_face, C + R_face), fill=255)
    img = fill_with(img, face, gradient_in_box((S, S), (C - R_face, C - R_face, C + R_face, C + R_face),
                                               (44, 47, 53), (26, 28, 32)))
    draw = ImageDraw.Draw(img)

    # Ticks every 5 degrees, longer every 30, champagne triangles at the cardinals
    for deg in range(0, 360, 5):
        a = math.radians(deg - 90)
        long_tick = deg % 30 == 0
        r0 = R_face - (120 if long_tick else 70)
        r1 = R_face - 30
        width = 16 if long_tick else 8
        color = (226, 228, 232) if long_tick else (150, 154, 162)
        draw.line((C + r0 * math.cos(a), C + r0 * math.sin(a), C + r1 * math.cos(a), C + r1 * math.sin(a)),
                  fill=color, width=width)
    for deg in (0, 90, 180, 270):
        a = math.radians(deg - 90)
        tip = R_face - 150
        base = R_face - 260
        half = math.radians(5 if deg == 0 else 3.5)
        pts = [
            (C + tip * math.cos(a), C + tip * math.sin(a)),
            (C + base * math.cos(a - half), C + base * math.sin(a - half)),
            (C + base * math.cos(a + half), C + base * math.sin(a + half)),
        ]
        draw.polygon(pts, fill=(231, 200, 149) if deg == 0 else (120, 124, 132))

    # Inner ring
    ri = 300
    draw.ellipse((C - ri, C - ri, C + ri, C + ri), outline=(70, 74, 82), width=10)

    # Needle: copper north, silver south, rotated for life
    rot = math.radians(38)
    length, half_w = 560, 70

    def pt(along, across):
        x = across * math.cos(rot) - (-along) * math.sin(rot)
        y = across * math.sin(rot) + (-along) * math.cos(rot)
        return (C + x, C + y)

    needle_shadow = Image.new("L", (S, S), 0)
    ImageDraw.Draw(needle_shadow).polygon([pt(length, 0), pt(0, half_w), pt(-length, 0), pt(0, -half_w)], fill=255)
    img = drop_shadow(img, needle_shadow, offset=(14, 26), blur=24, opacity=0.5)
    draw = ImageDraw.Draw(img)
    draw.polygon([pt(length, 0), pt(0, half_w), pt(0, 0)], fill=(232, 104, 72))
    draw.polygon([pt(length, 0), pt(0, -half_w), pt(0, 0)], fill=(196, 74, 50))
    draw.polygon([pt(-length, 0), pt(0, half_w), pt(0, 0)], fill=(226, 230, 236))
    draw.polygon([pt(-length, 0), pt(0, -half_w), pt(0, 0)], fill=(170, 176, 186))
    cap = 62
    draw.ellipse((C - cap, C - cap, C + cap, C + cap), fill=(231, 200, 149))
    draw.ellipse((C - cap * 0.45, C - cap * 0.45, C + cap * 0.45, C + cap * 0.45), fill=(150, 120, 80))

    # Glass sheen over the face
    sheen = Image.new("L", (S, S), 0)
    ImageDraw.Draw(sheen).ellipse((C - R_face * 0.9, C - R_face * 0.98, C + R_face * 0.6, C - R_face * 0.05), fill=26)
    sheen = ImageChops.multiply(sheen.filter(ImageFilter.GaussianBlur(60)), face)
    img = Image.composite(Image.new("RGB", (S, S), (255, 255, 255)), img, sheen)
    return img


# ---------------------------------------------------------------- output

def write_icon_set(name, image, app_icon=True):
    final = image.convert("RGB").resize((FINAL, FINAL), Image.LANCZOS)
    if app_icon:
        folder = os.path.join(OUT, f"{name}.appiconset")
        os.makedirs(folder, exist_ok=True)
        final.save(os.path.join(folder, "icon.png"), optimize=True)
        contents = {
            "images": [{"filename": "icon.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"}],
            "info": {"author": "xcode", "version": 1},
        }
        with open(os.path.join(folder, "Contents.json"), "w") as f:
            json.dump(contents, f, indent=2)
            f.write("\n")

    preview_folder = os.path.join(OUT, f"IconPreview{name}.imageset")
    os.makedirs(preview_folder, exist_ok=True)
    final.resize((PREVIEW, PREVIEW), Image.LANCZOS).save(os.path.join(preview_folder, "preview.png"), optimize=True)
    preview_contents = {
        "images": [{"filename": "preview.png", "idiom": "universal"}],
        "info": {"author": "xcode", "version": 1},
    }
    with open(os.path.join(preview_folder, "Contents.json"), "w") as f:
        json.dump(preview_contents, f, indent=2)
        f.write("\n")
    print(f"wrote {name}")


def main():
    if not os.path.isdir(OUT):
        sys.exit(f"missing {OUT}")
    if not os.path.exists(CLASSIC_SRC):
        sys.exit(f"missing {CLASSIC_SRC}")
    classic = Image.open(CLASSIC_SRC).convert("RGB")
    # Classic is the primary icon (AppIcon); only its in-app preview is generated.
    write_icon_set("Classic", classic, app_icon=False)
    write_icon_set("Calculator", calculator())
    write_icon_set("Notes", notes())
    write_icon_set("Compass", compass())


if __name__ == "__main__":
    main()
