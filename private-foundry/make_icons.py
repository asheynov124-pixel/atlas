"""Draw the Foundry's home-screen icons as genuine PNG files, with nothing but the standard library.

An anvil in gold, a glowing emerald ingot on it, three sparks, on obsidian #09090B. Shapes are
filled with an anti-aliased scanline rasterizer (16 sub-rows a pixel, exact horizontal coverage),
then written as 8-bit RGB PNG: signature, IHDR, one zlib IDAT, IEND. Opaque on purpose: iOS
paints transparent apple-touch-icon pixels black anyway.

  python3 make_icons.py          # write any icon that is missing
  python3 make_icons.py --force  # redraw all three
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ICON_DIR = HERE / "public" / "icons"
SIZES = {"apple-touch-icon.png": 180, "icon-192.png": 192, "icon-512.png": 512}

BG = (0x09, 0x09, 0x0B)
GOLD = (0xD6, 0x9A, 0x2E)
GOLD_LIGHT = (0xF3, 0xC6, 0x5F)
EMERALD = (0x10, 0xB9, 0x81)
EMERALD_LIGHT = (0x6E, 0xE7, 0xB7)

DY = 0.09  # nudge the whole mark down so it sits optically centred

ANVIL = [(0.13, 0.36), (0.22, 0.33), (0.30, 0.315), (0.82, 0.315), (0.82, 0.43), (0.72, 0.45),
         (0.63, 0.47), (0.63, 0.58), (0.73, 0.62), (0.78, 0.69), (0.32, 0.69), (0.37, 0.62),
         (0.47, 0.58), (0.47, 0.47), (0.38, 0.45), (0.30, 0.42), (0.22, 0.39)]
ANVIL_FACE = [(0.15, 0.355), (0.22, 0.33), (0.30, 0.315), (0.82, 0.315), (0.82, 0.335),
              (0.30, 0.335), (0.22, 0.348)]
INGOT = [(0.44, 0.255), (0.68, 0.255), (0.70, 0.315), (0.42, 0.315)]
INGOT_GLOW = [(0.45, 0.255), (0.67, 0.255), (0.672, 0.268), (0.448, 0.268)]


def _diamond(cx: float, cy: float, r: float) -> list[tuple[float, float]]:
    return [(cx, cy - r), (cx + r * 0.6, cy), (cx, cy + r), (cx - r * 0.6, cy)]


SHAPES = [
    (ANVIL, GOLD), (ANVIL_FACE, GOLD_LIGHT), (INGOT, EMERALD), (INGOT_GLOW, EMERALD_LIGHT),
    (_diamond(0.36, 0.19, 0.035), EMERALD), (_diamond(0.75, 0.16, 0.045), EMERALD_LIGHT),
    (_diamond(0.57, 0.11, 0.028), GOLD_LIGHT),
]


def _coverage(poly: list[tuple[float, float]], size: int, sub: int = 16) -> dict[int, float]:
    """Fraction of each pixel the polygon covers (even-odd rule)."""
    pts = [(x * size, (y + DY) * size) for x, y in poly]
    edges = list(zip(pts, pts[1:] + pts[:1]))
    ys = [p[1] for p in pts]
    cov: dict[int, float] = {}
    for py in range(max(0, int(min(ys))), min(size, int(max(ys)) + 1)):
        for k in range(sub):
            sy = py + (k + 0.5) / sub
            xs = sorted(x0 + (sy - y0) * (x1 - x0) / (y1 - y0)
                        for (x0, y0), (x1, y1) in edges if (y0 <= sy < y1) or (y1 <= sy < y0))
            for a, b in zip(xs[::2], xs[1::2]):
                a, b = max(a, 0.0), min(b, float(size))
                for px in range(int(a), min(size, int(b) + 1)):
                    w = min(b, px + 1) - max(a, px)
                    if w > 0:
                        idx = py * size + px
                        cov[idx] = cov.get(idx, 0.0) + w / sub
    return cov


def render(size: int) -> bytearray:
    pix = bytearray(BG * (size * size))
    for poly, color in SHAPES:
        for idx, c in _coverage(poly, size).items():
            c = min(c, 1.0)
            o = idx * 3
            for ch in range(3):
                pix[o + ch] = round(pix[o + ch] * (1 - c) + color[ch] * c)
    return pix


def encode_png(size: int, pix: bytearray) -> bytes:
    stride = size * 3
    raw = b"".join(b"\x00" + bytes(pix[y * stride:(y + 1) * stride]) for y in range(size))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8-bit, truecolor RGB
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def ensure(force: bool = False) -> list[Path]:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    written = []
    for name, size in SIZES.items():
        path = ICON_DIR / name
        if force or not path.exists() or path.read_bytes()[:8] != b"\x89PNG\r\n\x1a\n":
            path.write_bytes(encode_png(size, render(size)))
            written.append(path)
    return written


if __name__ == "__main__":
    for p in ensure(force="--force" in sys.argv):
        print(f"wrote {p.relative_to(HERE)}")
