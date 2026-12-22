#!/usr/bin/env python3
"""Raminhos densos (muitas folhas pequenas) para as árvores-modelo. Tudo desenhado por este script.

Atlas 2×2: 0 e 1 = folhas ao sol; 2 = meia-sombra; 3 = interior da copa (escuro). O gerador escolhe o quadrante pela
profundidade na copa: é a oclusão própria da árvore, sem custo no sombreador.

Uso: python3 tools/vegetacao/gerar_texturas_copa_densa.py   (precisa de numpy e Pillow)
"""

import math
import random

import numpy as np
from PIL import Image

import gerar_texturas_especies_novas as base

TONS = ((1.0, 1.0, 1.0), (0.93, 1.0, 0.90), (0.70, 0.76, 0.66), (0.40, 0.46, 0.38))


def raminho_carvalho(t, rnd, q):
    """Ramo com raminhos laterais; as folhas saem em buquês nas pontas, com vãos entre eles (como no carvalho)."""
    eixo = base.raminho(t, rnd, y1=0.78, amp=0.06, larg=0.008)
    pontas = [(eixo[-1], math.pi / 2)]
    for k in range(9):
        lado = 1 if k % 2 == 0 else -1
        bx, by = base.no_eixo(eixo, 0.10 + 0.10 * k)
        a = math.pi / 2 - lado * rnd.uniform(0.75, 1.2)
        c = rnd.uniform(0.24, 0.40) * (1 - 0.45 * k / 9)
        pts = [(bx + math.cos(a) * c * i / 5, by + math.sin(a) * c * i / 5 + 0.05 * (i / 5) ** 2) for i in range(6)]
        t.linha(pts, base.GALHO, 0.0042)
        pontas.append((pts[-1], a))
        m = base.no_eixo(pts, 0.55)
        a2 = a + rnd.choice((-1, 1)) * rnd.uniform(0.6, 0.9)
        fim = (m[0] + math.cos(a2) * c * 0.38, m[1] + math.sin(a2) * c * 0.38)
        t.linha([m, fim], base.GALHO, 0.0035)
        pontas.append((fim, a2))
    rnd.shuffle(pontas)
    for i, ((x, y), dirr) in enumerate(pontas):
        fundo = 0.70 + 0.36 * i / len(pontas)
        nf = rnd.randint(6, 8)
        for j in range(nf):
            a = dirr + (j / (nf - 1) - 0.5) * 3.4 + rnd.uniform(-0.2, 0.2)
            cor = base.mistura((62, 76, 42), (100, 108, 66), rnd.random())
            if rnd.random() < 0.04:
                cor = (122, 112, 66)
            cor = tuple(c * fundo * rnd.uniform(0.86, 1.12) * TONS[q][n] for n, c in enumerate(cor))
            c = rnd.uniform(0.062, 0.092)
            t.folha((x, y), a, c, c * 0.50, cor, barriga=0.62, lobos=3, curva=rnd.uniform(-0.25, 0.25), veios=2, nervura=1.22)


def ramo_araucaria(t, rnd, q):
    """Escova: cinco ramos curtos em leque, cada um coberto de acículas curtas e finas em toda a volta."""
    for k in (0, 4, 1, 3, 2):
        a = math.pi / 2 + (k - 2) * 0.36 + rnd.uniform(-0.06, 0.06)
        c = 0.86 - 0.07 * abs(k - 2) + rnd.uniform(-0.05, 0.03)
        pts = [(0.5 + math.cos(a) * c * i / 8, 0.02 + math.sin(a) * c * i / 8) for i in range(9)]
        t.linha(pts, (58, 60, 38), 0.022)
        n = 300
        for i in range(n):
            s = 0.08 + 0.92 * i / n
            ang = a + rnd.choice((-1, 1)) * rnd.uniform(0.15, 1.15) * (1.1 - 0.5 * s)
            cor = base.mistura((34, 54, 34), (78, 98, 56), rnd.random())
            cor = tuple(v * (0.75 + 0.35 * s) * TONS[q][j] for j, v in enumerate(cor))
            t.folha(base.no_eixo(pts, min(1, s)), ang, rnd.uniform(0.055, 0.085), 0.011, cor, barriga=0.3, veios=0, nervura=1.15)


if __name__ == "__main__":
    base.atlas("folha_carvalho_copa", raminho_carvalho, rugos=0.84, forca=2.0, semente=31, velho=False)
    im = np.asarray(Image.open(base.os.path.join(base.OUT, "folha_carvalho_copa.png")), dtype=float)
    m = im[..., 3] > 110
    print("cor média #%02x%02x%02x" % tuple(int(v) for v in im[m][:, :3].mean(0)), "cobertura", m.mean())
    base.atlas("folha_araucaria_copa", ramo_araucaria, rugos=0.80, forca=2.0, semente=41, velho=False)
