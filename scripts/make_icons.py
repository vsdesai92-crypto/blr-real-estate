#!/usr/bin/env python3
"""Generate the dashboard's icons (SVG favicon + PNG home-screen icons).

The mark is three tower blocks on a teal square. PNGs are full-bleed (phones
apply their own rounded mask) with the mark inside the central safe zone.
Uses only the Python standard library. Run: python3 scripts/make_icons.py
"""
from __future__ import annotations

import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "site" / "icons"
BG = (0x0F, 0x76, 0x6E)
FG = (0xFF, 0xFF, 0xFF)

# Shapes on a 64x64 grid: (x, y, w, h, colour)
TOWERS = [
    (14, 28, 11, 22, FG),   # left tower
    (27, 16, 12, 34, FG),   # tall middle tower
    (41, 24, 10, 26, FG),   # right tower
]
WINDOWS = [(x, y, 3, 3, BG) for x in (30, 34) for y in (20, 26, 32, 38)] + \
          [(x, y, 2, 3, BG) for x in (17, 21) for y in (32, 38)] + \
          [(x, y, 2, 3, BG) for x in (44, 47) for y in (28, 34, 40)]
GROUND = [(10, 50, 44, 3, FG)]
SHAPES = [(x, y - 3, w, h, c) for x, y, w, h, c in TOWERS + WINDOWS + GROUND]  # -3 centres the mark vertically


def svg() -> str:
    parts = [f'<rect width="64" height="64" rx="14" fill="#{bytes(BG).hex()}"/>']
    for x, y, w, h, c in SHAPES:
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{0.8 if c == FG else 0.4}" fill="#{bytes(c).hex()}"/>')
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' + "".join(parts) + "</svg>\n"


def png(size: int, scale_mark: float) -> bytes:
    """Rasterise with 4x4 supersampling; the 64-grid mark is scaled about the centre."""
    ss = 4
    unit = size / 64 * scale_mark
    off = (size - 64 * unit) / 2
    rects = [((off + x * unit), (off + y * unit), (off + (x + w) * unit), (off + (y + h) * unit), c) for x, y, w, h, c in SHAPES]
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            acc = [0, 0, 0]
            for sy in range(ss):
                fy = py + (sy + 0.5) / ss
                for sx in range(ss):
                    fx = px + (sx + 0.5) / ss
                    col = BG
                    for x0, y0, x1, y1, c in rects:
                        if x0 <= fx < x1 and y0 <= fy < y1:
                            col = c
                    acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]
            n = ss * ss
            row += bytes((acc[0] // n, acc[1] // n, acc[2] // n))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "icon.svg").write_text(svg())
    (OUT / "apple-touch-icon.png").write_bytes(png(180, 0.92))
    (OUT / "icon-192.png").write_bytes(png(192, 0.92))
    (OUT / "icon-512.png").write_bytes(png(512, 0.92))
    (OUT / "icon-maskable-512.png").write_bytes(png(512, 0.72))
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
