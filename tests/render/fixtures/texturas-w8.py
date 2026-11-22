"""Gera as fixtures autorais da W8 (texturas de ponta a ponta do app).

Uso: python3 tests/render/fixtures/texturas-w8.py [pasta-de-saida]
Padrão: tests/render/fixtures/w8/projeto/textures/

Só biblioteca padrão para PNG, JPEG baseline e catálogo. O JPEG baseline é escrito por um
codificador mínimo 4:4:4 (DCT direta, tabelas do Anexo K) para a fixture não depender de nenhum
ativo de terceiros. Se o Pillow estiver instalado, também grava a variante *progressiva* (o teste
do decoder usa o arquivo commitado; o script continua reprodutível sem Pillow para o resto).

Saída:
  tijolo-256.png                 parede de tijolo (autorais, semente fixa)
  xadrez-256.jpg                 piso xadrez vermelho/azul 8x8 (entrega visual)
  xadrez-2x2-256.jpg             checker 2x2 vermelho/azul (teste de GPU)
  xadrez-2x2-256-progressivo.jpg variante progressiva (só com Pillow)
  vermelho-2x2.jpg               JPEG 2x2 vermelho uniforme (teste do decoder)
  cinza-2x2.jpg                  JPEG 2x2 cinza uniforme (teste do decoder)
  catalogo.json                  catálogo falso local (mesma forma do bucket)
"""
import json
import math
import random
import struct
import sys
import zlib
from pathlib import Path

# ── PNG ──────────────────────────────────────────────────────────────────────


def png_rgb(width, height, pixels):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + bytes(pixels[y * width * 3:(y + 1) * width * 3]) for y in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def tijolo(width=256, height=256, brick_w=64, brick_h=32, mortar=3):
    rng = random.Random(20261122)  # semente fixa: mesmo arquivo a cada execução
    mortar_rgb = (198, 193, 186)
    tones = [(158, 72, 52), (141, 64, 46), (172, 88, 60), (150, 78, 58)]
    shade = {}
    for row in range(height // brick_h):
        for col in range(width // brick_w + 2):
            shade[(row, col)] = rng.choice(tones)
    pixels = [0] * (width * height * 3)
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


# ── JPEG baseline mínimo (Anexo K, 4:4:4, 8 bits) ────────────────────────────

ZIGZAG = [
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
    12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
    58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]

QUANT_LUMA = [
    16, 11, 10, 16, 24, 40, 51, 61,
    12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77,
    24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101,
    72, 92, 95, 98, 112, 100, 103, 99,
]

QUANT_CHROMA = [
    17, 18, 24, 47, 99, 99, 99, 99,
    18, 21, 26, 66, 99, 99, 99, 99,
    24, 26, 56, 99, 99, 99, 99, 99,
    47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99,
]

DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]
DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
DC_VALUES = list(range(12))
AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7D]
AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77]
AC_LUMA_VALUES = [
    0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
    0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xA1, 0x08, 0x23, 0x42, 0xB1, 0xC1, 0x15, 0x52, 0xD1, 0xF0,
    0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0A, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x25, 0x26, 0x27, 0x28,
    0x29, 0x2A, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3A, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
    0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
    0x6A, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7A, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
    0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3, 0xA4, 0xA5, 0xA6, 0xA7,
    0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6, 0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3, 0xC4, 0xC5,
    0xC6, 0xC7, 0xC8, 0xC9, 0xCA, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA, 0xE1, 0xE2,
    0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xF1, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8,
    0xF9, 0xFA,
]
AC_CHROMA_VALUES = [
    0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71,
    0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xA1, 0xB1, 0xC1, 0x09, 0x23, 0x33, 0x52, 0xF0,
    0x15, 0x62, 0x72, 0xD1, 0x0A, 0x16, 0x24, 0x34, 0xE1, 0x25, 0xF1, 0x17, 0x18, 0x19, 0x1A, 0x26,
    0x27, 0x28, 0x29, 0x2A, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3A, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
    0x49, 0x4A, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5A, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
    0x69, 0x6A, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7A, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
    0x88, 0x89, 0x8A, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9A, 0xA2, 0xA3, 0xA4, 0xA5,
    0xA6, 0xA7, 0xA8, 0xA9, 0xAA, 0xB2, 0xB3, 0xB4, 0xB5, 0xB6, 0xB7, 0xB8, 0xB9, 0xBA, 0xC2, 0xC3,
    0xC4, 0xC5, 0xC6, 0xC7, 0xC8, 0xC9, 0xCA, 0xD2, 0xD3, 0xD4, 0xD5, 0xD6, 0xD7, 0xD8, 0xD9, 0xDA,
    0xE2, 0xE3, 0xE4, 0xE5, 0xE6, 0xE7, 0xE8, 0xE9, 0xEA, 0xF2, 0xF3, 0xF4, 0xF5, 0xF6, 0xF7, 0xF8,
    0xF9, 0xFA,
]

COS = [[math.cos((2 * x + 1) * u * math.pi / 16.0) for x in range(8)] for u in range(8)]


def _huffman_table(bits, values):
    table = {}
    code = 0
    index = 0
    for length in range(1, 17):
        for _ in range(bits[length - 1]):
            table[values[index]] = (code, length)
            code += 1
            index += 1
        code <<= 1
    return table


DC_LUMA = _huffman_table(DC_LUMA_BITS, DC_VALUES)
DC_CHROMA = _huffman_table(DC_CHROMA_BITS, DC_VALUES)
AC_LUMA = _huffman_table(AC_LUMA_BITS, AC_LUMA_VALUES)
AC_CHROMA = _huffman_table(AC_CHROMA_BITS, AC_CHROMA_VALUES)


def _scaled(table, quality):
    scale = 5000 // quality if quality < 50 else 200 - quality * 2
    return [max(1, min(255, (value * scale + 50) // 100)) for value in table]


class _Bits:
    def __init__(self):
        self.data = bytearray()
        self.acc = 0
        self.count = 0

    def write(self, code, length):
        self.acc = (self.acc << length) | code
        self.count += length
        while self.count >= 8:
            self.count -= 8
            byte = (self.acc >> self.count) & 0xFF
            self.data.append(byte)
            if byte == 0xFF:
                self.data.append(0x00)
        self.acc &= (1 << self.count) - 1

    def flush(self):
        if self.count:
            self.write((1 << (8 - self.count)) - 1, 8 - self.count)


def _category(value):
    return abs(value).bit_length()


def _amplitude(value):
    if value == 0:
        return 0, 0
    length = _category(value)
    return (value if value > 0 else value + (1 << length) - 1), length


def _dct(block):
    out = [0.0] * 64
    for v in range(8):
        for u in range(8):
            total = 0.0
            for y in range(8):
                for x in range(8):
                    total += block[y * 8 + x] * COS[u][x] * COS[v][y]
            cu = 1 / math.sqrt(2) if u == 0 else 1.0
            cv = 1 / math.sqrt(2) if v == 0 else 1.0
            out[v * 8 + u] = total * cu * cv / 4.0
    return out


def _encode_block(bits, block, quant, dc_table, ac_table, previous_dc):
    values = _dct(block)
    coeffs = [0] * 64
    for index in range(64):
        natural = ZIGZAG[index]
        coeffs[index] = int(round(values[natural] / quant[natural]))
    diff = coeffs[0] - previous_dc
    amplitude, length = _amplitude(diff)
    code, code_length = dc_table[length]
    bits.write(code, code_length)
    if length:
        bits.write(amplitude, length)
    run = 0
    for index in range(1, 64):
        value = coeffs[index]
        if value == 0:
            run += 1
            continue
        while run > 15:
            code, code_length = ac_table[0xF0]
            bits.write(code, code_length)
            run -= 16
        amplitude, length = _amplitude(value)
        code, code_length = ac_table[(run << 4) | length]
        bits.write(code, code_length)
        bits.write(amplitude, length)
        run = 0
    if run:
        code, code_length = ac_table[0x00]
        bits.write(code, code_length)
    return coeffs[0]


def _marker(code, payload):
    return bytes([0xFF, code]) + struct.pack(">H", len(payload) + 2) + payload


def jpeg_baseline(width, height, rgb, quality=95):
    """JPEG baseline 4:4:4 (sem subsampling) a partir de RGB planar."""
    quant_luma = _scaled(QUANT_LUMA, quality)
    quant_chroma = _scaled(QUANT_CHROMA, quality)
    planes = [[0.0] * (width * height) for _ in range(3)]
    for i in range(width * height):
        r, g, b = rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]
        planes[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128.0
        planes[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b
        planes[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b

    out = bytearray(b"\xFF\xD8")
    out += _marker(0xE0, b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00")
    out += _marker(0xDB, b"\x00" + bytes(quant_luma))
    out += _marker(0xDB, b"\x01" + bytes(quant_chroma))
    sof = struct.pack(">BHHB", 8, height, width, 3)
    sof += bytes([1, 0x11, 0]) + bytes([2, 0x11, 1]) + bytes([3, 0x11, 1])
    out += _marker(0xC0, sof)

    def dht(table_class, table_id, bits, values):
        return _marker(0xC4, bytes([(table_class << 4) | table_id]) + bytes(bits) + bytes(values))

    out += dht(0, 0, DC_LUMA_BITS, DC_VALUES)
    out += dht(1, 0, AC_LUMA_BITS, AC_LUMA_VALUES)
    out += dht(0, 1, DC_CHROMA_BITS, DC_VALUES)
    out += dht(1, 1, AC_CHROMA_BITS, AC_CHROMA_VALUES)
    out += _marker(0xDA, bytes([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]))

    bits = _Bits()
    dc_previous = [0, 0, 0]
    block = [0.0] * 64
    for by in range(0, height, 8):
        for bx in range(0, width, 8):
            for component in range(3):
                for y in range(8):
                    sy = min(by + y, height - 1)
                    for x in range(8):
                        sx = min(bx + x, width - 1)
                        block[y * 8 + x] = planes[component][sy * width + sx]
                luma = component == 0
                dc_previous[component] = _encode_block(
                    bits, block, quant_luma if luma else quant_chroma,
                    DC_LUMA if luma else DC_CHROMA,
                    AC_LUMA if luma else AC_CHROMA,
                    dc_previous[component],
                )
    bits.flush()
    out += bits.data
    out += b"\xFF\xD9"
    return bytes(out)


# ── padrões ──────────────────────────────────────────────────────────────────


def xadrez(size=256, cells=8, light=(214, 182, 132), dark=(122, 88, 54)):
    cell = size // cells
    pixels = []
    for y in range(size):
        for x in range(size):
            pixels.extend(light if ((x // cell) + (y // cell)) % 2 == 0 else dark)
    return pixels


def xadrez_2x2(size=256):
    pixels = []
    half = size // 2
    for y in range(size):
        for x in range(size):
            red = (x >= half) == (y >= half)  # TL vermelho, TR azul, BL azul, BR vermelho (igual ao PNG)
            pixels.extend((255, 0, 0) if red else (0, 0, 255))
    return pixels


def uniforme(size, rgb):
    return list(rgb) * (size * size)


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "w8" / "projeto" / "textures"
    out.mkdir(parents=True, exist_ok=True)

    tijolo_png = tijolo()
    (out / "tijolo-256.png").write_bytes(tijolo_png)

    xadrez_rgb = xadrez()
    xadrez_jpeg = jpeg_baseline(256, 256, xadrez_rgb, quality=95)
    (out / "xadrez-256.jpg").write_bytes(xadrez_jpeg)

    checker = xadrez_2x2()
    checker_jpeg = jpeg_baseline(256, 256, checker, quality=95)
    (out / "xadrez-2x2-256.jpg").write_bytes(checker_jpeg)

    (out / "vermelho-2x2.jpg").write_bytes(jpeg_baseline(2, 2, uniforme(2, (255, 0, 0)), quality=95))
    (out / "cinza-2x2.jpg").write_bytes(jpeg_baseline(2, 2, uniforme(2, (128, 128, 128)), quality=95))

    try:
        from PIL import Image  # opcional: só a variante progressiva
        Image.frombytes("RGB", (256, 256), bytes(checker)).save(out / "xadrez-2x2-256-progressivo.jpg", "JPEG", quality=95, subsampling=0, progressive=True)
    except Exception as error:  # pragma: no cover - depende do ambiente
        print(f"aviso: Pillow indisponível para a variante progressiva ({error})", file=sys.stderr)

    catalogo = {
        "versao": 1,
        "gerado": "2026-11-22T00:00:00.000Z",
        "itens": [
            {
                "id": "TijoloW8",
                "nome": "Tijolo W8",
                "categoria": "Tijolo",
                "bytes": len(tijolo_png),
                "mapas": {"cor": "textures/tijolo-256.png"},
                "hashes": {"cor": "etag-w8-tijolo"},
            },
            {
                "id": "XadrezW8",
                "nome": "Xadrez W8",
                "categoria": "Xadrez",
                "bytes": len(xadrez_jpeg),
                "mapas": {"cor": "textures/xadrez-256.jpg"},
                "hashes": {"cor": "etag-w8-xadrez"},
            },
        ],
    }
    (out.parent / "catalogo.json").write_text(json.dumps(catalogo, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    for path in sorted(out.iterdir()):
        print(path)
    print(out.parent / "catalogo.json")


if __name__ == "__main__":
    main()
