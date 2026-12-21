"""Sanctum app icon: a classic six-blade champagne aperture on obsidian with a warm glowing opening.
Blade i is bounded by the extension of hexagon edge i to the rim, the rim arc, and edge i+1's line."""
import math, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 4096; C = S / 2
R, r = 1380, 520                      # rim radius, opening (hexagon circumradius)
TWIST = math.radians(12)

def ray_circle(p, d, R):
    # point p + t d (t>0) on circle |x - C| = R
    px, py = p[0] - C, p[1] - C
    b = px * d[0] + py * d[1]; cc = px * px + py * py - R * R
    t = -b + math.sqrt(b * b - cc)
    return (p[0] + t * d[0], p[1] + t * d[1])

V = [(C + r * math.cos(math.radians(60 * i) + TWIST), C + r * math.sin(math.radians(60 * i) + TWIST)) for i in range(6)]
P = []
for i in range(6):
    a, b = V[i], V[(i + 1) % 6]
    d = (b[0] - a[0], b[1] - a[1]); n = math.hypot(*d); d = (d[0] / n, d[1] / n)
    P.append(ray_circle(b, d, R))

# Background: obsidian with a faint warm lift
bg = Image.composite(Image.new("RGB", (S, S), (5, 5, 7)), Image.new("RGB", (S, S), (24, 22, 24)), Image.linear_gradient("L").resize((S, S)))
halo = Image.new("L", (S, S), 0); ImageDraw.Draw(halo).ellipse((C-1700, C-1700, C+1700, C+1700), fill=70)
bg = Image.composite(Image.new("RGB", (S, S), (70, 56, 38)), bg, halo.filter(ImageFilter.GaussianBlur(520)))

# Shadow under the whole aperture
disk = Image.new("L", (S, S), 0); ImageDraw.Draw(disk).ellipse((C-R, C-R, C+R, C+R), fill=255)
bg = Image.composite(Image.new("RGB", (S, S), (0, 0, 0)), bg, ImageChops.offset(disk.filter(ImageFilter.GaussianBlur(120)).point(lambda p: int(p * .7)), 0, 80))

blades = Image.new("RGB", (S, S)); bmask = Image.new("L", (S, S), 0)
dark, light = (122, 92, 54), (248, 228, 188)
for i in range(6):
    start = math.atan2(P[i][1] - C, P[i][0] - C)
    end = math.atan2(P[(i + 1) % 6][1] - C, P[(i + 1) % 6][0] - C)
    if end < start: end += 2 * math.pi
    arc = [(C + R * math.cos(start + (end - start) * k / 60), C + R * math.sin(start + (end - start) * k / 60)) for k in range(61)]
    poly = [V[(i + 1) % 6]] + arc
    m = Image.new("L", (S, S), 0); ImageDraw.Draw(m).polygon(poly, fill=255)
    mid = (start + end) / 2
    lit = 0.5 + 0.5 * math.cos(mid - math.radians(225))        # light from the top-left
    base = tuple(int(dark[k] + (light[k] - dark[k]) * (0.25 + 0.7 * lit)) for k in range(3))
    # subtle radial sheen within each blade
    sheen = Image.radial_gradient("L").resize((2 * R, 2 * R))
    sh = Image.new("L", (S, S), 0); sh.paste(sheen, (int(C - R), int(C - R)))
    fill = Image.composite(Image.new("RGB", (S, S), tuple(max(0, v - 38) for v in base)), Image.new("RGB", (S, S), base), sh)
    blades = Image.composite(fill, blades, m); bmask = ImageChops.lighter(bmask, m)

# Seams between blades
seams = Image.new("L", (S, S), 0); sd = ImageDraw.Draw(seams)
for i in range(6):
    sd.line([V[i], V[(i + 1) % 6], P[i]], fill=255, width=22)
blades = Image.composite(Image.new("RGB", (S, S), (34, 26, 18)), blades, seams)

# Opening: warm glow
hexm = Image.new("L", (S, S), 0); ImageDraw.Draw(hexm).polygon(V, fill=255)
core = Image.new("L", (S, S), 0); ImageDraw.Draw(core).ellipse((C-r*.9, C-r*.9, C+r*.9, C+r*.9), fill=255)
core = core.filter(ImageFilter.GaussianBlur(180))
openfill = Image.composite(Image.new("RGB", (S, S), (255, 214, 150)), Image.new("RGB", (S, S), (52, 30, 14)), core)
bg = Image.composite(blades, bg, ImageChops.subtract(bmask, hexm))
bg = Image.composite(openfill, bg, hexm)

# Rim
ring = Image.new("L", (S, S), 0); ImageDraw.Draw(ring).ellipse((C-R-50, C-R-50, C+R+50, C+R+50), outline=255, width=70)
bg = Image.composite(Image.new("RGB", (S, S), (226, 194, 142)), bg, ring)
hl = Image.new("L", (S, S), 0); ImageDraw.Draw(hl).arc((C-R-50, C-R-50, C+R+50, C+R+50), 190, 260, fill=255, width=70)
bg = Image.composite(Image.new("RGB", (S, S), (255, 245, 222)), bg, hl.filter(ImageFilter.GaussianBlur(30)))

bg.resize((1024, 1024), Image.LANCZOS).save(sys.argv[1])
