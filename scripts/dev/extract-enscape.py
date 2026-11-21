#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Extrai artefatos do instalador do Enscape para um diretório FORA do git.

Uso:
    python3 scripts/dev/extract-enscape.py <instalador.exe> <destino>

O que faz (formato descrito em docs/render/enscape-like/ANALISE-INSTALADOR.md e
SHADER-CODEC.md):

  1. Localiza o pacote `SolidHD` no PE (header: magic `SolidHD\\0`, versão 100,
     magic 0x20121111, N stripes; cada stripe = zlib) e descomprime para
     `<destino>/solid_full.bin` (1.248.843.103 bytes para a 4.21.0.1088).
  2. Faz o parse sequencial dos registros (`[616 B cabeçalho][size B payload]`,
     tag 0x63280020) e decodifica os shaders com o codec `payload = b"CR" +
     (byte + 0x0A)` para `<destino>/shaders/` (esperados: 430).
  3. Gera `strings/renderer.strings.txt` e `strings/settings-ascii.txt`
     (via `strings -n 5` nas DLLs do pacote, quando presentes).
  4. Grava `<destino>/MANIFEST.md` com contagens, tamanhos e hashes.

Este script não contém dados proprietários: só lê o instalador local e grava
os artefatos no destino. Nada daqui deve ser copiado para o repositório.
"""

from __future__ import annotations

import argparse
import hashlib
import mmap
import os
import struct
import subprocess
import sys
import time
import zlib

# --- Constantes do formato (ver SHADER-CODEC.md §1 e ANALISE-INSTALADOR.md §2) ---

SOLID_MAGIC = b"SolidHD\x00"
SOLID_VERSION = 100
SOLID_MAGIC2 = 0x20121111
REC_HEADER_LEN = 616
REC_TAG_FILE = b"\x20\x00\x28\x63"  # 0x63280020
REC_TAG_END = b"\x13\x00\x28\x63"  # 0x63280013 (terminador)

SHADER_EXTS = {".glsl", ".inl", ".rgen", ".rint", ".h"}
CODEC_PREFIX = b"CR"
DECODE_TABLE = bytes((i + 0x0A) & 0xFF for i in range(256))
PRINTABLE = frozenset(b"\t\n\r") | frozenset(range(0x20, 0x7F))

# Referências da 4.21.0.1088 (verificadas; divergência é reportada, não fatal
# para extrações de outras versões, mas é sinal de problema).
EXPECTED_PKG_SIZE = 1_248_843_103
EXPECTED_SHADERS = 430
EXPECTED_RECORDS = 2710
EXPECTED_INSTALLER_SHA256 = "df33960508e1c0d6e2b7255ec53eb5694b4ad867ffa8e038e877ef4b2e8fcfa6"

CHUNK = 1 << 24  # 16 MiB


def log(msg: str) -> None:
    print(f"[extract-enscape] {msg}", flush=True)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(CHUNK)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


# --- 1. Pacote Solid -------------------------------------------------------


def find_solid_header(mm: mmap.mmap) -> tuple[int, list[tuple[int, int, int, int]]]:
    """Acha o melhor cabeçalho SolidHD: (offset, [(unc_off, unc_size, comp_off, comp_size)]).

    O instalador contém o pacote principal e alguns blobs aninhados dentro de
    payloads; escolhe o candidato com a maior soma de tamanhos descomprimidos e
    valida que a tabela é consistente com o próprio arquivo.
    """
    size = len(mm)
    best: tuple[int, list[tuple[int, int, int, int]]] | None = None
    best_total = -1

    start = mm.find(SOLID_MAGIC)
    while start >= 0:
        if start + 20 <= size:
            ver, magic2, nstripes = struct.unpack_from("<III", mm, start + 8)
            if ver == SOLID_VERSION and magic2 == SOLID_MAGIC2 and 0 < nstripes < 4096:
                table_off = start + 20
                table_end = table_off + 32 * nstripes
                if table_end <= size:
                    entries = [
                        struct.unpack_from("<QQQQ", mm, table_off + 32 * i)
                        for i in range(nstripes)
                    ]
                    # consistência: o stripe 0 começa logo após a tabela e os
                    # offsets são monotônicos e cabem no arquivo.
                    if entries[0][2] == table_end - start and all(
                        entries[i][2] + entries[i][3] == entries[i + 1][2]
                        for i in range(nstripes - 1)
                    ):
                        total = sum(e[1] for e in entries)
                        if total > best_total and entries[-1][2] + entries[-1][3] <= size:
                            best_total = total
                            best = (start, entries)
        start = mm.find(SOLID_MAGIC, start + 1)

    if best is None:
        raise SystemExit("cabeçalho SolidHD não encontrado no instalador")
    return best


def decompress_solid(installer: str, dest_bin: str) -> str:
    """Descomprime as 8 stripes em dest_bin (escrita incremental, stripe a stripe)."""
    expected_size = EXPECTED_PKG_SIZE
    if os.path.exists(dest_bin) and os.path.getsize(dest_bin) == expected_size:
        log(f"solid_full.bin já existe com {expected_size} bytes — reutilizando")
        return dest_bin

    t0 = time.time()
    with open(installer, "rb") as f:
        mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            hdr_off, entries = find_solid_header(mm)
            n = len(entries)
            log(
                f"cabeçalho SolidHD em {hdr_off} — {n} stripes, "
                f"{sum(e[1] for e in entries)} bytes descomprimidos"
            )
            with open(dest_bin, "wb") as out:
                for i, (unc_off, unc_size, comp_off, comp_size) in enumerate(entries):
                    d = zlib.decompressobj()
                    consumed = 0
                    produced = 0
                    while not d.eof:
                        chunk = mm[comp_off + consumed : comp_off + consumed + CHUNK]
                        if not chunk:
                            raise SystemExit(f"stripe {i}: fim inesperado do arquivo")
                        data = d.decompress(chunk)
                        out.write(data)
                        produced += len(data)
                        consumed += len(chunk) - len(d.unused_data)
                    if produced != unc_size or consumed != comp_size:
                        raise SystemExit(
                            f"stripe {i}: esperado {unc_size}/{comp_size}, "
                            f"obtido {produced}/{consumed}"
                        )
                    log(
                        f"stripe {i + 1}/{n}: {unc_size} bytes em "
                        f"{time.time() - t0:.1f}s"
                    )
        finally:
            mm.close()

    got = os.path.getsize(dest_bin)
    if got != expected_size:
        os.remove(dest_bin)
        raise SystemExit(f"solid_full.bin tem {got} bytes, esperado {expected_size}")
    log(f"solid_full.bin pronto: {got} bytes em {time.time() - t0:.1f}s")
    return dest_bin


# --- 2. Registros e shaders -------------------------------------------------


def records(mm: mmap.mmap):
    """Parse sequencial dos registros (com ressincronização defensiva)."""
    size = len(mm)
    H = 0
    resyncs = 0
    while H + REC_HEADER_LEN <= size:
        if mm[H : H + 4] != REC_TAG_FILE:
            H2 = mm.find(REC_TAG_FILE, H)
            if H2 < 0:
                return resyncs
            resyncs += 1
            H = H2
            continue
        rec_size, = struct.unpack_from("<I", mm, H + 4)
        md5 = mm[H + 24 : H + 40]
        name = mm[H + 40 : H + 340].split(b"\x00")[0].decode("utf-8", "replace")
        yield H, rec_size, name, md5
        H += REC_HEADER_LEN + rec_size
    return resyncs


def decode_shader(payload: bytes) -> bytes:
    return payload[2:].translate(DECODE_TABLE)


def extract_shaders(solid_path: str, dest_dir: str) -> dict:
    os.makedirs(dest_dir, exist_ok=True)
    stats = {
        "records": 0,
        "resyncs": 0,
        "shaders": 0,
        "by_ext": {},
        "bytes": 0,
        "cr_outside_ext": [],
        "ext_without_cr": [],
        "md5_mismatch": 0,
        "non_printable": 0,
        "files": [],
    }
    with open(solid_path, "rb") as f:
        mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            for H, rec_size, name, md5 in records(mm):
                if stats["records"] == 0 and H != 0:
                    pass
                stats["records"] += 1
                ext = os.path.splitext(name)[1].lower()
                payload = mm[H + REC_HEADER_LEN : H + REC_HEADER_LEN + rec_size]
                is_cr = payload[:2] == CODEC_PREFIX

                if ext in SHADER_EXTS:
                    if not is_cr:
                        stats["ext_without_cr"].append(name)
                        continue
                    if hashlib.md5(payload).digest() != md5:
                        stats["md5_mismatch"] += 1
                    text = decode_shader(payload)
                    if any(b not in PRINTABLE for b in set(text)):
                        stats["non_printable"] += 1
                    # nomes duplicados (flags=2, entradas de patch): 2º conteúdo
                    # ganha sufixo para não sobrescrever.
                    out_name = name
                    n = 2
                    while os.path.exists(os.path.join(dest_dir, out_name)):
                        base, e = os.path.splitext(name)
                        out_name = f"{base}__dup{n}{e}"
                        n += 1
                    with open(os.path.join(dest_dir, out_name), "wb") as out:
                        out.write(text)
                    stats["shaders"] += 1
                    stats["bytes"] += len(text)
                    stats["by_ext"][ext] = stats["by_ext"].get(ext, 0) + 1
                    stats["files"].append(
                        (out_name, len(text), hashlib.sha256(text).hexdigest())
                    )
                elif is_cr:
                    stats["cr_outside_ext"].append(name)

            stats["resyncs"] = next(iter([0]))  # preenchido abaixo
        finally:
            mm.close()
    return stats


def extract_shaders_with_resync(solid_path: str, dest_dir: str) -> dict:
    """Wrapper para capturar o nº de ressincronizações do parser."""
    # (o generator devolve resyncs no final; reexecuta o parse para contá-lo)
    with open(solid_path, "rb") as f:
        mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            gen = records(mm)
            resyncs = 0
            while True:
                try:
                    next(gen)
                except StopIteration as e:
                    resyncs = e.value or 0
                    break
        finally:
            mm.close()
    stats = extract_shaders(solid_path, dest_dir)
    stats["resyncs"] = resyncs
    return stats


# --- 3. Strings ------------------------------------------------------------


def record_payload(mm: mmap.mmap, basename: str) -> bytes | None:
    for H, rec_size, name, _md5 in records(mm):
        if name == basename:
            return mm[H + REC_HEADER_LEN : H + REC_HEADER_LEN + rec_size]
    return None


def extract_strings(solid_path: str, dest_dir: str) -> dict:
    os.makedirs(dest_dir, exist_ok=True)
    out = {}
    targets = [
        ("Enscape.Renderer.dll", "renderer.strings.txt"),
        ("Enscape.Settings.dll", "settings-ascii.txt"),
    ]
    with open(solid_path, "rb") as f:
        mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            for dll, out_name in targets:
                payload = record_payload(mm, dll)
                if payload is None:
                    log(f"{dll} não encontrado no pacote — {out_name} omitido")
                    continue
                tmp = os.path.join(dest_dir, f".{out_name}.part")
                with open(tmp, "wb") as fh:
                    p = subprocess.run(
                        ["strings", "-n", "5"],
                        input=payload,
                        stdout=fh,
                        stderr=subprocess.PIPE,
                    )
                if p.returncode != 0:
                    os.remove(tmp)
                    log(f"strings falhou em {dll}: {p.stderr.decode(errors='replace')}")
                    continue
                os.replace(tmp, os.path.join(dest_dir, out_name))
                size = os.path.getsize(os.path.join(dest_dir, out_name))
                out[out_name] = (dll, size)
                log(f"{out_name}: {size} bytes (de {dll}, {len(payload)} B)")
        finally:
            mm.close()
    return out


# --- 4. Manifesto ----------------------------------------------------------


def write_manifest(
    dest: str,
    installer: str,
    installer_sha: str,
    solid_stats: dict,
    shader_stats: dict,
    strings_stats: dict,
    elapsed: float,
) -> str:
    lines = []
    a = lines.append
    a("# MANIFEST — artefatos extraídos do instalador do Enscape")
    a("")
    a("Gerado por `scripts/dev/extract-enscape.py`. **Efêmero: não vai para o git.**")
    a("")
    a("## Origem")
    a("")
    a(f"- Instalador: `{installer}`")
    a(f"- SHA-256 do instalador: `{installer_sha}`")
    a(
        f"- Esperado (4.21.0.1088): `{EXPECTED_INSTALLER_SHA256}` — "
        f"{'confere' if installer_sha == EXPECTED_INSTALLER_SHA256 else 'DIVERGE'}"
    )
    a(f"- Tempo total da extração: {elapsed:.1f}s")
    a("")
    a("## solid_full.bin")
    a("")
    a(f"- Tamanho: {solid_stats['size']} bytes (esperado {EXPECTED_PKG_SIZE} — "
      f"{'confere' if solid_stats['size'] == EXPECTED_PKG_SIZE else 'DIVERGE'})")
    a(f"- SHA-256: `{solid_stats['sha256']}`")
    a(f"- Registros no pacote: {solid_stats['records']} "
      f"(esperado {EXPECTED_RECORDS} — "
      f"{'confere' if solid_stats['records'] == EXPECTED_RECORDS else 'DIVERGE'})")
    a(f"- Ressincronizações do parser: {solid_stats['resyncs']}")
    a(f"- Payloads `CR` fora das extensões de shader: {len(solid_stats['cr_outside_ext'])}"
      + (f" ({', '.join(solid_stats['cr_outside_ext'][:5])})" if solid_stats['cr_outside_ext'] else ""))
    a(f"- Extensões de shader sem prefixo `CR`: {len(solid_stats['ext_without_cr'])}"
      + (f" ({', '.join(solid_stats['ext_without_cr'][:5])})" if solid_stats['ext_without_cr'] else ""))
    a("")
    a("## shaders/")
    a("")
    a(
        f"- Total: **{shader_stats['shaders']} arquivos** "
        f"(esperado {EXPECTED_SHADERS} — "
        f"{'confere' if shader_stats['shaders'] == EXPECTED_SHADERS else 'DIVERGE'})"
    )
    a(f"- Bytes decodificados: {shader_stats['bytes']}")
    a(f"- Por extensão: " + ", ".join(f"`{k}` {v}" for k, v in sorted(shader_stats['by_ext'].items())))
    a(f"- MD5 de payload divergindo do campo do registro: {shader_stats['md5_mismatch']}")
    a(f"- Arquivos com bytes não-imprimíveis após `+0x0A`: {shader_stats['non_printable']}")
    a("")
    a("## strings/")
    a("")
    if strings_stats:
        for name, (dll, size) in strings_stats.items():
            a(f"- `{name}`: {size} bytes (origem `{dll}`)")
    else:
        a("- (nenhum arquivo gerado)")
    a("")
    a("## SHA-256 dos shaders decodificados")
    a("")
    a("| arquivo | bytes | sha256 |")
    a("|---|---:|---|")
    for name, size, digest in sorted(shader_stats["files"]):
        a(f"| `{name}` | {size} | `{digest}` |")
    a("")
    path = os.path.join(dest, "MANIFEST.md")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return path


# --- main -------------------------------------------------------------------


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("installer", help="caminho do Enscape-*.exe")
    ap.add_argument("dest", help="diretório de destino (fora do git)")
    args = ap.parse_args()

    t0 = time.time()
    installer = os.path.abspath(args.installer)
    dest = os.path.abspath(args.dest)
    if not os.path.isfile(installer):
        raise SystemExit(f"instalador não encontrado: {installer}")
    os.makedirs(dest, exist_ok=True)

    log(f"instalador: {installer}")
    installer_sha = sha256_file(installer)
    log(f"SHA-256 do instalador: {installer_sha}")
    if installer_sha != EXPECTED_INSTALLER_SHA256:
        log("AVISO: SHA-256 difere do esperado para 4.21.0.1088 — resultados podem divergir")

    solid_path = os.path.join(dest, "solid_full.bin")
    decompress_solid(installer, solid_path)

    log("parse do pacote + decodificação dos shaders…")
    shader_stats = extract_shaders_with_resync(solid_path, os.path.join(dest, "shaders"))
    shader_stats["files"]  # noqa: B018
    # contagens do pacote inteiro (reparse leve só para o manifesto)
    with open(solid_path, "rb") as f:
        mm = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
        try:
            n_records = 0
            for _ in records(mm):
                n_records += 1
        finally:
            mm.close()
    shader_stats["records"] = n_records

    log(f"shaders decodificados: {shader_stats['shaders']} (esperado {EXPECTED_SHADERS})")
    if shader_stats["shaders"] != EXPECTED_SHADERS:
        log(
            "DIVERGÊNCIA na contagem de shaders: "
            f"{'faltam' if shader_stats['shaders'] < EXPECTED_SHADERS else 'sobram'} "
            f"{abs(shader_stats['shaders'] - EXPECTED_SHADERS)}"
        )

    strings_stats = extract_strings(solid_path, os.path.join(dest, "strings"))

    solid_stats = {
        "size": os.path.getsize(solid_path),
        "sha256": sha256_file(solid_path),
        "records": shader_stats["records"],
        "resyncs": shader_stats["resyncs"],
        "cr_outside_ext": shader_stats["cr_outside_ext"],
        "ext_without_cr": shader_stats["ext_without_cr"],
    }
    elapsed = time.time() - t0
    manifest = write_manifest(
        dest, installer, installer_sha, solid_stats, shader_stats, strings_stats, elapsed
    )
    log(f"manifesto: {manifest}")
    log(f"concluído em {elapsed:.1f}s em {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
