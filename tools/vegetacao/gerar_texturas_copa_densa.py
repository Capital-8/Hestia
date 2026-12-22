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

GALHO = (54, 46, 34)
TONS = ((0.82, 0.82, 0.82), (0.78, 0.84, 0.76), (0.66, 0.73, 0.62), (0.42, 0.48, 0.40))


def raminho_carvalho(t, rnd, q):
    """Ramo com raminhos laterais; as folhas saem em buquês nas pontas, com vãos entre eles (como no carvalho)."""
    eixo = base.raminho(t, rnd, y1=0.78, amp=0.06, larg=0.007, cor=GALHO)
    pontas = [(eixo[-1], math.pi / 2)]
    for k in range(12):
        lado = 1 if k % 2 == 0 else -1
        bx, by = base.no_eixo(eixo, 0.06 + 0.078 * k)
        a = math.pi / 2 - lado * rnd.uniform(0.75, 1.3)
        c = rnd.uniform(0.28, 0.44) * (1 - 0.45 * k / 12)
        pts = [(bx + math.cos(a) * c * i / 5, by + math.sin(a) * c * i / 5 + 0.05 * (i / 5) ** 2) for i in range(6)]
        t.linha(pts, GALHO, 0.0036)
        pontas.append((pts[-1], a))
        m = base.no_eixo(pts, 0.55)
        a2 = a + rnd.choice((-1, 1)) * rnd.uniform(0.6, 0.9)
        fim = (m[0] + math.cos(a2) * c * 0.38, m[1] + math.sin(a2) * c * 0.38)
        t.linha([m, fim], GALHO, 0.0030)
        pontas.append((fim, a2))
    rnd.shuffle(pontas)
    for i, ((x, y), dirr) in enumerate(pontas):
        fundo = 0.70 + 0.36 * i / len(pontas)
        nf = rnd.randint(7, 9)
        for j in range(nf):
            a = dirr + (j / (nf - 1) - 0.5) * 3.4 + rnd.uniform(-0.2, 0.2)
            cor = base.mistura((60, 72, 42), (84, 92, 58), rnd.random())
            if rnd.random() < 0.04:
                cor = (100, 92, 56)
            cor = tuple(c * min(fundo, 1.0) * rnd.uniform(0.90, 1.06) * TONS[q][n] for n, c in enumerate(cor))
            c = rnd.uniform(0.050, 0.076)
            t.folha((x, y), a, c, c * 0.50, cor, barriga=0.62, lobos=3, curva=rnd.uniform(-0.25, 0.25), veios=2, nervura=1.08)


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
            cor = tuple(v * (0.82 + 0.42 * s) * TONS[q][j] * 1.2 for j, v in enumerate(cor))
            t.folha(base.no_eixo(pts, min(1, s)), ang, rnd.uniform(0.055, 0.085), 0.011, cor, barriga=0.3, veios=0, nervura=1.15)


def casca_araucaria():
    """Casca cinza-esverdeada com anéis marcados e manchas de líquen."""
    n = base.RES
    y = (np.arange(n, dtype=np.float32) / n)[:, None]
    fino = base.ruido(n, 48, 24, 61)
    aneis = np.abs(np.sin((y * 9 + 0.35 * base.ruido(n, 4, 6, 62)) * math.pi))
    anel = base.degrau(0.04, 0.34, aneis)
    placas = base.degrau(0.30, 0.66, base.ruido(n, 16, 12, 63))
    h = 0.55 * anel + 0.28 * placas + 0.17 * fino
    escuro, claro = base.c3((46, 48, 40)), base.c3((128, 134, 116))
    cor = escuro + (claro - escuro) * h[..., None]
    liquen = base.degrau(0.62, 0.84, base.ruido(n, 6, 5, 64))[..., None] * 0.45
    base.casca("tronco_araucaria_cinza", cor * (1 - liquen) + base.c3((142, 156, 126)) * liquen, h, 0.93 - 0.1 * h, 9.0)
    im = np.asarray(Image.open(base.os.path.join(base.OUT, "tronco_araucaria_cinza.jpg")), dtype=float)
    print("casca #%02x%02x%02x" % tuple(int(v) for v in im.reshape(-1, 3).mean(0)))


def _tom(cor, q, fundo=1.0, k=1.0):
    return tuple(c * fundo * k * TONS[q][n] for n, c in enumerate(cor))


def _leque(t, rnd, q, ramos, desenhar_ramo):
    """Ramo central com raminhos laterais: devolve cada um para receber as folhas."""
    eixo = base.raminho(t, rnd, y1=0.86, amp=0.05, larg=0.008, cor=GALHO)
    desenhar_ramo(eixo, 0)
    for k in range(ramos):
        lado = 1 if k % 2 == 0 else -1
        bx, by = base.no_eixo(eixo, 0.04 + 0.66 * k / ramos)
        a = math.pi / 2 - lado * rnd.uniform(0.55, 1.05)
        c = rnd.uniform(0.30, 0.42) * (1 - 0.3 * k / ramos)
        pts = [(bx + math.cos(a) * c * i / 5, by + math.sin(a) * c * i / 5 + 0.03 * (i / 5) ** 2) for i in range(6)]
        t.linha(pts, GALHO, 0.004)
        desenhar_ramo(pts, k + 1)


def raminho_oliveira(t, rnd, q):
    """Folhas miúdas e estreitas aos pares; metade mostra o verso prateado."""

    def ramo(pts, k):
        n = 13
        for i in range(n):
            s = 0.08 + 0.92 * (i + 0.5) / n
            p = base.no_eixo(pts, min(1, s))
            a0 = math.atan2(pts[-1][1] - pts[0][1], pts[-1][0] - pts[0][0])
            for lado in (1, -1):
                verso = rnd.random() < 0.55
                cor = base.mistura((170, 164, 172), (196, 190, 198), rnd.random()) if verso else base.mistura((132, 124, 126), (158, 150, 148), rnd.random())
                a = a0 + lado * rnd.uniform(0.45, 1.05)
                t.folha(p, a, rnd.uniform(0.075, 0.100), 0.020, _tom(cor, q, k=rnd.uniform(0.92, 1.06)), barriga=0.55, veios=0, nervura=1.12)

    _leque(t, rnd, q, 7, ramo)


def raminho_mangueira(t, rnd, q):
    """Folhas compridas e pontudas ao longo do ramo, voltadas para a ponta, com um tufo terminal (sem forma de mão)."""

    def ramo(pts, k):
        a0 = math.atan2(pts[-1][1] - pts[0][1], pts[-1][0] - pts[0][0])
        n = 5 if k == 0 else 3
        for i in range(n):
            s = 0.10 + 0.90 * (i + rnd.random() * 0.5) / n
            p = base.no_eixo(pts, min(1, s))
            lado = 1 if i % 2 == 0 else -1
            a = a0 + lado * rnd.uniform(0.35, 1.0)
            cor = base.mistura((62, 98, 40), (112, 146, 56), rnd.random())
            if rnd.random() < 0.035:
                cor = (118, 92, 48)  # brotação nova, acobreada
            c = rnd.uniform(0.30, 0.38)
            limite = (0.985 - p[1]) / max(0.25, math.sin(a)) if math.sin(a) > 0 else c
            t.folha(p, a, min(c, max(0.10, limite)), c * 0.19, _tom(cor, q, k=rnd.uniform(0.9, 1.08)), barriga=0.42, ponta=1.6, curva=rnd.uniform(-0.3, 0.3), veios=5, nervura=1.3)

    _leque(t, rnd, q, 5, ramo)


def _folhagem_oval(cores, comp, larg, n, veios):
    def f(t, rnd, q):
        def ramo(pts, k):
            a0 = math.atan2(pts[-1][1] - pts[0][1], pts[-1][0] - pts[0][0])
            for i in range(n):
                s = 0.08 + 0.92 * (i + rnd.random() * 0.5) / n
                lado = 1 if i % 2 == 0 else -1
                cor = base.mistura(*cores, rnd.random())
                c = comp * rnd.uniform(0.8, 1.12)
                t.folha(base.no_eixo(pts, min(1, s)), a0 + lado * rnd.uniform(0.5, 1.15), c, c * larg, _tom(cor, q, k=rnd.uniform(0.92, 1.06)), veios=veios, curva=rnd.uniform(-0.15, 0.15), nervura=1.2)
            t.folha(pts[-1], a0, comp * 0.8, comp * larg * 0.8, _tom(cores[1], q), veios=veios)

        _leque(t, rnd, q, 6, ramo)

    return f


def flores_manaca(t, rnd, q):
    """Flores de cinco pétalas, cada uma de uma cor só (branca, rosa ou roxa), sem folhas misturadas."""
    lugares = [(0.5, 0.52), (0.27, 0.70), (0.72, 0.73), (0.22, 0.38), (0.76, 0.40), (0.50, 0.82), (0.50, 0.22), (0.33, 0.17), (0.70, 0.18)]
    rnd.shuffle(lugares)
    cores = [(252, 246, 252), (246, 140, 214), (176, 66, 200), (176, 66, 200), (224, 92, 204)]
    for i, (x, y) in enumerate(lugares):
        x, y = x + rnd.uniform(-0.04, 0.04), y + rnd.uniform(-0.04, 0.04)
        cor = cores[(i + q) % len(cores)]
        r = rnd.uniform(0.135, 0.165)
        base.petalas(t, x, y, r, 5, cor, rnd.uniform(0, 6.28), larg=0.86)
        t.disco(x, y, r * 0.17, (250, 214, 64), 200)


def cacho_reseda(t, rnd, q):
    """Cacho cônico e cheio de flores crespas, em pompons claros e bem separados."""
    t.linha([(0.5, 0.02), (0.5, 0.80)], (150, 76, 92), 0.014)
    pompons = [(0.50, 0.90, 0.075)]
    for y, meia, n in ((0.76, 0.14, 2), (0.61, 0.24, 3), (0.45, 0.31, 4), (0.29, 0.30, 4), (0.16, 0.17, 2)):
        for k in range(n):
            pompons.append((0.5 - meia + 2 * meia * k / max(1, n - 1) + rnd.uniform(-0.03, 0.03), y + rnd.uniform(-0.045, 0.045), rnd.uniform(0.074, 0.098)))
    rnd.shuffle(pompons)
    for x, y, r in pompons:
        t.linha([(0.5, max(0.04, y - 0.14)), (x, y)], (150, 76, 92), 0.006)
        cor = base.mistura((228, 64, 150), (246, 126, 192), rnd.random())
        for _ in range(34):
            a, d = rnd.uniform(0, 6.28), r * math.sqrt(rnd.random())
            px, py = x + math.cos(a) * d, y + math.sin(a) * d
            claro = 0.9 + 0.22 * (1 - d / r) + rnd.uniform(-0.05, 0.08)
            t.disco(px, py, rnd.uniform(0.016, 0.026), tuple(min(255, v * claro) for v in cor), 110 + rnd.randrange(90))


DENSAS = {
    "folha_oliveira": (raminho_oliveira, 0.70, 51),
    "folha_mangueira": (raminho_mangueira, 0.55, 61),
    "folha_manaca": (_folhagem_oval(((60, 104, 42), (112, 150, 58)), 0.125, 0.46, 8, 2), 0.74, 71),
    "folha_reseda": (_folhagem_oval(((82, 118, 42), (134, 162, 60)), 0.098, 0.58, 10, 1), 0.74, 81),
    "folha_oiti": (_folhagem_oval(((58, 98, 40), (104, 142, 58)), 0.12, 0.50, 8, 2), 0.82, 101),
    "folha_jabuticabeira": (_folhagem_oval(((68, 108, 34), (124, 154, 52)), 0.11, 0.38, 10, 1), 0.78, 111),
}
FLORES_DENSAS = {"flor_manaca": (flores_manaca, 91), "flor_reseda": (cacho_reseda, 95)}


def cor_media(nome):
    im = np.asarray(Image.open(base.os.path.join(base.OUT, nome + ".png")), dtype=float)
    m = im[..., 3] > 110
    print(nome, "#%02x%02x%02x" % tuple(int(v) for v in im[m][:, :3].mean(0)), "cobertura %.2f" % m.mean())


if __name__ == "__main__":
    pedidos = set(base.sys.argv[1:])
    if not pedidos or "carvalho" in pedidos:
        base.atlas("folha_carvalho_copa", raminho_carvalho, rugos=0.84, forca=2.0, semente=31, velho=False)
        cor_media("folha_carvalho_copa")
    if not pedidos or "araucaria" in pedidos:
        casca_araucaria()
        base.atlas("folha_araucaria_copa", ramo_araucaria, rugos=0.80, forca=2.0, semente=41, velho=False)
    for nome, (fn, rugos, semente) in DENSAS.items():
        if not pedidos or nome in pedidos:
            base.atlas(nome, fn, rugos=rugos, forca=2.0, semente=semente, velho=False)
            cor_media(nome)
    for nome, (fn, semente) in FLORES_DENSAS.items():
        if not pedidos or nome in pedidos:
            base.atlas(nome, fn, rugos=0.7, forca=1.5, semente=semente, velho=False)
            cor_media(nome)
