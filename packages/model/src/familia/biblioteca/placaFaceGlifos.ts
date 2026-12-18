/*
 * Letras das placas: sem serifa reta de peso uniforme, desenhada aqui em contornos (maiúsculas, algarismos, pontuação básica
 * e acentos dos sete idiomas). Cada letra é uma lista de polígonos (contorno e furos) em unidades de fonte: altura da
 * maiúscula = 1, x de 0 à largura da letra. Usada só nas faces das placas.
 */
import type { PontoFace } from './placaFaceTipos.ts';

/** Espessura das hastes em relação à altura da maiúscula (negrito de sinalização). */
export const ESPESSURA_FONTE = 0.19;
/** Espaço comum entre duas letras. */
export const ESPACO = 0.11;

const E = ESPESSURA_FONTE;
const M = E / 2;

export interface PoligonoGlifo {
  pontos: PontoFace[];
  furos?: PontoFace[][];
}

export interface Glifo {
  largura: number;
  formas: PoligonoGlifo[];
}

const pol = (...pontos: PontoFace[]): PoligonoGlifo => ({ pontos });
const ret = (x0: number, y0: number, x1: number, y1: number): PoligonoGlifo => pol([x0, y0], [x1, y0], [x1, y1], [x0, y1]);

/** Arco de elipse amostrado (graus, anti-horário), um ponto a cada 7,5 graus. */
function arco(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): PontoFace[] {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 7.5));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as PontoFace;
  });
}

/** Faixa em arco de elipse, da borda externa (rx, ry) para dentro. */
function faixa(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): PoligonoGlifo {
  return pol(...arco(cx, cy, rx, ry, a0, a1), ...arco(cx, cy, rx - E, ry - E, a1, a0));
}

/** Anel de elipse fechado. */
function anelGlifo(cx: number, cy: number, rx: number, ry: number, peso = E): PoligonoGlifo {
  return { pontos: arco(cx, cy, rx, ry, 0, 360).slice(1), furos: [arco(cx, cy, rx - peso, ry - peso, 0, 360).slice(1)] };
}

/** Barriga de B, D, P e R: reta à esquerda, em cima e embaixo; arredondada à direita, com o miolo vazado. */
function barriga(x1: number, y0: number, y1: number, rx: number): PoligonoGlifo {
  const cy = (y0 + y1) / 2;
  const ry = (y1 - y0) / 2;
  const cx = x1 - rx;
  return {
    pontos: [[0, y0], ...arco(cx, cy, rx, ry, -90, 90), [0, y1]],
    furos: [[[E, y0 + E], ...arco(cx, cy, Math.max(rx - E, 0.02), ry - E, -90, 90), [E, y1 - E]]],
  };
}

type Curva = readonly [PontoFace, PontoFace, PontoFace];

/** Caminho de Béziers cúbicas amostrado: ponto inicial e, para cada trecho, dois controles e o fim. */
function curvas(inicio: PontoFace, ...trechos: Curva[]): PontoFace[] {
  const saida: PontoFace[] = [inicio];
  let p0 = inicio;
  for (const [c1, c2, p3] of trechos) {
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const u = 1 - t;
      const em = (k: 0 | 1): number => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p3[k];
      saida.push([em(0), em(1)]);
    }
    p0 = p3;
  }
  return saida;
}

/** Contorno de largura constante em volta de um caminho aberto (pontas retas, perpendiculares ao caminho). */
function traco(caminho: readonly PontoFace[], peso = E): PoligonoGlifo {
  const normais: PontoFace[] = [];
  for (let i = 0; i + 1 < caminho.length; i++) {
    const a = caminho[i]!;
    const b = caminho[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    normais.push([-(b[1] - a[1]) / len, (b[0] - a[0]) / len]);
  }
  const lado = (sinalLado: 1 | -1): PontoFace[] =>
    caminho.map((p, i) => {
      const n1 = normais[Math.max(i - 1, 0)]!;
      const n2 = normais[Math.min(i, normais.length - 1)]!;
      // Esquina: a bissetriz, alongada para o contorno manter a largura (limitada nas esquinas fechadas).
      const mx = n1[0] + n2[0];
      const my = n1[1] + n2[1];
      const len = Math.hypot(mx, my) || 1;
      const cos = Math.max((mx * n1[0] + my * n1[1]) / len, 0.5);
      const k = (sinalLado * peso) / 2 / cos / len;
      return [p[0] + mx * k, p[1] + my * k] as PontoFace;
    });
  return pol(...lado(1), ...lado(-1).reverse());
}

const glifo = (largura: number, ...formas: PoligonoGlifo[]): Glifo => ({ largura, formas });

/** Meia volta (o 9 é o 6 de cabeça para baixo). */
function virar(g: Glifo): Glifo {
  const gira = (pts: PontoFace[]): PontoFace[] => pts.map(([x, y]) => [g.largura - x, 1 - y] as PontoFace);
  return { largura: g.largura, formas: g.formas.map((f) => ({ pontos: gira(f.pontos), ...(f.furos ? { furos: f.furos.map(gira) } : {}) })) };
}

const SEIS = glifo(
  0.68,
  anelGlifo(0.34, 0.325, 0.34, 0.325),
  traco(curvas([M, 0.33], [[M, 0.72], [0.17, 1 - M], [0.37, 1 - M]], [[0.5, 1 - M], [0.56, 0.86], [0.57, 0.77]])),
);

const BASE: Record<string, Glifo> = {
  A: glifo(0.88, {
    pontos: [[0, 0], [0.335, 1], [0.545, 1], [0.88, 0], [0.67, 0], [0.603, 0.2], [0.277, 0.2], [0.21, 0]],
    furos: [[[0.341, 0.39], [0.539, 0.39], [0.44, 0.69]]],
  }),
  B: glifo(0.77, barriga(0.72, 0.405, 1, 0.25), barriga(0.77, 0, 0.595, 0.27)),
  C: glifo(0.82, faixa(0.45, 0.5, 0.45, 0.5, 38, 322)),
  D: glifo(0.8, barriga(0.8, 0, 1, 0.44)),
  E: glifo(0.7, ret(0, 0, E, 1), ret(0, 1 - E, 0.69, 1), ret(0, 0.42, 0.64, 0.42 + E), ret(0, 0, 0.7, E)),
  F: glifo(0.66, ret(0, 0, E, 1), ret(0, 1 - E, 0.66, 1), ret(0, 0.42, 0.59, 0.42 + E)),
  G: glifo(0.9, faixa(0.45, 0.5, 0.45, 0.5, 40, 360), ret(0.46, 0.34, 0.9, 0.34 + E), ret(0.9 - E, 0.08, 0.9, 0.5)),
  H: glifo(0.78, ret(0, 0, E, 1), ret(0.78 - E, 0, 0.78, 1), ret(0, 0.41, 0.78, 0.41 + E)),
  I: glifo(E, ret(0, 0, E, 1)),
  J: glifo(0.62, pol([0.62 - E, 1], [0.62, 1], ...arco(0.31, 0.31, 0.31, 0.31, 0, -180), ...arco(0.31, 0.31, 0.31 - E, 0.31 - E, -180, 0))),
  K: glifo(0.86, ret(0, 0, E, 1), pol([E - 0.02, 0.51], [0.59, 1], [0.84, 1], [0.47, 0.565], [0.86, 0], [0.63, 0], [0.33, 0.41], [E - 0.02, 0.22])),
  L: glifo(0.64, ret(0, 0, E, 1), ret(0, 0, 0.64, E)),
  M: glifo(0.98, pol([0, 0], [0, 1], [0.27, 1], [0.49, 0.34], [0.71, 1], [0.98, 1], [0.98, 0], [0.8, 0], [0.8, 0.74], [0.57, 0], [0.41, 0], [0.18, 0.74], [0.18, 0])),
  N: glifo(0.8, pol([0, 0], [0, 1], [0.22, 1], [0.61, 0.36], [0.61, 1], [0.8, 1], [0.8, 0], [0.58, 0], [0.19, 0.64], [0.19, 0])),
  O: glifo(0.9, anelGlifo(0.45, 0.5, 0.45, 0.5)),
  P: glifo(0.73, ret(0, 0, E, 1), barriga(0.73, 0.4, 1, 0.27)),
  Q: glifo(0.92, anelGlifo(0.45, 0.5, 0.45, 0.5), pol([0.47, 0.25], [0.61, 0.37], [0.92, 0.07], [0.79, -0.05])),
  R: glifo(0.79, ret(0, 0, E, 1), barriga(0.76, 0.4, 1, 0.26), pol([0.37, 0.46], [0.59, 0.46], [0.79, 0], [0.57, 0])),
  S: glifo(
    0.76,
    traco(
      curvas(
        [0.76 - M - 0.01, 0.7],
        [[0.64, 0.85], [0.54, 1 - M], [0.38, 1 - M]],
        [[0.22, 1 - M], [M + 0.02, 0.86], [M + 0.02, 0.73]],
        [[M + 0.02, 0.58], [0.23, 0.55], [0.39, 0.51]],
        [[0.57, 0.47], [0.76 - M, 0.43], [0.76 - M, 0.28]],
        [[0.76 - M, 0.15], [0.55, M], [0.38, M]],
        [[0.22, M], [0.11, 0.17], [M, 0.32]],
      ),
    ),
  ),
  T: glifo(0.74, ret(0, 1 - E, 0.74, 1), ret(0.37 - M, 0, 0.37 + M, 1 - E)),
  U: glifo(0.8, pol([0, 1], [E, 1], ...arco(0.4, 0.38, 0.4 - E, 0.38 - E, 180, 360), [0.8 - E, 1], [0.8, 1], ...arco(0.4, 0.38, 0.4, 0.38, 360, 180))),
  V: glifo(0.86, pol([0, 1], [0.21, 1], [0.43, 0.27], [0.65, 1], [0.86, 1], [0.54, 0], [0.32, 0])),
  W: glifo(1.26, pol([0, 1], [0.2, 1], [0.37, 0.29], [0.53, 1], [0.73, 1], [0.89, 0.29], [1.06, 1], [1.26, 1], [1.01, 0], [0.79, 0], [0.63, 0.66], [0.47, 0], [0.25, 0])),
  X: glifo(0.86, pol([0, 1], [0.23, 1], [0.43, 0.67], [0.63, 1], [0.85, 1], [0.55, 0.51], [0.86, 0], [0.63, 0], [0.43, 0.34], [0.23, 0], [0, 0], [0.31, 0.51])),
  Y: glifo(0.86, pol([0, 1], [0.23, 1], [0.43, 0.62], [0.63, 1], [0.86, 1], [0.43 + M, 0.4], [0.43 + M, 0], [0.43 - M, 0], [0.43 - M, 0.4])),
  Z: glifo(0.74, pol([0.02, 1], [0.73, 1], [0.73, 0.84], [0.25, 0.18], [0.74, 0.18], [0.74, 0], [0, 0], [0, 0.16], [0.48, 0.82], [0.02, 0.82])),

  '0': glifo(0.68, anelGlifo(0.34, 0.5, 0.34, 0.5)),
  '1': glifo(0.42, pol([0.23, 0], [0.42, 0], [0.42, 1], [0.27, 1], [0.15, 0.85], [0, 0.82], [0, 0.68], [0.23, 0.7])),
  '2': glifo(
    0.68,
    traco(
      curvas(
        [M, 0.68],
        [[M, 0.86], [0.19, 1 - M], [0.35, 1 - M]],
        [[0.5, 1 - M], [0.68 - M, 0.85], [0.68 - M, 0.72]],
        [[0.68 - M, 0.52], [0.17, 0.42], [0.11, 0.14]],
      ),
    ),
    ret(0, 0, 0.68, E),
  ),
  '3': glifo(
    0.68,
    traco(curvas([M + 0.01, 0.72], [[M + 0.02, 0.86], [0.2, 1 - M], [0.33, 1 - M]], [[0.47, 1 - M], [0.56, 0.86], [0.56, 0.75]], [[0.56, 0.6], [0.45, 0.53], [0.29, 0.53]])),
    traco(curvas([0.29, 0.53], [[0.47, 0.53], [0.68 - M, 0.44], [0.68 - M, 0.29]], [[0.68 - M, 0.16], [0.49, M], [0.34, M]], [[0.2, M], [M, 0.15], [M, 0.3]])),
  ),
  '4': glifo(0.72, {
    pontos: [[0, 0.2], [0, 0.38], [0.41, 1], [0.62, 1], [0.62, 0.39], [0.72, 0.39], [0.72, 0.2], [0.62, 0.2], [0.62, 0], [0.43, 0], [0.43, 0.2]],
    furos: [[[0.18, 0.39], [0.43, 0.39], [0.43, 0.75]]],
  }),
  '5': glifo(
    0.68,
    ret(0.07, 1 - E, 0.63, 1),
    pol([0.07, 1], [0.26, 1], [0.22, 0.5], [0.03, 0.5]),
    traco(curvas([0.12, 0.578], [[0.18, 0.622], [0.24, 0.63], [0.34, 0.63]], [[0.5, 0.63], [0.68 - M, 0.5], [0.68 - M, 0.34]], [[0.68 - M, 0.17], [0.49, M], [0.33, M]], [[0.19, M], [0.1, 0.15], [M - 0.01, 0.27]])),
  ),
  '6': SEIS,
  '7': glifo(0.66, pol([0, 1], [0.66, 1], [0.66, 0.84], [0.36, 0], [0.15, 0], [0.45, 0.82], [0, 0.82])),
  '8': glifo(0.68, anelGlifo(0.34, 0.2875, 0.34, 0.2875), anelGlifo(0.34, 0.6975, 0.31, 0.3025)),
  '9': virar(SEIS),

  ' ': glifo(0.22),
  '.': glifo(E, ret(0, 0, E, E)),
  ',': glifo(E, pol([0, 0], [0, E], [E, E], [E, 0.01], [0.08, -0.15], [0.01, -0.11], [0.08, 0])),
  ':': glifo(E, ret(0, 0, E, E), ret(0, 0.52, E, 0.52 + E)),
  ';': glifo(E, ret(0, 0.52, E, 0.52 + E), pol([0, 0], [0, E], [E, E], [E, 0.01], [0.08, -0.15], [0.01, -0.11], [0.08, 0])),
  '-': glifo(0.34, ret(0, 0.34, 0.34, 0.34 + E)),
  '/': glifo(0.46, pol([0, 0], [0.17, 0], [0.46, 1], [0.29, 1])),
  '!': glifo(E, pol([0.035, 0.29], [E - 0.035, 0.29], [E, 0.68], [E, 1], [0, 1], [0, 0.68]), ret(0, 0, E, E)),
  '?': glifo(
    0.68,
    traco(curvas([M, 0.72], [[M, 0.87], [0.19, 1 - M], [0.34, 1 - M]], [[0.49, 1 - M], [0.68 - M, 0.86], [0.68 - M, 0.73]], [[0.68 - M, 0.55], [0.34, 0.54], [0.34, 0.29]])),
    ret(0.34 - M, 0, 0.34 + M, E),
  ),
  "'": glifo(0.14, pol([0, 1], [0.14, 1], [0.11, 0.68], [0.03, 0.68])),
  '"': glifo(0.34, pol([0, 1], [0.14, 1], [0.11, 0.68], [0.03, 0.68]), pol([0.2, 1], [0.34, 1], [0.31, 0.68], [0.23, 0.68])),
  '(': glifo(0.3, traco(curvas([0.27, 1.06], [[0.05, 0.76], [0.05, 0.24], [0.27, -0.06]]), 0.14)),
  ')': glifo(0.3, traco(curvas([0.03, 1.06], [[0.25, 0.76], [0.25, 0.24], [0.03, -0.06]]), 0.14)),
  '&': glifo(
    0.82,
    traco(
      curvas(
        [0.75, 0.04],
        [[0.55, 0.25], [0.18, 0.62], [0.18, 0.77]],
        [[0.18, 0.88], [0.26, 0.93], [0.35, 0.93]],
        [[0.45, 0.93], [0.52, 0.87], [0.52, 0.78]],
        [[0.52, 0.62], [0.09, 0.52], [0.09, 0.28]],
        [[0.09, 0.14], [0.2, 0.08], [0.34, 0.08]],
        [[0.54, 0.08], [0.68, 0.26], [0.7, 0.46]],
      ),
      0.16,
    ),
  ),
  '+': glifo(0.6, ret(0, 0.41, 0.6, 0.41 + E), ret(0.3 - M, 0.2, 0.3 + M, 0.8)),
  '=': glifo(0.6, ret(0, 0.24, 0.6, 0.24 + E), ret(0, 0.57, 0.6, 0.57 + E)),
  '%': glifo(1, pol([0.22, 0], [0.37, 0], [0.8, 1], [0.65, 1]), anelGlifo(0.23, 0.75, 0.23, 0.25, 0.12), anelGlifo(0.77, 0.25, 0.23, 0.25, 0.12)),
};

type Acento = 'agudo' | 'grave' | 'circunflexo' | 'til' | 'trema' | 'ponto' | 'anel' | 'cedilha' | 'ogonek';

/** Sinal do acento centrado em `cx` (a cedilha e o ogonek ficam abaixo da linha de base). */
function sinal(tipo: Acento, cx: number, largura: number): PoligonoGlifo[] {
  switch (tipo) {
    case 'agudo': return [pol([cx - 0.09, 1.07], [cx + 0.04, 1.07], [cx + 0.18, 1.29], [cx - 0.02, 1.29])];
    case 'grave': return [pol([cx - 0.04, 1.07], [cx + 0.09, 1.07], [cx + 0.02, 1.29], [cx - 0.18, 1.29])];
    case 'circunflexo':
      return [pol([cx - 0.21, 1.07], [cx - 0.09, 1.29], [cx + 0.09, 1.29], [cx + 0.21, 1.07], [cx + 0.07, 1.07], [cx, 1.17], [cx - 0.07, 1.07])];
    case 'til':
      return [traco(curvas([cx - 0.2, 1.11], [[cx - 0.17, 1.27], [cx - 0.06, 1.23], [cx, 1.19]], [[cx + 0.06, 1.15], [cx + 0.17, 1.11], [cx + 0.2, 1.27]]), 0.1)];
    case 'trema': return [ret(cx - 0.19, 1.09, cx - 0.05, 1.24), ret(cx + 0.05, 1.09, cx + 0.19, 1.24)];
    case 'ponto': return [ret(cx - 0.085, 1.09, cx + 0.085, 1.26)];
    case 'anel': return [anelGlifo(cx, 1.2, 0.13, 0.12, 0.06)];
    case 'cedilha':
      return [ret(cx - 0.045, -0.08, cx + 0.045, 0.04), traco(curvas([cx - 0.045, -0.085], [[cx + 0.14, -0.08], [cx + 0.14, -0.23], [cx - 0.1, -0.21]]), 0.085)];
    case 'ogonek':
      return [traco(curvas([largura - 0.12, 0.03], [[largura - 0.24, -0.07], [largura - 0.24, -0.25], [largura - 0.04, -0.22]]), 0.09)];
  }
}

const g = (caractere: string): Glifo => {
  const base = BASE[caractere];
  if (!base) throw new Error(`glifo base ausente: ${caractere}`);
  return base;
};

function comAcento(base: Glifo, tipo: Acento): Glifo {
  return { largura: base.largura, formas: [...base.formas, ...sinal(tipo, base.largura / 2, base.largura)] };
}

export const GLIFOS: Record<string, Glifo> = {
  ...BASE,
  Á: comAcento(g('A'), 'agudo'),
  À: comAcento(g('A'), 'grave'),
  Â: comAcento(g('A'), 'circunflexo'),
  Ã: comAcento(g('A'), 'til'),
  Ä: comAcento(g('A'), 'trema'),
  Å: comAcento(g('A'), 'anel'),
  Ç: comAcento(g('C'), 'cedilha'),
  Ć: comAcento(g('C'), 'agudo'),
  É: comAcento(g('E'), 'agudo'),
  È: comAcento(g('E'), 'grave'),
  Ê: comAcento(g('E'), 'circunflexo'),
  Ë: comAcento(g('E'), 'trema'),
  Ę: comAcento(g('E'), 'ogonek'),
  Í: comAcento(g('I'), 'agudo'),
  Ì: comAcento(g('I'), 'grave'),
  Î: comAcento(g('I'), 'circunflexo'),
  Ï: comAcento(g('I'), 'trema'),
  Ł: glifo(0.68, ret(0.07, 0, 0.07 + E, 1), ret(0.07, 0, 0.68, E), pol([0, 0.3], [0.4, 0.55], [0.4, 0.71], [0, 0.46])),
  Ñ: comAcento(g('N'), 'til'),
  Ń: comAcento(g('N'), 'agudo'),
  Ó: comAcento(g('O'), 'agudo'),
  Ò: comAcento(g('O'), 'grave'),
  Ô: comAcento(g('O'), 'circunflexo'),
  Õ: comAcento(g('O'), 'til'),
  Ö: comAcento(g('O'), 'trema'),
  Ś: comAcento(g('S'), 'agudo'),
  Ú: comAcento(g('U'), 'agudo'),
  Ù: comAcento(g('U'), 'grave'),
  Û: comAcento(g('U'), 'circunflexo'),
  Ü: comAcento(g('U'), 'trema'),
  Ý: comAcento(g('Y'), 'agudo'),
  Ź: comAcento(g('Z'), 'agudo'),
  Ż: comAcento(g('Z'), 'ponto'),
  Ą: comAcento(g('A'), 'ogonek'),
};

export const EXPANSOES: Record<string, string> = {
  Œ: 'OE',
  Æ: 'AE',
  Ø: 'O',
  Ð: 'D',
  Þ: 'TH',
};

export function normalizarTextoPlaca(texto: string): string {
  return texto.normalize('NFC').toUpperCase();
}

export function temGlifoPlaca(caractere: string): boolean {
  const c = caractere.normalize('NFC').toUpperCase();
  const expandido = EXPANSOES[c];
  if (expandido !== undefined) return [...expandido].every((x) => (GLIFOS[x]?.formas.length ?? 0) > 0);
  const glifoDe = GLIFOS[c];
  return glifoDe !== undefined && glifoDe.formas.length > 0;
}
