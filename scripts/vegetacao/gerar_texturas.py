#!/usr/bin/env python3
"""Gera as texturas de folhas e flores da vegetação em apps/web/public/texturas-vegetacao/.

Tudo é desenhado por fórmulas (sem imagem de origem), com semente fixa: rodar de novo produz os
mesmos arquivos. Cada cartela sai como <nome>.png (RGBA), <nome>_normal.png e <nome>_roughness.png.
As cascas antigas não são refeitas aqui; só a casca da dracena é nova.

Uso (Python com numpy):  python3 scripts/vegetacao/gerar_texturas.py [nome ...]
"""

from __future__ import annotations

import math
import os
import struct
import sys
import zlib

try:
    import numpy as np
except ModuleNotFoundError:  # geradores puros (ex.: casca_areca_bambu_roughness) funcionam só com stdlib + Pillow
    np = None  # type: ignore[assignment]

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "apps", "web", "public", "texturas-vegetacao")
TAU = math.tau
LARGA = 0.76  # ganho das folhas largas


def write_png(nome: str, img: np.ndarray) -> None:
    h, w, c = img.shape
    raw = b"".join(b"\x00" + img[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6 if c == 4 else 2, 0, 0, 0)
    with open(os.path.join(OUT_DIR, nome), "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def suave(e0: float, e1: float, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ruido(res: int, celulas: int, semente: int) -> np.ndarray:
    """Ruído de valor periódico em [0, 1]."""
    rng = np.random.default_rng(semente)
    g = rng.random((celulas, celulas)).astype(np.float32)
    x = np.arange(res, dtype=np.float32) * celulas / res
    i = x.astype(int) % celulas
    f = suave(0.0, 1.0, x - np.floor(x))
    j = (i + 1) % celulas
    a = g[np.ix_(i, i)] * (1 - f)[None, :] + g[np.ix_(i, j)] * f[None, :]
    b = g[np.ix_(j, i)] * (1 - f)[None, :] + g[np.ix_(j, j)] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]


class Tela:
    """Tela quadrada em coordenadas 0..1; u = largura da cartela, v = da base (0) à ponta (1)."""

    def __init__(self, res: int, semente: int, rugosidade: float):
        self.res = res
        self.cor = np.zeros((res, res, 3), np.float32)
        self.alfa = np.zeros((res, res), np.float32)
        self.altura = np.zeros((res, res), np.float32)
        self.rug = np.full((res, res), rugosidade, np.float32)
        self.rugosidade = rugosidade
        self.micro = ruido(res, 24, semente) * 0.6 + ruido(res, 96, semente + 1) * 0.4

    def janela(self, x0, y0, x1, y1):
        r = self.res
        i0, i1 = max(0, int(x0 * r) - 1), min(r, int(x1 * r) + 2)
        j0, j1 = max(0, int(y0 * r) - 1), min(r, int(y1 * r) + 2)
        if i1 <= i0 or j1 <= j0:
            return None
        u = (np.arange(i0, i1, dtype=np.float32) + 0.5) / r
        v = (np.arange(j0, j1, dtype=np.float32) + 0.5) / r
        uu, vv = np.meshgrid(u, v)
        return (slice(j0, j1), slice(i0, i1)), uu, vv

    def pintar(self, janela, cobertura, cor, altura, rug=None):
        a = cobertura[..., None]
        cheio = self.alfa[janela][..., None]
        # Sobre fundo vazio a cor entra inteira (a borda fica só no alfa).
        self.cor[janela] = np.where(cheio < 0.02, np.where(a > 0, cor, self.cor[janela]), self.cor[janela] * (1 - a) + cor * a)
        self.alfa[janela] = np.maximum(self.alfa[janela], cobertura)
        m = cobertura > 0.5
        self.altura[janela] = np.where(m, altura, self.altura[janela])
        self.rug[janela] = np.where(m, self.rugosidade if rug is None else rug, self.rug[janela])

    def haste(self, x0, y0, x1, y1, raio0, raio1, cor):
        w = self.janela(min(x0, x1) - raio0, min(y0, y1) - raio0, max(x0, x1) + raio0, max(y0, y1) + raio0)
        if w is None:
            return
        j, uu, vv = w
        dx, dy = x1 - x0, y1 - y0
        t = np.clip(((uu - x0) * dx + (vv - y0) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1)
        d = np.hypot(uu - x0 - t * dx, vv - y0 - t * dy)
        raio = raio0 + (raio1 - raio0) * t
        px = 1.0 / self.res
        cob = np.clip((raio - d) / px + 0.5, 0, 1)
        brilho = 1.12 - 0.34 * np.clip(d / raio, 0, 1)
        self.pintar(j, cob, np.array(cor, np.float32)[None, None, :] * brilho[..., None], 0.3, 0.7)

    def folha(self, x, y, ang, comp, larg, cor, forma="elipse", nervuras=6, nervura=None, brilho=1.0, listras=None, curva=0.0):
        """Folha com base em (x, y), apontando no ângulo `ang`."""
        ca, sa = math.cos(ang), math.sin(ang)
        cx, cy = x + ca * comp * 0.5, y + sa * comp * 0.5
        alc = comp * 0.55 + larg * 0.55
        w = self.janela(cx - alc, cy - alc, cx + alc, cy + alc)
        if w is None:
            return
        j, uu, vv = w
        t = ((uu - x) * ca + (vv - y) * sa) / comp
        s = (-(uu - x) * sa + (vv - y) * ca) / (larg * 0.5)
        s = s - curva * np.sin(np.clip(t, 0, 1) * math.pi)
        tc = np.clip(t, 0, 1)
        if forma == "obovada":
            env = np.sqrt(np.maximum(1 - ((tc - 0.62) / 0.62) ** 2, 0)) * suave(0.0, 0.55, tc) ** 0.5
            env = np.where(tc > 0.995, 0, env)
        elif forma == "lanceolada":
            env = np.clip(np.sin(tc ** 0.75 * math.pi), 0, 1) ** 0.9 * (1 - 0.25 * tc)
        elif forma == "ovada":
            env = np.sin(tc ** 0.66 * math.pi).clip(0, 1) ** 0.8
        else:
            env = np.sqrt(np.maximum(1 - (2 * tc - 1) ** 2, 0)) * (1 - 0.18 * suave(0.75, 1.0, tc))
        meia = env * (larg * 0.5)
        dist = meia - np.abs(s) * (larg * 0.5)
        cob = np.clip(dist * self.res + 0.5, 0, 1) * ((t >= 0) & (t <= 1))
        if not np.any(cob > 0):
            return
        rel = np.abs(s) / np.maximum(env, 0.05)
        meio = np.exp(-(s / 0.07) ** 2) * (1 - 0.6 * tc)
        sec = np.exp(-(np.sin((tc - 0.32 * np.abs(s)) * nervuras * math.pi) / 0.16) ** 2) * (1 - suave(0.6, 1.0, rel))
        veio = np.clip(meio + 0.5 * sec, 0, 1)
        base = np.array(cor, np.float32) * brilho
        nv = np.array(nervura, np.float32) if nervura is not None else base * 1.35 + 8
        # Metade de cima e de baixo em tons diferentes (dobra na nervura) e borda um pouco mais escura.
        tom = (0.90 + 0.16 * suave(-0.5, 0.5, s)) * (0.93 + 0.14 * tc) * (1 - 0.16 * suave(0.7, 1.0, rel))
        tom = tom * (0.88 + 0.24 * self.micro[j])
        col = base[None, None, :] * tom[..., None]
        if listras is not None:
            faixa = np.exp(-((rel - 0.46) / 0.17) ** 2) * suave(0.03, 0.15, tc) * suave(1.0, 0.8, tc)
            col = col * (1 - faixa[..., None]) + np.array(listras, np.float32)[None, None, :] * (tom * faixa)[..., None]
        col = col * (1 - 0.45 * veio[..., None]) + nv[None, None, :] * (0.45 * veio[..., None])
        alt = 0.35 * (1 - np.clip(rel, 0, 1) ** 2) - 0.10 * veio + 0.2
        self.pintar(j, cob, col, alt, self.rugosidade + 0.12 * veio + 0.06 * (self.micro[j] - 0.5))

    def petala_flor(self, x, y, raio, rot, n, cor, garganta, ondas=0.0, fenda=0.35, miolo=None, tom=1.0):
        """Flor vista de frente com `n` pétalas; `fenda` é a profundidade do recorte entre elas."""
        w = self.janela(x - raio * 1.1, y - raio * 1.1, x + raio * 1.1, y + raio * 1.1)
        if w is None:
            return
        j, uu, vv = w
        dx, dy = uu - x, vv - y
        r = np.hypot(dx, dy) / raio
        th = np.arctan2(dy, dx) + rot
        lobo = 1 - fenda + fenda * np.abs(np.cos(th * n * 0.5)) ** 0.45
        lobo = lobo * (1 + ondas * np.sin(th * n * 4.0))
        cob = np.clip((lobo - r) * raio * self.res + 0.5, 0, 1)
        dobra = 0.86 + 0.18 * np.abs(np.cos(th * n * 0.5 + 0.3))
        col = np.array(cor, np.float32)[None, None, :] * ((0.80 + 0.28 * np.clip(r, 0, 1)) * dobra * tom * (0.9 + 0.2 * self.micro[j]))[..., None]
        g = np.exp(-(r / 0.34) ** 2)[..., None]
        col = col * (1 - g) + np.array(garganta, np.float32)[None, None, :] * g
        # Sombra fina no contorno separa uma flor da vizinha.
        col = col * (1 - 0.22 * suave(0.78, 1.0, r / np.maximum(lobo, 0.1)))[..., None]
        self.pintar(j, cob, col, 0.25 + 0.45 * np.clip(r, 0, 1))
        if miolo is not None:
            cm = np.clip((0.16 - r) * raio * self.res + 0.5, 0, 1)
            self.pintar(j, cm, np.broadcast_to(np.array(miolo, np.float32), col.shape), 0.8)


def dilatar(cor: np.ndarray, alfa: np.ndarray, passos: int = 12) -> np.ndarray:
    """Espalha a cor para fora do recorte (sem halo escuro nos mips) e usa a média no resto."""
    out = cor.copy()
    ok = alfa > 0.02
    media = out[ok].mean(axis=0) if ok.any() else np.zeros(3)
    for _ in range(passos):
        soma = np.zeros_like(out)
        n = np.zeros(alfa.shape, np.float32)
        for eixo, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            v = np.roll(ok, d, eixo)
            soma += np.where(v[..., None], np.roll(out, d, eixo), 0)
            n += v
        novo = ~ok & (n > 0)
        out[novo] = soma[novo] / n[novo][..., None]
        ok |= novo
    out[~ok] = media
    return out


def normais(altura: np.ndarray, forca: float) -> np.ndarray:
    dy, dx = np.gradient(altura.astype(np.float32))
    n = np.dstack([-dx * forca, dy * forca, np.ones_like(altura)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return ((n * 0.5 + 0.5) * 255).astype(np.uint8)


def salvar(nome: str, telas: list[Tela], opaca: bool = False, forca_normal: float = 5.0, ganho: float = 1.0) -> None:
    """Uma tela grava direto; quatro formam o atlas 2x2. `ganho` < 1 evita folha estourada sob sol direto."""
    partes = []
    for t in telas:
        cor = np.clip(dilatar(t.cor, t.alfa) * ganho, 0, 255).astype(np.uint8)
        alfa = np.full(t.alfa.shape, 255, np.uint8) if opaca else (np.clip(t.alfa, 0, 1) * 255).astype(np.uint8)
        rug = (np.clip(t.rug, 0.86 if ganho < 1 else 0.07, 0.96) * 63).astype(np.uint8) * 4  # degraus: comprime bem
        partes.append((np.dstack([cor, alfa]), normais(np.round(t.altura * 64) / 64, forca_normal), np.dstack([rug] * 3)))
    for k, sufixo in enumerate(("", "_normal", "_roughness")):
        if len(partes) == 1:
            img = partes[0][k]
        else:
            img = np.vstack([np.hstack([partes[0][k], partes[1][k]]), np.hstack([partes[2][k], partes[3][k]])])
        write_png(f"{nome}{sufixo}.png", np.ascontiguousarray(img))
    cob = np.mean([p[0][..., 3].mean() / 255 for p in partes])
    visivel = np.concatenate([p[0][p[0][..., 3] > 128][:, :3] for p in partes])
    media = visivel.mean(axis=0).astype(int)
    print(f"  '{nome}.png': '#{media[0]:02x}{media[1]:02x}{media[2]:02x}',  cobertura {cob:.2f}")


def variar(rng, cor, q: float = 0.12):
    k = 1 + rng.uniform(-q, q)
    return (cor[0] * k * (1 + rng.uniform(-0.05, 0.05)), cor[1] * k, cor[2] * k * (1 + rng.uniform(-0.08, 0.08)))


def pontos_no_disco(rng, n: int, raio_x: float = 0.42, raio_y: float = 0.44):
    """Pontos espalhados (ângulo áureo + tremor) numa elipse centrada na cartela."""
    for i in range(n):
        r = math.sqrt((i + 0.5) / n)
        th = i * 2.399963 + rng.uniform(-0.35, 0.35)
        yield 0.5 + math.cos(th) * r * raio_x + rng.uniform(-0.025, 0.025), 0.5 + math.sin(th) * r * raio_y + rng.uniform(-0.025, 0.025), r, th


def ramo(t: Tela, rng, n: int, comp: float, larg: float, paleta, cor_haste=(96, 80, 56), **kw):
    """Raminho com folhas: galhinhos saem da base e cada folha parte de um deles."""
    nos = [(0.5 + rng.uniform(-0.04, 0.04), 0.46)]
    t.haste(0.5, 0.02, nos[0][0], nos[0][1], 0.012, 0.008, cor_haste)
    for k in range(9):
        a = math.pi / 2 + (k - 4) * 0.55 + rng.uniform(-0.2, 0.2)
        raio = rng.uniform(0.22, 0.36)
        fim = (0.5 + math.cos(a) * raio, 0.46 + math.sin(a) * raio * 0.95)
        t.haste(nos[0][0], rng.uniform(0.15, 0.46), fim[0], fim[1], 0.006, 0.002, cor_haste)
        nos.append(fim)
    pontos = list(pontos_no_disco(rng, n, 0.5 - comp * 0.62, 0.5 - comp * 0.62))
    rng.shuffle(pontos)
    for i, (x, y, r, th) in enumerate(pontos):
        ang = math.atan2(y - 0.40, x - 0.5) + rng.uniform(-1.9, 1.9)
        c = comp * rng.uniform(0.82, 1.15)
        profundo = 0.74 + 0.34 * (i / n)  # as de baixo ficam na sombra
        t.folha(x - math.cos(ang) * c * 0.45, y - math.sin(ang) * c * 0.45, ang, c, larg * rng.uniform(0.85, 1.12), variar(rng, paleta[i % len(paleta)]), brilho=profundo, **kw)


def atlas_ramo(nome, semente, n, comp, larg, paleta, rug, **kw):
    telas = []
    for q in range(4):
        rng = np.random.default_rng(semente + q)
        t = Tela(512, semente + q, rug)
        ramo(t, rng, n, comp, larg, paleta, **kw)
        telas.append(t)
    salvar(nome, telas, ganho=LARGA)


def folha_ipe():
    telas = []
    for q in range(4):
        rng = np.random.default_rng(110 + q)
        t = Tela(512, 110 + q, 0.5)
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, 13, 0.30, 0.30)):
            t.haste(0.5, 0.3, x, y, 0.006, 0.003, (110, 104, 60))
            giro = math.atan2(y - 0.3, x - 0.5) + rng.uniform(-0.5, 0.5)
            verde = variar(rng, [(92, 130, 46), (112, 146, 50), (76, 112, 40)][i % 3])
            for k, (desvio, comp) in enumerate(((-1.25, 0.14), (1.25, 0.14), (-0.62, 0.17), (0.62, 0.17), (0.0, 0.20))):
                a = giro + desvio
                t.folha(x, y, a, comp, comp * 0.46, verde, "elipse", nervuras=5, brilho=0.82 + 0.02 * i + 0.01 * k)
        telas.append(t)
    salvar("folha_ipe", telas, ganho=LARGA)


def flores_trombeta(nome, semente, cor, cor2, garganta, folhas_verdes):
    """Cacho de flores de ipê: corolas de cinco lobos franzidos, umas de frente e outras de lado."""
    telas = []
    for q in range(4):
        rng = np.random.default_rng(semente + q)
        t = Tela(512, semente + q, 0.55)
        for _ in range(folhas_verdes):
            a = rng.uniform(0, TAU)
            t.folha(0.5, 0.5, a, rng.uniform(0.3, 0.46), 0.12, variar(rng, (98, 130, 48)), "elipse")
        n = 46
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, n, 0.40, 0.41)):
            raio = rng.uniform(0.070, 0.100)
            tom = 0.76 + 0.32 * (i / n) + rng.uniform(-0.06, 0.06)
            base = cor if rng.random() < 0.65 else cor2
            if rng.random() < 0.28:  # de lado: tubo afunilado com a boca
                a = th + rng.uniform(-0.6, 0.6)
                t.folha(x - math.cos(a) * raio, y - math.sin(a) * raio, a, raio * 2.1, raio * 1.25, tuple(v * tom for v in base), "obovada", nervuras=2, nervura=garganta)
            else:
                t.petala_flor(x, y, raio, rng.uniform(0, TAU), 5, base, garganta, ondas=0.07, fenda=0.34, tom=tom)
        telas.append(t)
    salvar(nome, telas, forca_normal=4.0)


def flor_quaresmeira():
    telas = []
    for q in range(4):
        rng = np.random.default_rng(230 + q)
        t = Tela(512, 230 + q, 0.55)
        for i in range(12):
            x, y = 0.5 + rng.uniform(-0.2, 0.2), 0.5 + rng.uniform(-0.2, 0.2)
            t.folha(x, y, math.atan2(y - 0.5, x - 0.5) + rng.uniform(-0.6, 0.6), 0.30, 0.15, variar(rng, (56, 92, 40)), "ovada", nervuras=3)
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, 15, 0.34, 0.36)):
            raio = rng.uniform(0.105, 0.135)
            cor = [(150, 76, 196), (126, 58, 178), (172, 92, 204)][i % 3]
            t.petala_flor(x, y, raio, rng.uniform(0, TAU), 5, cor, (232, 214, 240), ondas=0.03, fenda=0.52, miolo=(236, 196, 72), tom=0.84 + 0.02 * i)
        telas.append(t)
    salvar("flor_quaresmeira", telas, forca_normal=4.0)


def flor_ixora():
    """Umbela: dezenas de florzinhas de quatro pétalas pontudas."""
    telas = []
    for q in range(4):
        rng = np.random.default_rng(240 + q)
        t = Tela(512, 240 + q, 0.5)
        n = 85
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, n, 0.41, 0.41)):
            cor = [(222, 52, 34), (238, 82, 36), (206, 34, 34)][int(rng.integers(3))]
            t.petala_flor(x, y, rng.uniform(0.062, 0.078), rng.uniform(0, TAU), 4, cor, (246, 150, 60), fenda=0.66, tom=1.08 - 0.34 * r + rng.uniform(-0.07, 0.07))
        telas.append(t)
    salvar("flor_ixora", telas, forca_normal=4.0)


def fronde(nome, semente, pares, comp, larg, cor, ponta, rug, angulo=0.95, eixo=(150, 158, 82), atlas=False, velhas=0.0):
    """Fronde pinada inteira: ráquis em u=0.5 e folíolos dos dois lados, inclinados para a ponta."""
    telas = []
    for q in range(4 if atlas else 1):
        rng = np.random.default_rng(semente + q)
        t = Tela(512 if atlas else 1024, semente + q, rug)
        for k in range(pares):
            v = 0.02 + 0.93 * k / (pares - 1)
            env = math.sin(min(1.0, 0.16 + v * 0.90) * math.pi) ** 0.45
            for lado in (-1, 1):
                a = math.pi / 2 - lado * (angulo * (1 - 0.55 * v) + rng.uniform(-0.07, 0.07))
                alcance = min(comp * env * rng.uniform(0.9, 1.1), 0.49 / max(0.05, abs(math.cos(a))), (1.0 - v) / max(0.05, math.sin(a)))
                c = variar(rng, cor, 0.14)
                if velhas and rng.random() < velhas:
                    c = variar(rng, ponta, 0.1)
                t.folha(0.5, v + lado * 0.004, a, alcance, larg * rng.uniform(0.85, 1.15), c, "lanceolada", nervuras=1, nervura=(c[0] * 1.3, c[1] * 1.25, c[2]))
        t.folha(0.5, 0.90, math.pi / 2, 0.10, larg, cor, "lanceolada", nervuras=1)
        t.haste(0.5, 0.0, 0.5, 0.95, 0.014, 0.003, eixo)
        telas.append(t)
    salvar(nome, telas, forca_normal=4.0)


def lamina_cheia(nome, semente, pintor, rug, res=512, forca=3.0):
    """Lâmina opaca: o contorno vem da malha; a textura dá a cor ao longo (v) e na largura (u)."""
    t = Tela(res, semente, rug)
    g = (np.arange(res, dtype=np.float32) + 0.5) / res
    uu, vv = np.meshgrid(g, g)
    cor, altura = pintor(uu, vv, t.micro, semente)
    t.cor[:] = cor
    t.alfa[:] = 1.0
    t.altura[:] = altura
    salvar(nome, [t], opaca=True, forca_normal=forca)


def mistura(a, b, k):
    return a * (1 - k[..., None]) + np.array(b, np.float32)[None, None, :] * k[..., None]


def pintar_espada(uu, vv, micro, semente):
    res = uu.shape[0]
    cor = np.broadcast_to(np.array((60, 104, 62), np.float32), (res, res, 3)).copy()
    onda = vv * 17.0 + 0.55 * np.sin(uu * 9.0 + vv * 31.0) + 1.7 * ruido(res, 12, semente + 5) + 0.6 * ruido(res, 48, semente + 6)
    cor = mistura(cor, (148, 180, 134), suave(0.15, 0.75, np.sin(onda * math.pi)))
    cor = mistura(cor, (32, 66, 40), suave(0.55, 0.9, ruido(res, 20, semente + 7)) * 0.7)
    borda = np.abs(uu - 0.5) * 2
    cor = mistura(cor, (214, 196, 76), suave(0.70, 0.78, borda + 0.05 * (ruido(res, 40, semente + 8) - 0.5)))
    listras = 0.5 + 0.5 * np.sin(uu * 90.0)
    cor = cor * (0.92 + 0.10 * micro + 0.05 * listras)[..., None]
    return cor, 0.5 - 0.35 * (borda - 0.35) ** 2 + 0.02 * listras


def pintar_barba(uu, vv, micro, semente):
    cor = np.broadcast_to(np.array((44, 92, 40), np.float32), uu.shape + (3,)).copy()
    cor = mistura(cor, (98, 146, 58), suave(0.2, 1.0, vv))
    cor = mistura(cor, (30, 62, 30), 1 - suave(0.0, 0.3, vv))
    listras = np.sin(uu * 70.0)
    cor = cor * (0.90 + 0.14 * micro + 0.08 * listras)[..., None]
    return cor, 0.5 - 0.6 * np.exp(-((uu - 0.5) / 0.09) ** 2) * 0.5 + 0.03 * listras


def pintar_dracena(uu, vv, micro, semente):
    cor = np.broadcast_to(np.array((98, 140, 62), np.float32), uu.shape + (3,)).copy()
    borda = np.abs(uu - 0.5) * 2
    cor = mistura(cor, (176, 74, 76), suave(0.74, 0.92, borda))
    cor = mistura(cor, (158, 184, 88), np.exp(-(borda / 0.07) ** 2))
    cor = mistura(cor, (70, 104, 46), 1 - suave(0.0, 0.35, vv))
    cor = cor * (0.90 + 0.16 * micro + 0.07 * np.sin(uu * 60.0))[..., None]
    return cor, 0.5 + 0.03 * np.sin(uu * 60.0)


def folha_clusia():
    telas = []
    for q in range(4):
        rng = np.random.default_rng(520 + q)
        t = Tela(512, 520 + q, 0.3)
        t.haste(0.5, 0.02, 0.5, 0.7, 0.014, 0.006, (104, 96, 62))
        pares = [(0.16, 1.35, 0.33), (0.20, -1.35, 0.33), (0.34, 0.85, 0.36), (0.38, -0.85, 0.36), (0.50, 1.55, 0.28), (0.52, -1.55, 0.28), (0.58, 0.45, 0.33), (0.60, -0.45, 0.33), (0.68, 0.0, 0.29)]
        for i, (y, d, comp) in enumerate(pares):
            a = math.pi / 2 + d + rng.uniform(-0.18, 0.18)
            c = comp * rng.uniform(0.86, 1.1)
            verde = variar(rng, [(72, 126, 48), (92, 148, 54), (62, 110, 44), (108, 160, 62)][int(rng.integers(4))], 0.08)
            t.folha(0.5, y, a, c, c * 0.62, verde, "obovada", nervuras=7, nervura=(150, 186, 96), brilho=0.9 + 0.02 * i)
        telas.append(t)
    salvar("folha_clusia", telas, forca_normal=4.0, ganho=LARGA)


def folha_amendoim():
    """Tapete visto de cima: folhas compostas de quatro folíolos, com flores à parte na malha."""
    telas = []
    for q in range(4):
        rng = np.random.default_rng(610 + q)
        t = Tela(512, 610 + q, 0.5)
        n = 40
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, n, 0.39, 0.39)):
            giro = rng.uniform(0, TAU)
            verde = variar(rng, [(86, 138, 44), (70, 120, 38), (106, 154, 52)][i % 3])
            for k in range(4):
                a = giro + k * TAU / 4 + (0.22 if k % 2 else -0.22)
                t.folha(x, y, a, 0.11, 0.074, verde, "obovada", nervuras=4, brilho=0.70 + 0.40 * i / n)
        telas.append(t)
    salvar("folha_forracao_amendoim", telas, ganho=LARGA)


def folha_lambari():
    """Folhas pontudas com duas faixas prateadas, borda e miolo arroxeados."""
    telas = []
    for q in range(4):
        rng = np.random.default_rng(620 + q)
        t = Tela(512, 620 + q, 0.35)
        n = 30
        for i, (x, y, r, th) in enumerate(pontos_no_disco(rng, n, 0.30, 0.30)):
            a = math.atan2(y - 0.5, x - 0.5) + rng.uniform(-0.7, 0.7)
            c = rng.uniform(0.22, 0.30)
            cor = variar(rng, [(74, 92, 66), (112, 66, 104), (66, 104, 70), (92, 78, 96)][int(rng.integers(4))], 0.1)
            t.folha(x - math.cos(a) * c * 0.4, y - math.sin(a) * c * 0.4, a, c, c * 0.52, cor, "ovada", nervuras=3, nervura=(120, 76, 118), listras=(188, 202, 196), brilho=0.78 + 0.36 * i / n)
        telas.append(t)
    salvar("folha_lambari", telas)


def folha_costela():
    """Uma folha grande em forma de coração, com cortes fundos até perto da nervura e furos."""
    res = 1024
    t = Tela(res, 700, 0.28)
    g = (np.arange(res, dtype=np.float32) + 0.5) / res
    uu, vv = np.meshgrid(g, g)
    x = (uu - 0.5) / 0.485
    # v = 0 é o pecíolo; a nervura vai até a ponta em v = 1.
    q = np.clip((vv - 0.02) / 0.96, 0, 1)
    env = np.where(q < 0.36, np.sqrt(np.clip(1 - ((0.36 - q) / 0.40) ** 2, 0, 1)), np.clip(np.cos((q - 0.36) / 0.64 * math.pi / 2), 0, 1) ** 0.72)
    ax = np.abs(x)
    dentro = (ax < env) & (vv > 0.02) & (vv < 0.985)
    # Entalhe do coração junto ao pecíolo.
    dentro &= ~((q < 0.12) & (ax < 0.20 * (1 - q / 0.12)) & (vv > 0.06))
    rng = np.random.default_rng(701)
    for lado in (-1, 1):
        mascara = (x * lado) > 0
        for k, q0 in enumerate((0.17, 0.33, 0.49, 0.64, 0.79)):
            alvo = q0 + rng.uniform(-0.025, 0.025) + (0.035 if lado > 0 else 0)
            eixo = q - 0.30 * ax ** 1.3  # os cortes sobem em direção à borda
            largura = (0.008 + 0.040 * suave(0.2, 1.0, ax)) * (1.0 - 0.1 * k)
            fundo = rng.uniform(0.20, 0.34)
            corte = mascara & (np.abs(eixo - (alvo - 0.15)) < largura) & (ax > fundo * env)
            dentro &= ~corte
        for k in range(4):
            fq = 0.22 + 0.16 * k + rng.uniform(-0.02, 0.02)
            fx = lado * rng.uniform(0.11, 0.19)
            furo = ((x - fx) / 0.040) ** 2 + ((q - fq - 0.25 * (x - fx) * lado) / 0.046) ** 2 < 1
            dentro &= ~furo
    cor = np.broadcast_to(np.array((40, 92, 40), np.float32), (res, res, 3)).copy()
    meio = np.exp(-(x / 0.022) ** 2) * (1 - 0.6 * q)
    sec = np.exp(-(np.sin((q - 0.42 * ax ** 1.1) * 6.4 * math.pi) / 0.11) ** 2) * suave(1.0, 0.5, ax / np.maximum(env, 0.1))
    veio = np.clip(meio + 0.7 * sec, 0, 1)
    cor = mistura(cor, (62, 118, 48), suave(0.2, 0.9, ruido(res, 9, 702)))
    cor = mistura(cor, (140, 176, 90), veio * 0.75)
    cor = cor * (0.90 + 0.12 * t.micro + 0.08 * suave(-0.6, 0.6, x))[..., None]
    t.cor[:] = cor
    t.alfa[:] = dentro.astype(np.float32)
    t.altura[:] = 0.5 - 0.3 * veio + 0.25 * ruido(res, 14, 703)
    t.rug[:] = 0.28 + 0.14 * veio
    salvar("folha_costela_adao", [t], forca_normal=6.0)


def casca_dracena():
    """Tronco cinza-castanho com cicatrizes de folhas em losangos baixos (sem anéis lisos)."""
    res = 512
    g = np.arange(res, dtype=np.float32) / res
    uu, vv = np.meshgrid(g, g)
    base = np.broadcast_to(np.array((150, 134, 112), np.float32), (res, res, 3)).copy()
    base *= (0.82 + 0.3 * ruido(res, 16, 801) + 0.14 * ruido(res, 64, 802) - 0.07)[..., None]
    linhas = 22
    fy = vv * linhas + 1.5 * ruido(res, 10, 804) + 0.6 * ruido(res, 32, 805)
    cicatriz = np.exp(-((fy - np.floor(fy) - 0.5) / 0.12) ** 2) * (0.45 + 0.55 * ruido(res, 24, 803))
    base = mistura(base, (86, 72, 58), cicatriz)
    write_png("casca_dracena.png", np.clip(base, 0, 255).astype(np.uint8))
    rug = (np.clip(0.82 - 0.1 * cicatriz, 0, 1) * 255).astype(np.uint8)
    write_png("casca_dracena_roughness.png", np.dstack([rug] * 3))
    write_png("casca_dracena_normal.png", normais(1 - cicatriz * 0.5, 6.0))
    m = base.reshape(-1, 3).mean(axis=0).astype(int)
    print(f"  'casca_dracena.png': '#{m[0]:02x}{m[1]:02x}{m[2]:02x}'")


def casca_areca_bambu_roughness():
    """Mapa de rugosidade 2048x2048 (anéis de entrenó + estrias verticais) para casca_areca_bambu.jpg."""
    import random
    from PIL import Image

    res = 2048
    rng = random.Random(20261228)
    aneis = 9
    # Estrias verticais periódicas suaves (variação por coluna, estilo fibra de bambu).
    fases_col = [rng.random() * TAU for _ in range(4)]
    estrias_col = []
    for x in range(res):
        u = x / res
        fib = (
            0.45 * math.sin(TAU * (u * 24.0) + fases_col[0])
            + 0.30 * math.sin(TAU * (u * 67.0) + fases_col[1])
            + 0.15 * math.sin(TAU * (u * 149.0) + fases_col[2])
            + 0.10 * math.sin(TAU * (u * 313.0) + fases_col[3])
        )
        estrias_col.append(fib * 0.045)

    # Perfil vertical: internódio mais liso (cera, ~0.48) e anel nodal mais fosco/áspero (~0.76).
    fases_lin = [rng.random() * TAU for _ in range(2)]
    base_row = []
    for y in range(res):
        v = y / res
        pos = (v * aneis) % 1.0
        dist_no = min(pos, 1.0 - pos)
        anel = math.exp(-((dist_no / 0.055) ** 2))
        sombra_borda = math.exp(-(((dist_no - 0.065) / 0.025) ** 2))
        ond = 0.022 * math.sin(TAU * v * 18.0 + fases_lin[0]) + 0.012 * math.sin(TAU * v * 54.0 + fases_lin[1])
        r = 0.49 + 0.27 * anel + 0.05 * sombra_borda + ond
        base_row.append(r)

    # Monta bytes RGB em tons de cinza com variação determinística por célula.
    linhas = []
    for y in range(res):
        ry = base_row[y]
        row_bytes = bytearray(res * 3)
        ruido_y = math.sin(y * 0.1731) * 0.012
        for x in range(res):
            micro = 0.018 * math.sin((x * 0.0913 + y * 0.0271) + 0.6 * math.sin(x * 0.0157))
            val = ry + estrias_col[x] + ruido_y + micro
            if val < 0.35:
                val = 0.35
            elif val > 0.90:
                val = 0.90
            b = int(round(val * 255.0))
            idx = x * 3
            row_bytes[idx] = b
            row_bytes[idx + 1] = b
            row_bytes[idx + 2] = b
        linhas.append(bytes(row_bytes))

    raw = b"".join(linhas)
    img = Image.frombytes("RGB", (res, res), raw)
    destino = os.path.join(OUT_DIR, "casca_areca_bambu_roughness.jpg")
    img.save(destino, format="JPEG", quality=92, optimize=True)
    print(f"  'casca_areca_bambu_roughness.jpg': {res}x{res} salvo em {destino}")


# jabuticabeira e oiti: folhas miúdas em tools/vegetacao/gerar_texturas_copa_densa.py
GERADORES = {
    "casca_areca_bambu_roughness": casca_areca_bambu_roughness,
    "folha_ipe": folha_ipe,
    "folha_quaresmeira": lambda: atlas_ramo("folha_quaresmeira", 330, 100, 0.160, 0.082, [(62, 100, 40), (78, 116, 46), (52, 86, 36)], 0.58, forma="ovada", nervuras=3, nervura=(128, 156, 86)),
    "folha_arbusto_buxinho": lambda: atlas_ramo("folha_arbusto_buxinho", 340, 190, 0.100, 0.066, [(70, 116, 38), (90, 136, 46), (58, 100, 34)], 0.4, forma="obovada", nervuras=2),
    "folha_ixora": lambda: atlas_ramo("folha_ixora", 350, 110, 0.140, 0.076, [(60, 108, 40), (78, 126, 46), (50, 92, 34)], 0.3, forma="obovada", nervuras=5),
    "folha_clusia": folha_clusia,
    "flor_ipe_amarelo": lambda: flores_trombeta("flor_ipe_amarelo", 210, (250, 200, 22), (255, 218, 46), (206, 112, 12), 3),
    "flor_ipe_roxo": lambda: flores_trombeta("flor_ipe_roxo", 220, (190, 92, 200), (214, 128, 214), (246, 214, 190), 3),
    "flor_quaresmeira": flor_quaresmeira,
    "flor_ixora": flor_ixora,
    "foliolo_palmeira_imperial": lambda: fronde("foliolo_palmeira_imperial", 410, 58, 0.55, 0.036, (66, 116, 38), (150, 146, 62), 0.34, atlas=False, angulo=0.90),
    "fronde_palmeira_fina": lambda: fronde("fronde_palmeira_fina", 420, 52, 0.56, 0.034, (82, 128, 42), (164, 150, 66), 0.4, angulo=0.82, velhas=0.03),
    "folha_areca": lambda: fronde("folha_areca", 430, 34, 0.56, 0.052, (118, 158, 44), (178, 164, 60), 0.4, eixo=(186, 170, 74), angulo=0.75, velhas=0.04),
    "folha_samambaia": lambda: fronde("folha_samambaia", 440, 30, 0.40, 0.070, (96, 150, 46), (150, 150, 60), 0.55, eixo=(112, 122, 50), angulo=1.35),
    "folha_espada_sao_jorge": lambda: lamina_cheia("folha_espada_sao_jorge", 450, pintar_espada, 0.3, res=1024),
    "folha_espada_barba": lambda: lamina_cheia("folha_espada_barba", 460, pintar_barba, 0.34),
    "folha_dracena": lambda: lamina_cheia("folha_dracena", 470, pintar_dracena, 0.34),
    "folha_forracao_amendoim": folha_amendoim,
    "folha_lambari": folha_lambari,
    "folha_costela_adao": folha_costela,
    "casca_dracena": casca_dracena,
}


if __name__ == "__main__":
    for nome in sys.argv[1:] or GERADORES:
        GERADORES[nome]()
