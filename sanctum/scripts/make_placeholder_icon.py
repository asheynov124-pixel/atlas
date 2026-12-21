# Placeholder icon: obsidian field, champagne aperture ring. Replaced by the final icon later.
import math, sys
from PIL import Image, ImageDraw, ImageFilter
S = 1024
img = Image.new("RGB", (S, S), (9, 9, 11))
px = img.load()
for y in range(S):
    for x in range(S):
        d = math.hypot(x - S*0.5, y - S*0.38) / S
        v = max(0.0, 1.0 - d*1.6)
        px[x, y] = (int(9 + 30*v), int(9 + 26*v), int(11 + 22*v))
ring = Image.new("L", (S, S), 0)
d = ImageDraw.Draw(ring)
d.ellipse((262, 262, 762, 762), outline=255, width=34)
for i in range(6):
    a = math.radians(i*60 + 15)
    x0, y0 = 512 + 230*math.cos(a), 512 + 230*math.sin(a)
    x1, y1 = 512 + 120*math.cos(a + math.radians(70)), 512 + 120*math.sin(a + math.radians(70))
    d.line((x0, y0, x1, y1), fill=255, width=22)
glow = ring.filter(ImageFilter.GaussianBlur(28))
gold = Image.new("RGB", (S, S), (231, 200, 149))
img = Image.composite(gold, img, glow.point(lambda p: int(p*0.35)))
img = Image.composite(gold, img, ring)
img.save(sys.argv[1])
