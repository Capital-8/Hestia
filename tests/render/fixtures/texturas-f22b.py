"""Gera as texturas de entrega da F2.2b (xadrez para o piso e tijolo para a parede).

Uso: python3 tests/render/fixtures/texturas-f22b.py [pasta-de-saida]
Padrão: tests/render/out/f22b/textures/. Só biblioteca padrão (zlib, struct, random); PNG RGB 8 bits.
"""
import random
import struct
import sys
import zlib
from pathlib import Path


def png_rgb(width, height, pixels):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + bytes(pixels[y * width * 3:(y + 1) * width * 3]) for y in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def xadrez(size=128, cells=8):
    cell = size // cells
    light, dark = (206, 176, 128), (120, 86, 52)
    pixels = []
    for y in range(size):
        for x in range(size):
            pixels.extend(light if ((x // cell) + (y // cell)) % 2 == 0 else dark)
    return png_rgb(size, size, pixels)


def tijolo(width=128, height=128, brick_w=32, brick_h=16, mortar=2):
    rng = random.Random(7)  # semente fixa: mesmo arquivo a cada execução
    mortar_rgb = (196, 192, 186)
    tones = [(158, 72, 52), (141, 64, 46), (172, 88, 60)]
    shade = {}
    pixels = [0] * (width * height * 3)
    for row in range(height // brick_h):
        offset = (brick_w // 2) if row % 2 else 0
        for col in range(width // brick_w + 2):
            key = (row, col)
            shade[key] = rng.choice(tones)
    for y in range(height):
        row = y // brick_h
        yy = y % brick_h
        offset = (brick_w // 2) if row % 2 else 0
        for x in range(width):
            xx = (x + offset) % width
            col = (x + offset) // brick_w
            in_mortar = yy < mortar or (xx % brick_w) < mortar
            rgb = mortar_rgb if in_mortar else shade[(row, col)]
            i = (y * width + x) * 3
            pixels[i:i + 3] = list(rgb)
    return png_rgb(width, height, pixels)


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "out" / "f22b" / "textures"
    out.mkdir(parents=True, exist_ok=True)
    (out / "xadrez.png").write_bytes(xadrez())
    (out / "tijolo.png").write_bytes(tijolo())
    print(out / "xadrez.png")
    print(out / "tijolo.png")


if __name__ == "__main__":
    main()
