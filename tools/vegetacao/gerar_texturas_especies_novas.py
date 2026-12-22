#!/usr/bin/env python3
"""Gera as texturas das espécies do terceiro grupo do catálogo (apps/web/public/texturas-vegetacao/).

Tudo é desenhado por este script (nada é baixado):
- folhas, flores e frutos em 1024×1024 RGBA, com mapa normal e de rugosidade;
- cascas contínuas 1024×1024 (cor, normal e rugosidade), com nome `tronco_*`.

Convenção das cartelas: a base do raminho fica na linha 0 (v = 0) e a ponta na última linha (v = 1).

Uso: python3 tools/vegetacao/gerar_texturas_especies_novas.py [nome ...]   (precisa de numpy e Pillow)
"""

import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "apps", "web", "public", "texturas-vegetacao")
RES = 1024
SS = 2  # superamostragem


def rgb(c, k=1.0):
    return tuple(max(0, min(255, int(v * k))) for v in c)


def mistura(a, b, t):
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))


class Tela:
    """Três camadas pintadas juntas: cor, cobertura e relevo."""

    def __init__(self, res):
        self.res = res * SS
        self.cor = Image.new("RGB", (self.res, self.res), (0, 0, 0))
        self.alfa = Image.new("L", (self.res, self.res), 0)
        self.alto = Image.new("L", (self.res, self.res), 0)
        self.dc = ImageDraw.Draw(self.cor)
        self.da = ImageDraw.Draw(self.alfa)
        self.dh = ImageDraw.Draw(self.alto)

    def _p(self, pts):
        return [(x * self.res, y * self.res) for x, y in pts]

    def poligono(self, pts, cor, alto=128):
        p = self._p(pts)
        self.dc.polygon(p, fill=rgb(cor))
        self.da.polygon(p, fill=255)
        self.dh.polygon(p, fill=alto)

    def linha(self, pts, cor, larg, alto=150, alfa=True):
        p = self._p(pts)
        w = max(1, int(round(larg * self.res)))
        self.dc.line(p, fill=rgb(cor), width=w, joint="curve")
        if alfa:
            self.da.line(p, fill=255, width=w, joint="curve")
        self.dh.line(p, fill=alto, width=w)

    def disco(self, x, y, r, cor, alto=128):
        b = [(x - r) * self.res, (y - r) * self.res, (x + r) * self.res, (y + r) * self.res]
        self.dc.ellipse(b, fill=rgb(cor))
        self.da.ellipse(b, fill=255)
        self.dh.ellipse(b, fill=alto)

    def folha(self, base, ang, comp, larg, cor, *, ponta=1.0, barriga=0.45, curva=0.0, lobos=0, serra=0.0, nervura=1.28, veios=4):
        """Folha com nervura central, duas metades em tons diferentes (dobra) e veios laterais."""
        bx, by = base
        ca, sa = math.cos(ang), math.sin(ang)
        n = 18
        eixo, esq, dir_ = [], [], []
        for i in range(n + 1):
            t = i / n
            desvio = curva * comp * math.sin(t * math.pi * 0.9) * t
            cx = bx + ca * comp * t - sa * desvio
            cy = by + sa * comp * t + ca * desvio
            u = t ** (math.log(0.5) / math.log(barriga))
            perfil = max(0.0, math.sin(math.pi * u)) ** (0.62 if ponta >= 1 else 0.5)
            if ponta > 1:
                perfil *= 1 - (max(0, t - 0.55) / 0.45) ** 2 * (1 - 1 / ponta)
            if lobos:
                perfil *= 0.66 + 0.34 * abs(math.sin(t * math.pi * lobos + 0.35))
            if serra:
                perfil *= 1 - serra * (i % 2)
            h = larg * 0.5 * perfil
            eixo.append((cx, cy))
            esq.append((cx - sa * h, cy + ca * h))
            dir_.append((cx + sa * h, cy - ca * h))
        self.poligono(eixo + esq[::-1], rgb(cor, 0.90), 140)
        self.poligono(eixo + dir_[::-1], rgb(cor, 1.08), 120)
        claro = rgb(cor, nervura)
        for k in range(1, veios + 1):
            i = int(n * k / (veios + 1.6))
            j = min(n, i + 3)
            for lado in (esq, dir_):
                alvo = ((lado[j][0] * 0.8 + eixo[j][0] * 0.2), (lado[j][1] * 0.8 + eixo[j][1] * 0.2))
                self.linha([eixo[i], alvo], rgb(cor, 1.14), comp * 0.010, 170, alfa=False)
        self.linha(eixo[: n - 1], claro, max(0.0016, larg * 0.055), 190, alfa=False)

    def salvar(self, nome, *, rugos=0.5, forca=3.0, semente=1):
        res = self.res // SS
        cor = np.asarray(self.cor.resize((res, res), Image.BOX), dtype=np.float32)
        alfa = np.asarray(self.alfa.resize((res, res), Image.BOX), dtype=np.float32)
        cob = np.maximum(alfa / 255.0, 1e-3)[..., None]
        # a redução mistura a borda com o fundo preto: desfaz pela cobertura
        cor = np.clip(cor / cob, 0, 255)
        rng = np.random.default_rng(semente)
        grao = np.asarray(Image.fromarray((rng.random((res // 4, res // 4)) * 255).astype(np.uint8)).resize((res, res), Image.BILINEAR), dtype=np.float32) / 255.0
        cor = np.clip(cor * (0.93 + 0.14 * grao[..., None]), 0, 255)
        cor = dilatar(cor.astype(np.uint8), alfa.astype(np.uint8))
        Image.fromarray(np.dstack([cor, alfa.astype(np.uint8)]), "RGBA").save(os.path.join(OUT, nome + ".png"), optimize=True)
        alto = self.alto.resize((res, res), Image.BOX).filter(ImageFilter.GaussianBlur(1.6))
        normal(np.asarray(alto, dtype=np.float32) / 255.0, forca, False).resize((res, res)).save(os.path.join(OUT, nome + "_normal.png"), optimize=True)
        r = np.clip((rugos + 0.10 * (grao - 0.5)) * 255, 20, 245).astype(np.uint8)
        Image.fromarray(np.dstack([r, r, r]), "RGB").save(os.path.join(OUT, nome + "_roughness.png"), optimize=True)


def dilatar(cor, alfa, passos=16):
    """Espalha a cor das bordas para fora do recorte, para os mips não escurecerem."""
    out = cor.astype(np.float32)
    valido = alfa >= 24
    out[~valido] = 0
    for _ in range(passos):
        if valido.all():
            break
        soma = np.zeros_like(out)
        cont = np.zeros(alfa.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            v = np.roll(valido, (dy, dx), (0, 1))
            soma += np.roll(out, (dy, dx), (0, 1)) * v[..., None]
            cont += v
        novo = (~valido) & (cont > 0)
        out[novo] = soma[novo] / cont[novo, None]
        valido |= novo
    if not valido.all():
        out[~valido] = out[valido].mean(axis=0)
    return np.clip(out, 0, 255).astype(np.uint8)


def normal(h, forca, periodico):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * forca
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * forca
    if not periodico:
        dx[:, [0, -1]] = 0
        dy[[0, -1], :] = 0
    nz = np.ones_like(h)
    inv = 1.0 / np.sqrt(dx * dx + dy * dy + 1)
    n = np.stack([(-dx * inv) * 0.5 + 0.5, (dy * inv) * 0.5 + 0.5, (nz * inv) * 0.5 + 0.5], axis=-1)
    return Image.fromarray(np.clip(n * 255, 0, 255).astype(np.uint8), "RGB")


def atlas(nome, desenhar, *, rugos=0.5, forca=3.0, semente=7, velho=True):
    """Quatro raminhos diferentes em 2×2; o quarto é um pouco mais amarelado (folha velha)."""
    t = Tela(RES)
    for q in range(4):
        sub = Tela(RES // 2)
        desenhar(sub, random.Random(semente * 100 + q), q)
        if q == 3 and velho:
            a = np.asarray(sub.cor, dtype=np.float32)
            a = np.clip(a * np.array([1.16, 1.04, 0.82], dtype=np.float32), 0, 255)
            sub.cor = Image.fromarray(a.astype(np.uint8))
        ox, oy = (q % 2) * (t.res // 2), (q // 2) * (t.res // 2)
        t.cor.paste(sub.cor, (ox, oy))
        t.alfa.paste(sub.alfa, (ox, oy))
        t.alto.paste(sub.alto, (ox, oy))
    t.salvar(nome, rugos=rugos, forca=forca, semente=semente)


GALHO = (96, 78, 54)


def raminho(t, rnd, x=0.5, y0=0.02, y1=0.9, amp=0.05, larg=0.012, cor=GALHO, n=10):
    fase = rnd.uniform(0, 6.28)
    pts = [(x + amp * math.sin(fase + i / n * 3.0) * (i / n), y0 + (y1 - y0) * i / n) for i in range(n + 1)]
    for i in range(n):
        t.linha(pts[i : i + 2], cor, larg * (1 - 0.65 * i / n), 160)
    return pts


def no_eixo(pts, s):
    i = min(len(pts) - 2, int(s * (len(pts) - 1)))
    f = s * (len(pts) - 1) - i
    return (pts[i][0] * (1 - f) + pts[i + 1][0] * f, pts[i][1] * (1 - f) + pts[i + 1][1] * f)


def folhas_no_ramo(t, rnd, pts, n, comp, larg, cores, ang=0.9, ini=0.08, **kw):
    for i in range(n):
        s = ini + (1 - ini) * (i + rnd.random() * 0.6) / n
        lado = 1 if i % 2 == 0 else -1
        a = math.pi / 2 - lado * (ang + rnd.uniform(-0.28, 0.28))
        c = rgb(mistura(*cores, rnd.random()), rnd.uniform(0.88, 1.12))
        esc = rnd.uniform(0.82, 1.15) * (1 - 0.18 * max(0, s - 0.7) / 0.3)
        t.folha(no_eixo(pts, min(1, s)), a, comp * esc, larg * esc, c, curva=rnd.uniform(-0.12, 0.12), **kw)
    t.folha(pts[-1], math.pi / 2 + rnd.uniform(-0.2, 0.2), comp * 0.8, larg * 0.8, rgb(cores[1], 1.06), **kw)


def simples(n, comp, larg, cores, *, ramos=3, **kw):
    """Raminho ramificado com folhas simples."""

    def f(t, rnd, q):
        pts = raminho(t, rnd, y1=0.84)
        folhas_no_ramo(t, rnd, pts, n, comp, larg, cores, ini=0.12, **kw)
        for k in range(ramos - 1):
            lado = 1 if k % 2 == 0 else -1
            bx, by = no_eixo(pts, 0.14 + 0.24 * k)
            a = math.pi / 2 - lado * rnd.uniform(0.55, 0.85)
            comp_r = rnd.uniform(0.30, 0.42)
            fim = (bx + math.cos(a) * comp_r, by + math.sin(a) * comp_r)
            meio = ((bx + fim[0]) / 2, (by + fim[1]) / 2 - 0.02)
            t.linha([(bx, by), meio, fim], GALHO, 0.007)
            folhas_no_ramo(t, rnd, [(bx, by), meio, fim], max(3, n // 2), comp * 0.92, larg * 0.92, cores, ini=0.2, **kw)

    return f


def bipinada(comp_pina, n_fol, comp_fol, larg_fol, cores, *, pinas=11, abre=0.95, **kw):
    """Folha recomposta: eixo, pinas laterais e folíolos miúdos em cada pina."""

    def f(t, rnd, q):
        eixo = raminho(t, rnd, y1=0.90, amp=0.04, larg=0.011, cor=(104, 110, 56))
        for i in range(pinas):
            s = 0.06 + 0.86 * i / (pinas - 1)
            lado = 1 if i % 2 == 0 else -1
            bx, by = no_eixo(eixo, s)
            a = math.pi / 2 - lado * (abre + rnd.uniform(-0.18, 0.18))
            cp = comp_pina * rnd.uniform(0.85, 1.1) * (0.72 + 0.28 * math.sin(math.pi * (0.15 + 0.7 * s)))
            pts = [(bx + math.cos(a) * cp * k / 5, by + math.sin(a) * cp * k / 5 + 0.03 * (k / 5) ** 2) for k in range(6)]
            t.linha(pts, (108, 118, 58), 0.005)
            tom = mistura(*cores, rnd.random())
            for j in range(n_fol):
                sj = (j + 0.6) / n_fol
                p = no_eixo(pts, sj)
                for l2 in (1, -1):
                    aj = a + l2 * (1.12 + rnd.uniform(-0.15, 0.15))
                    t.folha(p, aj, comp_fol * rnd.uniform(0.88, 1.12), larg_fol, rgb(tom, rnd.uniform(0.9, 1.1)), veios=0, **kw)
        t.folha(eixo[-1], math.pi / 2, comp_fol * 1.3, larg_fol * 1.2, cores[1], veios=0)

    return f


def agulhas_araucaria(t, rnd, q):
    """Ramo coberto de folhas rígidas, triangulares e pontiagudas, sobrepostas."""
    eixo = raminho(t, rnd, y1=0.93, amp=0.02, larg=0.035, cor=(74, 76, 42))
    ramos = [(eixo, 1.0)]
    for k in range(4):
        lado = 1 if k % 2 == 0 else -1
        bx, by = no_eixo(eixo, 0.18 + 0.17 * k)
        a = math.pi / 2 - lado * rnd.uniform(0.62, 0.8)
        c = rnd.uniform(0.28, 0.36)
        pts = [(bx + math.cos(a) * c * i / 6, by + math.sin(a) * c * i / 6 + 0.06 * (i / 6) ** 2) for i in range(7)]
        ramos.append((pts, 0.85))
    for pts, esc in ramos[::-1]:
        t.linha(pts, (70, 72, 40), 0.03 * esc)
        n = int(120 * esc)
        for i in range(n):
            s = i / n
            p = no_eixo(pts, s)
            d = no_eixo(pts, min(1, s + 0.06))
            base = math.atan2(d[1] - p[1], d[0] - p[0]) if d != p else math.pi / 2
            for lado in (1, -1):
                a = base + lado * rnd.uniform(0.35, 1.25)
                cor = mistura((26, 54, 32), (60, 92, 46), rnd.random())
                t.folha(p, a, rnd.uniform(0.070, 0.105) * esc, 0.026 * esc, cor, barriga=0.22, veios=0, nervura=1.15)


def tufos_pinheiro(t, rnd, q):
    """Penachos de agulhas finas ao longo de um raminho."""
    eixo = raminho(t, rnd, y1=0.86, amp=0.05, larg=0.018)
    pontos = [(no_eixo(eixo, s), 1.0) for s in (0.25, 0.45, 0.66, 0.84)]
    for k in range(5):
        lado = 1 if k % 2 == 0 else -1
        b = no_eixo(eixo, 0.12 + 0.15 * k)
        fim = (b[0] + lado * rnd.uniform(0.18, 0.28), b[1] + rnd.uniform(0.10, 0.18))
        t.linha([b, fim], GALHO, 0.008)
        pontos.append((fim, 0.9))
        pontos.append((((b[0] + fim[0]) / 2, (b[1] + fim[1]) / 2), 0.8))
    for (x, y), esc in pontos:
        for i in range(56):
            a = math.pi / 2 + rnd.uniform(-1.8, 1.8)
            c = rnd.uniform(0.11, 0.19) * esc
            cor = mistura((38, 72, 46), (96, 128, 70), rnd.random())
            t.linha([(x, y), (x + math.cos(a) * c, y + math.sin(a) * c)], cor, 0.0052, 130 + rnd.randrange(60))


def escamas_cipreste(t, rnd, q):
    """Raminhos achatados em leque, muito densos (folhas em escama)."""

    def ramo(x, y, a, c, nivel):
        fim = (x + math.cos(a) * c, y + math.sin(a) * c)
        t.linha([(x, y), fim], (66, 78, 44), 0.010 if nivel == 0 else 0.007)
        for i in range(int(c / 0.016)):
            s = (i + 0.5) * 0.016
            p = (x + math.cos(a) * s, y + math.sin(a) * s)
            for lado in (1, -1):
                cor = mistura((30, 58, 36), (72, 102, 56), rnd.random())
                t.folha(p, a + lado * rnd.uniform(0.35, 0.8), rnd.uniform(0.035, 0.055), 0.018, cor, veios=0, barriga=0.4)
        if nivel < 1:
            for i in range(9):
                s = 0.08 + i * 0.095
                lado = 1 if i % 2 == 0 else -1
                ramo(x + math.cos(a) * c * s, y + math.sin(a) * c * s, a + lado * rnd.uniform(0.38, 0.6), c * (0.50 - 0.30 * s), nivel + 1)

    ramo(0.5, 0.02, math.pi / 2, 0.90, 0)


def chorao(t, rnd, q):
    """Cortina de fios finos pendentes com folhas estreitas (a base fica no alto do fio)."""
    for fio in range(5):
        x = 0.14 + fio * 0.18 + rnd.uniform(-0.05, 0.05)
        y1 = rnd.uniform(0.80, 0.97)
        fase = rnd.uniform(0, 6.28)
        pts = [(x + 0.035 * math.sin(fase + i * 0.55) * (i / 12), 0.0 + y1 * i / 12) for i in range(13)]
        t.linha(pts, (138, 140, 66), 0.0075)
        n = 30
        for i in range(n):
            s = 0.04 + 0.96 * i / n
            lado = 1 if i % 2 == 0 else -1
            a = math.pi / 2 - lado * rnd.uniform(0.18, 0.55)
            cor = mistura((92, 128, 44), (150, 172, 74), rnd.random())
            t.folha(no_eixo(pts, s), a, rnd.uniform(0.10, 0.16), 0.028, cor, veios=0, curva=lado * 0.1)


def eucalipto(t, rnd, q):
    """Folhas longas em foice, pendentes, verde-azuladas, em pecíolos avermelhados."""
    eixo = raminho(t, rnd, y1=0.60, amp=0.08, larg=0.010, cor=(132, 78, 58))
    for i in range(24):
        s = rnd.random()
        bx, by = no_eixo(eixo, s)
        lado = 1 if i % 2 == 0 else -1
        px, py = bx + lado * rnd.uniform(0.03, 0.22), by + rnd.uniform(0.02, 0.10)
        t.linha([(bx, by), (px, py)], (140, 88, 62), 0.006)
        cor = mistura((72, 104, 76), (132, 156, 108), rnd.random())
        t.folha((px, py), math.pi / 2 - lado * rnd.uniform(-0.05, 0.45), rnd.uniform(0.24, 0.36), rnd.uniform(0.050, 0.068), cor, curva=lado * rnd.uniform(0.12, 0.28), barriga=0.35, veios=2)


def roseta(n, comp, larg, cores, *, haste=0.45, **kw):
    """Folhas grandes concentradas na ponta do ramo, abrindo em leque."""

    def f(t, rnd, q):
        eixo = raminho(t, rnd, y1=haste, amp=0.02, larg=0.028, cor=(110, 100, 78))
        for i in range(n):
            a = math.pi / 2 + (i / (n - 1) - 0.5) * 4.3 + rnd.uniform(-0.18, 0.18)
            base = no_eixo(eixo, rnd.uniform(0.6, 1.0))
            cor = rgb(mistura(*cores, rnd.random()), rnd.uniform(0.9, 1.1))
            c = comp * rnd.uniform(0.82, 1.1)
            limite = (0.97 - base[1]) / max(0.2, math.sin(a)) if math.sin(a) > 0 else (base[1] - 0.03) / max(0.2, -math.sin(a))
            t.folha(base, a, min(c, max(0.16, limite)), larg * rnd.uniform(0.85, 1.1), cor, curva=rnd.uniform(-0.12, 0.12), veios=6, **kw)

    return f


def bordo(t, rnd, q):
    """Folhas palmadas de cinco pontas, vermelhas."""
    eixo = raminho(t, rnd, y1=0.80, amp=0.08, larg=0.010, cor=(120, 62, 50))
    centros = []
    for i in range(20):
        s = (i + 0.5) / 20
        bx, by = no_eixo(eixo, s)
        lado = 1 if i % 2 == 0 else -1
        centros.append((bx + lado * rnd.uniform(0.04, 0.30), by + rnd.uniform(-0.02, 0.12), bx, by))
    centros.append((eixo[-1][0], eixo[-1][1] + 0.06, *eixo[-1]))
    for x, y, bx, by in centros:
        t.linha([(bx, by), (x, y)], (138, 54, 44), 0.005)
        rot = math.atan2(y - by, x - bx)
        esc = rnd.uniform(0.82, 1.12)
        cor = mistura((142, 24, 26), (214, 68, 34), rnd.random() ** 1.4)
        for d, c in ((-2.1, 0.070), (-1.05, 0.105), (0.0, 0.130), (1.05, 0.105), (2.1, 0.070)):
            t.folha((x, y), rot + d, c * esc, c * esc * 0.46, rgb(cor, 1 + 0.04 * d), veios=2, serra=0.16, barriga=0.34)


def foliolo_coqueiro(t, rnd, q):
    """Uma pina longa e estreita de coqueiro, com a nervura amarelada."""
    for k, (x, w) in enumerate(((0.27, 0.40), (0.73, 0.40))):
        cor = mistura((74, 112, 34), (128, 156, 52), rnd.random())
        t.folha((x, 0.005), math.pi / 2 + rnd.uniform(-0.02, 0.02), 0.985, w, cor, barriga=0.30, veios=0, nervura=1.45, curva=rnd.uniform(-0.03, 0.03))
        for d in (-0.6, -0.3, 0.3, 0.6):
            t.linha([(x + d * w * 0.18, 0.05), (x + d * w * 0.34, 0.45), (x + d * w * 0.12, 0.86)], rgb(cor, 1.16), 0.004, 165, alfa=False)


def petalas(t, x, y, r, n, cor, rot, *, larg=0.62, ponta=1.0, **kw):
    for i in range(n):
        a = rot + i / n * math.tau
        t.folha((x, y), a, r, r * larg, rgb(cor, 0.94 + 0.12 * (i % 2)), veios=1, ponta=ponta, barriga=0.62, nervura=1.08, **kw)


def flores(cores, n, raio, miolo, *, npet=5, larg=0.78, folhas=None, umbela=0.40, curva=0.0):
    """Cacho arredondado de flores de pétalas largas."""

    def f(t, rnd, q):
        if folhas:
            raiz = raminho(t, rnd, y1=0.5, larg=0.012)
            folhas_no_ramo(t, rnd, raiz, 5, 0.22, 0.10, folhas)
        for i in range(n):
            r = umbela * math.sqrt((i + 0.5) / n)
            th = i * 2.399963 + rnd.uniform(-0.3, 0.3)
            x, y = 0.5 + r * math.cos(th), 0.52 + r * math.sin(th)
            t.linha([(0.5, 0.25), (x, y)], (104, 110, 60), 0.005)
            cor = rnd.choice(cores)
            rr = raio * rnd.uniform(0.8, 1.2)
            petalas(t, x, y, rr, npet, rgb(cor, rnd.uniform(0.9, 1.1)), rnd.uniform(0, 6.28), larg=larg, curva=curva)
            t.disco(x, y, rr * 0.16, miolo, 200)

    return f


def espigas(cor, botao):
    """Cachos eretos (cônicos) de flores miúdas amarelas."""

    def f(t, rnd, q):
        for e in range(3):
            x = 0.24 + 0.26 * e + rnd.uniform(-0.04, 0.04)
            topo = rnd.uniform(0.78, 0.96)
            t.linha([(0.5, 0.02), (x, 0.22), (x, topo)], (112, 120, 54), 0.010)
            for i in range(90):
                s = rnd.random()
                y = 0.18 + (topo - 0.18) * s
                meia = 0.11 * (1 - s) + 0.015
                px = x + rnd.uniform(-meia, meia)
                if s > 0.8:
                    t.disco(px, y, 0.014, rgb(botao, rnd.uniform(0.9, 1.15)), 160)
                else:
                    petalas(t, px, y, rnd.uniform(0.028, 0.042), 5, rgb(cor, rnd.uniform(0.88, 1.12)), rnd.uniform(0, 6), larg=0.8)

    return f


def campanulas(t, rnd, q):
    """Panícula de flores em sino, azul-arroxeadas."""
    eixo = raminho(t, rnd, y1=0.86, amp=0.05, larg=0.010, cor=(108, 92, 100))
    for i in range(120):
        s = rnd.uniform(0.05, 1.0)
        bx, by = no_eixo(eixo, s)
        lado = rnd.choice((1, -1))
        x = bx + lado * rnd.uniform(0.02, 0.30) * (1.1 - 0.5 * s)
        y = by + rnd.uniform(-0.04, 0.10)
        t.linha([(bx, by), (x, y)], (112, 96, 112), 0.004)
        cor = mistura((86, 62, 196), (130, 96, 232), rnd.random())
        a = math.pi / 2 + rnd.uniform(-1.2, 1.2)
        t.folha((x, y), a, rnd.uniform(0.07, 0.10), rnd.uniform(0.048, 0.066), cor, barriga=0.7, veios=0)
        t.disco(x + math.cos(a) * 0.07, y + math.sin(a) * 0.07, 0.018, rgb(cor, 1.12))


def crespas(t, rnd, q):
    """Panícula densa de flores crespas cor-de-rosa."""
    raminho(t, rnd, y1=0.5, larg=0.014)
    for i in range(46):
        s = (i + 0.5) / 46
        y = 0.16 + 0.76 * s
        meia = 0.36 * math.sin(math.pi * (0.12 + 0.80 * s))
        x = 0.5 + rnd.uniform(-meia, meia)
        t.linha([(0.5, y - 0.12), (x, y)], (128, 90, 70), 0.004)
        cor = mistura((226, 84, 196), (252, 168, 236), rnd.random())
        for k in range(22):
            a, d = rnd.uniform(0, 6.28), rnd.uniform(0, 0.055)
            t.disco(x + math.cos(a) * d, y + math.sin(a) * d, rnd.uniform(0.010, 0.022), rgb(cor, rnd.uniform(0.85, 1.15)), 120 + rnd.randrange(80))
        if rnd.random() < 0.4:
            t.disco(x, y, 0.010, (246, 214, 90), 220)


def flor_jasmim(t, rnd, q):
    """Buquê de flores brancas de miolo amarelo, pétalas em cata-vento."""
    for i in range(13):
        r = 0.30 * math.sqrt((i + 0.5) / 13)
        th = i * 2.399963 + rnd.uniform(-0.3, 0.3)
        x, y = 0.5 + r * math.cos(th), 0.5 + r * math.sin(th)
        t.linha([(0.5, 0.06), (x, y)], (112, 122, 70), 0.012)
        rot, rr = rnd.uniform(0, 6.28), rnd.uniform(0.11, 0.15)
        petalas(t, x, y, rr, 5, (248, 244, 232), rot, larg=0.66, curva=0.22)
        for k in range(5, 0, -1):
            t.disco(x, y, rr * 0.075 * k, mistura((246, 226, 120), (232, 172, 34), 1 - k / 5), 150)


def frutos_pitanga(t, rnd, q):
    """Raminho com folhas pequenas e frutos vermelhos gomados."""
    pts = raminho(t, rnd, y1=0.82, larg=0.010)
    folhas_no_ramo(t, rnd, pts, 12, 0.17, 0.085, ((60, 108, 40), (104, 146, 54)))
    for i in range(13):
        bx, by = no_eixo(pts, rnd.uniform(0.1, 0.95))
        x, y = bx + rnd.uniform(-0.24, 0.24), by + rnd.uniform(-0.05, 0.14)
        t.linha([(bx, by), (x, y)], (116, 120, 60), 0.004)
        r = rnd.uniform(0.034, 0.048)
        cor = mistura((176, 20, 24), (232, 92, 30), rnd.random() ** 2)
        for k in range(8):
            a = k / 8 * math.tau
            t.disco(x + math.cos(a) * r * 0.42, y + math.sin(a) * r * 0.36, r * 0.58, rgb(cor, 0.82 + 0.30 * (k % 2)), 150 + 40 * (k % 2))
        t.disco(x - r * 0.3, y - r * 0.3, r * 0.18, mistura(cor, (255, 220, 200), 0.6), 230)


def flor_caesalpinia(t, rnd, q):
    """Cacho de flores amarelas com a pétala central vermelha."""
    for i in range(20):
        r = 0.38 * math.sqrt((i + 0.5) / 20)
        th = i * 2.399963 + rnd.uniform(-0.3, 0.3)
        x, y = 0.5 + r * math.cos(th), 0.55 + r * math.sin(th) * 1.1
        t.linha([(0.5, 0.05), (x, y)], (108, 116, 52), 0.006)
        rr, rot = rnd.uniform(0.075, 0.10), rnd.uniform(0, 6.28)
        petalas(t, x, y, rr, 4, (246, 204, 30), rot, larg=0.72)
        t.folha((x, y), rot - math.tau / 8, rr * 0.85, rr * 0.5, (196, 36, 24), veios=0, barriga=0.62)


def flor_flamboyant(t, rnd, q):
    """Cacho largo de flores vermelho-alaranjadas de pétalas abertas."""
    for i in range(24):
        r = 0.40 * math.sqrt((i + 0.5) / 24)
        th = i * 2.399963 + rnd.uniform(-0.3, 0.3)
        x, y = 0.5 + r * math.cos(th), 0.5 + r * math.sin(th)
        t.linha([(0.5, 0.1), (x, y)], (110, 84, 40), 0.006)
        cor = mistura((210, 34, 14), (246, 110, 20), rnd.random() ** 1.5)
        rr, rot = rnd.uniform(0.085, 0.12), rnd.uniform(0, 6.28)
        petalas(t, x, y, rr, 4, cor, rot, larg=0.74)
        t.folha((x, y), rot + math.tau / 8, rr * 0.8, rr * 0.42, (238, 186, 110), veios=1)
        for k in range(3):
            a = rot + 0.5 + k * 0.4
            t.linha([(x, y), (x + math.cos(a) * rr, y + math.sin(a) * rr)], (228, 90, 40), 0.003)


# ---------------------------------------------------------------- cascas contínuas


def ruido(res, fx, fy, semente, oitavas=4):
    """Ruído de valor periódico (contínuo nas bordas), em [0, 1]."""
    rng = np.random.default_rng(semente)
    acc = np.zeros((res, res), dtype=np.float32)
    amp, total = 1.0, 0.0
    for o in range(oitavas):
        gx, gy = max(1, fx * 2**o), max(1, fy * 2**o)
        grade = rng.random((gy, gx)).astype(np.float32)
        x = np.arange(res, dtype=np.float32) / res * gx
        y = np.arange(res, dtype=np.float32) / res * gy
        ix, iy = x.astype(int), y.astype(int)
        tx, ty = x - ix, y - iy
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        a = grade[np.ix_(iy % gy, ix % gx)]
        b = grade[np.ix_(iy % gy, (ix + 1) % gx)]
        c = grade[np.ix_((iy + 1) % gy, ix % gx)]
        d = grade[np.ix_((iy + 1) % gy, (ix + 1) % gx)]
        acc += amp * ((a * (1 - tx) + b * tx) * (1 - ty[:, None]) + (c * (1 - tx) + d * tx) * ty[:, None])
        total += amp
        amp *= 0.55
    acc /= total
    return (acc - acc.min()) / (acc.max() - acc.min() + 1e-6)


def degrau(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def casca(nome, cor, alto, rugos, forca):
    Image.fromarray(np.clip(cor, 0, 255).astype(np.uint8), "RGB").save(os.path.join(OUT, nome + ".jpg"), "JPEG", quality=91, optimize=True)
    r = np.clip(rugos * 255, 40, 248).astype(np.uint8)
    Image.fromarray(np.dstack([r, r, r]), "RGB").save(os.path.join(OUT, nome + "_roughness.jpg"), "JPEG", quality=90, optimize=True)
    normal(alto.astype(np.float32), forca, True).save(os.path.join(OUT, nome + "_normal.png"), optimize=True)


def c3(c):
    return np.array(c, dtype=np.float32)


def cascas():
    n = RES
    y = (np.arange(n, dtype=np.float32) / n)[:, None]
    x = (np.arange(n, dtype=np.float32) / n)[None, :]
    fino = ruido(n, 48, 24, 2)

    f = ruido(n, 22, 4, 11)
    sulco = degrau(0.30, 0.62, f) * 0.8 + 0.2 * fino
    cor = c3((46, 38, 30)) + (c3((138, 122, 102)) - c3((46, 38, 30))) * sulco[..., None]
    liquen = degrau(0.70, 0.86, ruido(n, 5, 5, 12))[..., None] * 0.35
    casca("tronco_rugoso", cor * (1 - liquen) + c3((132, 140, 112)) * liquen, sulco, 0.92 - 0.14 * sulco, 9.0)

    aneis = np.abs(np.sin((y * 13 + 0.5 * ruido(n, 4, 6, 21)) * math.pi))
    placas = degrau(0.32, 0.6, ruido(n, 14, 14, 22))
    h = 0.55 * degrau(0.05, 0.35, aneis) + 0.3 * placas + 0.15 * fino
    cor = c3((40, 32, 27)) + (c3((124, 102, 84)) - c3((40, 32, 27))) * h[..., None]
    casca("tronco_araucaria", cor, h, 0.93 - 0.1 * h, 9.0)

    m = ruido(n, 6, 9, 31)
    cor = c3((150, 140, 124)) * (0.82 + 0.3 * m[..., None]) * (0.92 + 0.16 * fino[..., None])
    casca("tronco_liso", cor, 0.6 * m + 0.4 * fino, 0.72 + 0.1 * fino, 2.5)

    m = ruido(n, 7, 5, 41)
    k = ruido(n, 9, 7, 42)
    cor = np.where((m > 0.62)[..., None], c3((198, 172, 140)), np.where((k > 0.58)[..., None], c3((142, 110, 88)), c3((170, 150, 128))))
    cor = cor * (0.9 + 0.2 * fino[..., None])
    casca("tronco_mosqueado", cor, 0.5 * degrau(0.6, 0.64, m) + 0.2 * degrau(0.56, 0.6, k) + 0.1 * fino, 0.55 + 0.15 * fino, 4.0)

    tiras = ruido(n, 12, 2, 51)
    solta = degrau(0.55, 0.66, ruido(n, 9, 2, 52))
    cor = c3((204, 194, 172)) * (0.86 + 0.24 * tiras[..., None])
    cor = cor * (1 - solta[..., None]) + c3((160, 122, 92)) * (0.85 + 0.3 * fino[..., None]) * solta[..., None]
    casca("tronco_eucalipto", cor, 0.7 * solta + 0.3 * tiras, 0.62 + 0.2 * solta, 4.0)

    anel = np.abs(np.sin((y * 15 + 0.22 * ruido(n, 5, 3, 61)) * math.pi))
    fibra = ruido(n, 90, 6, 62)
    h = 0.7 * degrau(0.0, 0.45, anel) + 0.3 * fibra
    cor = c3((78, 66, 52)) + (c3((168, 154, 130)) - c3((78, 66, 52))) * h[..., None]
    casca("tronco_coqueiro", cor, h, 0.88 - 0.08 * h, 6.0)

    torc = (x * 9 + 2.6 * ruido(n, 4, 3, 71) + 0.6 * np.sin(y * math.tau * 2)) % 1.0
    fio = np.abs(torc - 0.5) * 2
    h = 0.34 * degrau(0.1, 0.8, fio) + 0.40 * ruido(n, 22, 6, 72) + 0.26 * ruido(n, 9, 14, 73)
    cor = c3((72, 66, 56)) + (c3((164, 156, 138)) - c3((72, 66, 56))) * h[..., None]
    casca("tronco_oliveira", cor, h, 0.9 - 0.1 * h, 9.0)

    base = ruido(n, 16, 6, 81)
    h = 0.35 * base + 0.15 * fino
    cor = c3((106, 86, 70)) * (0.78 + 0.45 * base[..., None]) * (0.9 + 0.2 * fino[..., None])
    rnd = random.Random(82)
    yy, xx = np.meshgrid(np.arange(n), np.arange(n), indexing="ij")
    for _ in range(150):
        px, py, r = rnd.randrange(n), rnd.randrange(n), rnd.uniform(9, 17)
        dx = np.minimum(np.abs(xx - px), n - np.abs(xx - px))
        dy = np.minimum(np.abs(yy - py), n - np.abs(yy - py))
        cone = np.clip(1 - np.hypot(dx, dy) / r, 0, 1)
        h = np.maximum(h, cone)
        cor = cor * (1 - 0.6 * (cone > 0.45)[..., None])
    casca("tronco_espinhos", cor, h, 0.85 - 0.1 * h, 8.0)

    # Casca dos frutos grandes (coco e manga), com transição de cor no comprimento.
    for nome, a, b in (("coco_verde", (116, 138, 44), (170, 150, 60)), ("manga_casca", (104, 128, 40), (206, 112, 40))):
        t = degrau(0.3, 0.8, ruido(n, 3, 2, 91 if nome == "coco_verde" else 92))
        cor = (c3(a) + (c3(b) - c3(a)) * t[..., None]) * (0.9 + 0.2 * ruido(n, 30, 30, 93)[..., None])
        Image.fromarray(np.clip(cor, 0, 255).astype(np.uint8), "RGB").save(os.path.join(OUT, nome + ".jpg"), "JPEG", quality=91)
        r = np.full((n, n, 3), 96, dtype=np.uint8)
        Image.fromarray(r, "RGB").save(os.path.join(OUT, nome + "_roughness.jpg"), "JPEG", quality=90)


FOLHAS = {
    "folha_araucaria": (agulhas_araucaria, 0.52, False),
    "folha_flamboyant": (bipinada(0.34, 13, 0.050, 0.020, ((86, 128, 36), (132, 168, 52))), 0.55, True),
    "folha_sibipiruna": (bipinada(0.32, 10, 0.062, 0.030, ((46, 84, 30), (82, 118, 38)), pinas=12), 0.48, True),
    "folha_jacaranda": (bipinada(0.33, 14, 0.052, 0.016, ((62, 98, 40), (102, 132, 54)), abre=0.85), 0.55, True),
    "folha_carvalho": (simples(9, 0.24, 0.15, ((40, 76, 28), (80, 114, 38)), lobos=4), 0.55, True),
    "folha_eucalipto": (eucalipto, 0.45, True),
    "folha_mangueira": (roseta(17, 0.46, 0.105, ((22, 58, 24), (62, 98, 32)), haste=0.42), 0.30, True),
    "folha_chorao": (chorao, 0.50, True),
    "folha_oliveira": (simples(16, 0.15, 0.040, ((98, 116, 78), (164, 178, 140)), ramos=4), 0.55, False),
    "folha_manaca": (simples(10, 0.21, 0.092, ((44, 92, 34), (90, 134, 46))), 0.42, True),
    "folha_reseda": (simples(13, 0.15, 0.090, ((66, 108, 34), (118, 150, 46)), ponta=0.8), 0.45, True),
    "folha_jasmim_manga": (roseta(12, 0.46, 0.155, ((54, 102, 36), (100, 144, 52)), haste=0.40, ponta=1.5), 0.34, True),
    "folha_pitangueira": (simples(13, 0.15, 0.080, ((46, 98, 30), (112, 150, 48)), ramos=4), 0.28, True),
    "folha_pau_brasil": (bipinada(0.30, 6, 0.095, 0.055, ((36, 80, 36), (78, 120, 48)), pinas=9), 0.36, True),
    "folha_cipreste": (escamas_cipreste, 0.60, False),
    "folha_pinheiro": (tufos_pinheiro, 0.50, False),
    "folha_bordo": (bordo, 0.48, False),
    "folha_coqueiro": (foliolo_coqueiro, 0.34, False),
}

FLORES = {
    "flor_flamboyant": flor_flamboyant,
    "flor_sibipiruna": espigas((240, 172, 0), (150, 122, 16)),
    "flor_jacaranda": campanulas,
    "flor_manaca": flores([(255, 250, 255), (250, 150, 236), (232, 90, 224), (188, 72, 224), (150, 84, 236)], 30, 0.088, (244, 206, 60), folhas=((44, 92, 34), (90, 134, 46))),
    "flor_reseda": crespas,
    "flor_jasmim_manga": flor_jasmim,
    "flor_pitanga": frutos_pitanga,
    "flor_pau_brasil": flor_caesalpinia,
}


# Estas são refeitas por gerar_texturas_copa_densa.py (ficam na lista para as sementes das outras não mudarem).
NA_COPA_DENSA = {"folha_oliveira", "folha_mangueira", "folha_manaca", "folha_reseda", "flor_manaca", "flor_reseda"}


def main():
    pedidos = set(sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    for i, (nome, (fn, rugos, velho)) in enumerate(FOLHAS.items()):
        if (not pedidos or nome in pedidos) and nome not in NA_COPA_DENSA:
            atlas(nome, fn, rugos=rugos, semente=101 + i, velho=velho)
            print(nome, flush=True)
    for i, (nome, fn) in enumerate(FLORES.items()):
        if (not pedidos or nome in pedidos) and nome not in NA_COPA_DENSA:
            atlas(nome, fn, rugos=0.55, semente=201 + i, velho=False)
            print(nome, flush=True)
    if not pedidos or "cascas" in pedidos:
        cascas()
        print("cascas", flush=True)


if __name__ == "__main__":
    main()
