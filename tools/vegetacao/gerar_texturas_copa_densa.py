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

TONS = ((1.0, 1.0, 1.0), (0.93, 1.0, 0.90), (0.72, 0.78, 0.74), (0.46, 0.52, 0.50))


def raminho_carvalho(t, rnd, q):
    eixo = base.raminho(t, rnd, y1=0.80, amp=0.05, larg=0.010)
    ramos = [eixo]
    for k in range(8):
        lado = 1 if k % 2 == 0 else -1
        bx, by = base.no_eixo(eixo, 0.06 + 0.115 * k)
        a = math.pi / 2 - lado * rnd.uniform(0.55, 1.05)
        c = rnd.uniform(0.26, 0.40) * (1 - 0.35 * k / 8)
        ramos.append([(bx + math.cos(a) * c * i / 5, by + math.sin(a) * c * i / 5 + 0.05 * (i / 5) ** 2) for i in range(6)])
    folhas = []
    for pts in ramos:
        base_n = 13 if pts is eixo else 9
        for i in range(base_n):
            s = 0.15 + 0.85 * (i + rnd.random()) / base_n
            p = base.no_eixo(pts, min(1, s))
            lado = 1 if i % 2 == 0 else -1
            folhas.append((p, math.pi / 2 - lado * rnd.uniform(0.2, 1.5)))
        folhas.append((pts[-1], math.pi / 2 + rnd.uniform(-0.7, 0.7)))
    for pts in ramos[1:]:
        t.linha(pts, base.GALHO, 0.005)
    rnd.shuffle(folhas)
    n = len(folhas)
    for i, (p, a) in enumerate(folhas):
        # as de trás são mais escuras: o raminho tem profundidade
        fundo = 0.62 + 0.45 * i / n
        cor = base.mistura((52, 82, 30), (92, 118, 44), rnd.random())
        if rnd.random() < 0.05:
            cor = (128, 122, 52)
        cor = tuple(c * fundo * TONS[q][j] for j, c in enumerate(cor))
        c = rnd.uniform(0.115, 0.165)
        t.folha(p, a, c, c * 0.62, cor, barriga=0.6, lobos=4, curva=rnd.uniform(-0.2, 0.2), veios=3, nervura=1.2)


if __name__ == "__main__":
    base.atlas("folha_carvalho_copa", raminho_carvalho, rugos=0.58, forca=3.0, semente=31, velho=False)
    im = np.asarray(Image.open(base.os.path.join(base.OUT, "folha_carvalho_copa.png")), dtype=float)
    m = im[..., 3] > 110
    print("cor média #%02x%02x%02x" % tuple(int(v) for v in im[m][:, :3].mean(0)), "cobertura", m.mean())
