/*
 * Fonte vetorial própria das placas: maiúsculas, algarismos, pontuação básica e acentos
 * dos sete idiomas. Cada letra é uma lista de traços (polilinhas) convertida em polígonos
 * pela mesma primitiva de traço das figuras. Sem nomes de normas ou de terceiros.
 */
import { arcoPontos, traco } from './placaFaceGeom.ts';
import type { FormaFace, PontoFace } from './placaFaceTipos.ts';

export const ESPESSURA_FONTE = 0.13;
const H = ESPESSURA_FONTE / 2;
const ESPACO = 0.15;

interface Glifo {
  largura: number;
  tracos: PontoFace[][];
}

const s = (x1: number, y1: number, x2: number, y2: number): PontoFace[] => [
  [x1, y1],
  [x2, y2],
];

const p = (...pontos: PontoFace[]): PontoFace[] => pontos;

const fechado = (pontos: PontoFace[]): PontoFace[] => {
  const primeiro = pontos[0];
  const ultimo = pontos[pontos.length - 1];
  if (!primeiro || !ultimo) return pontos;
  if (primeiro[0] === ultimo[0] && primeiro[1] === ultimo[1]) return pontos;
  return [...pontos, [primeiro[0], primeiro[1]]];
};

const elipse = (cx: number, cy: number, rx: number, ry: number, n = 16): PontoFace[] =>
  fechado(arcoPontos(cx, cy, rx, ry, 0, 360, n));

const BASE: Record<string, Glifo> = {
  A: {
    largura: 0.52,
    tracos: [s(0, 0, 0.26, 1), s(0.52, 0, 0.26, 1), s(0.09, 0.33, 0.43, 0.33)],
  },
  B: {
    largura: 0.5,
    tracos: [
      s(0, 0, 0, 1),
      p([0, 1], [0.31, 1], [0.41, 0.87], [0.41, 0.68], [0.31, 0.54], [0, 0.54]),
      p([0, 0.54], [0.34, 0.54], [0.45, 0.42], [0.45, 0.14], [0.34, 0], [0, 0]),
    ],
  },
  C: {
    largura: 0.5,
    tracos: [arcoPontos(0.26, 0.5, 0.26, 0.5, 55, 305, 14)],
  },
  D: {
    largura: 0.54,
    tracos: [
      s(0, 0, 0, 1),
      p([0, 1], [0.24, 1], [0.43, 0.83], [0.54, 0.56], [0.54, 0.44], [0.43, 0.17], [0.24, 0], [0, 0]),
    ],
  },
  E: {
    largura: 0.46,
    tracos: [s(0, 0, 0, 1), s(0, 1, 0.46, 1), s(0, 0.52, 0.36, 0.52), s(0, 0, 0.46, 0)],
  },
  F: {
    largura: 0.44,
    tracos: [s(0, 0, 0, 1), s(0, 1, 0.44, 1), s(0, 0.52, 0.35, 0.52)],
  },
  G: {
    largura: 0.54,
    tracos: [
      p(
        [0.5, 0.85],
        [0.37, 1],
        [0.18, 0.97],
        [0.04, 0.78],
        [0, 0.5],
        [0.04, 0.22],
        [0.18, 0.03],
        [0.37, 0],
        [0.52, 0.2],
        [0.52, 0.48],
        [0.3, 0.48],
      ),
    ],
  },
  H: {
    largura: 0.52,
    tracos: [s(0, 0, 0, 1), s(0.52, 0, 0.52, 1), s(0, 0.5, 0.52, 0.5)],
  },
  I: {
    largura: 0.14,
    tracos: [s(0.07, 0, 0.07, 1)],
  },
  J: {
    largura: 0.4,
    tracos: [p([0.4, 1], [0.4, 0.28], [0.33, 0.07], [0.21, 0], [0.08, 0.08], [0, 0.28])],
  },
  K: {
    largura: 0.52,
    tracos: [s(0, 0, 0, 1), s(0, 0.5, 0.52, 1), s(0.16, 0.56, 0.52, 0)],
  },
  L: {
    largura: 0.42,
    tracos: [s(0, 0, 0, 1), s(0, 0, 0.42, 0)],
  },
  M: {
    largura: 0.68,
    tracos: [p([0, 0], [0, 1], [0.34, 0.35], [0.68, 1], [0.68, 0])],
  },
  N: {
    largura: 0.54,
    tracos: [p([0, 0], [0, 1], [0.54, 0], [0.54, 1])],
  },
  O: {
    largura: 0.56,
    tracos: [elipse(0.28, 0.5, 0.28, 0.5, 18)],
  },
  P: {
    largura: 0.5,
    tracos: [s(0, 0, 0, 1), p([0, 1], [0.31, 1], [0.44, 0.85], [0.44, 0.62], [0.31, 0.48], [0, 0.48])],
  },
  Q: {
    largura: 0.56,
    tracos: [elipse(0.28, 0.5, 0.28, 0.5, 18), s(0.35, 0.25, 0.58, -0.02)],
  },
  R: {
    largura: 0.52,
    tracos: [
      s(0, 0, 0, 1),
      p([0, 1], [0.31, 1], [0.44, 0.85], [0.44, 0.62], [0.31, 0.48], [0, 0.48]),
      s(0.2, 0.48, 0.52, 0),
    ],
  },
  S: {
    largura: 0.48,
    tracos: [
      p(
        [0.43, 0.82],
        [0.31, 1],
        [0.13, 0.96],
        [0.02, 0.78],
        [0.05, 0.58],
        [0.18, 0.52],
        [0.35, 0.46],
        [0.46, 0.3],
        [0.41, 0.1],
        [0.26, 0],
        [0.09, 0.05],
        [0, 0.2],
      ),
    ],
  },
  T: {
    largura: 0.5,
    tracos: [s(0, 1, 0.5, 1), s(0.25, 1, 0.25, 0)],
  },
  U: {
    largura: 0.52,
    tracos: [p([0, 1], [0, 0.28], [0.1, 0.06], [0.26, 0], [0.42, 0.06], [0.52, 0.28], [0.52, 1])],
  },
  V: {
    largura: 0.52,
    tracos: [p([0, 1], [0.26, 0], [0.52, 1])],
  },
  W: {
    largura: 0.76,
    tracos: [p([0, 1], [0.17, 0], [0.38, 0.65], [0.59, 0], [0.76, 1])],
  },
  X: {
    largura: 0.52,
    tracos: [s(0, 0, 0.52, 1), s(0, 1, 0.52, 0)],
  },
  Y: {
    largura: 0.5,
    tracos: [p([0, 1], [0.25, 0.48], [0.5, 1]), s(0.25, 0.48, 0.25, 0)],
  },
  Z: {
    largura: 0.48,
    tracos: [p([0, 1], [0.48, 1], [0, 0], [0.48, 0])],
  },

  '0': {
    largura: 0.5,
    tracos: [elipse(0.25, 0.5, 0.25, 0.5, 18), s(0.1, 0.22, 0.4, 0.78)],
  },
  '1': {
    largura: 0.4,
    tracos: [p([0.1, 0.78], [0.26, 1], [0.26, 0]), s(0.08, 0, 0.38, 0)],
  },
  '2': {
    largura: 0.5,
    tracos: [
      p([0, 0.78], [0.1, 0.96], [0.28, 1], [0.43, 0.86], [0.45, 0.62], [0.34, 0.38], [0, 0], [0.5, 0]),
    ],
  },
  '3': {
    largura: 0.5,
    tracos: [
      p(
        [0, 0.84],
        [0.14, 1],
        [0.34, 0.98],
        [0.43, 0.78],
        [0.31, 0.54],
        [0.15, 0.52],
        [0.36, 0.46],
        [0.45, 0.26],
        [0.33, 0.04],
        [0.15, 0],
        [0, 0.16],
      ),
    ],
  },
  '4': {
    largura: 0.5,
    tracos: [p([0.36, 1], [0, 0.32], [0.5, 0.32]), s(0.36, 1, 0.36, 0)],
  },
  '5': {
    largura: 0.5,
    tracos: [p([0.43, 1], [0, 1], [0, 0.54], [0.25, 0.6], [0.44, 0.44], [0.39, 0.14], [0.22, 0], [0.04, 0.1])],
  },
  '6': {
    largura: 0.5,
    tracos: [
      p(
        [0.42, 0.88],
        [0.28, 1],
        [0.11, 0.86],
        [0, 0.5],
        [0.03, 0.22],
        [0.16, 0.03],
        [0.32, 0],
        [0.45, 0.16],
        [0.45, 0.4],
        [0.32, 0.56],
        [0.15, 0.52],
        [0.03, 0.38],
      ),
    ],
  },
  '7': {
    largura: 0.5,
    tracos: [p([0, 1], [0.5, 1], [0.18, 0])],
  },
  '8': {
    largura: 0.5,
    tracos: [elipse(0.25, 0.77, 0.17, 0.23, 12), elipse(0.25, 0.27, 0.21, 0.27, 14)],
  },
  '9': {
    largura: 0.5,
    tracos: [
      p(
        [0.08, 0.12],
        [0.22, 0],
        [0.39, 0.14],
        [0.5, 0.5],
        [0.47, 0.78],
        [0.34, 0.97],
        [0.18, 1],
        [0.05, 0.84],
        [0.05, 0.6],
        [0.18, 0.44],
        [0.35, 0.48],
        [0.47, 0.62],
      ),
    ],
  },

  ' ': { largura: 0.22, tracos: [] },
  '.': { largura: 0.12, tracos: [s(0.06, 0.04, 0.06, 0.09)] },
  ',': { largura: 0.14, tracos: [p([0.08, 0.12], [0.08, 0.04], [0.02, -0.1])] },
  ':': { largura: 0.12, tracos: [s(0.06, 0.14, 0.06, 0.19), s(0.06, 0.66, 0.06, 0.71)] },
  ';': {
    largura: 0.14,
    tracos: [s(0.07, 0.66, 0.07, 0.71), p([0.08, 0.12], [0.08, 0.04], [0.02, -0.1])],
  },
  '-': { largura: 0.3, tracos: [s(0.03, 0.45, 0.27, 0.45)] },
  '/': { largura: 0.34, tracos: [s(0.03, 0, 0.31, 1)] },
  '!': { largura: 0.14, tracos: [s(0.07, 0.3, 0.07, 0.98), s(0.07, 0.04, 0.07, 0.09)] },
  '?': {
    largura: 0.48,
    tracos: [
      p([0.04, 0.84], [0.12, 0.98], [0.3, 0.98], [0.4, 0.82], [0.34, 0.6], [0.21, 0.46], [0.21, 0.3]),
      s(0.21, 0.04, 0.21, 0.09),
    ],
  },
  "'": { largura: 0.12, tracos: [s(0.06, 1, 0.02, 0.78)] },
  '"': { largura: 0.22, tracos: [s(0.06, 1, 0.03, 0.8), s(0.17, 1, 0.14, 0.8)] },
  '(': { largura: 0.22, tracos: [p([0.18, 1.05], [0.06, 0.72], [0.06, 0.28], [0.18, -0.05])] },
  ')': { largura: 0.22, tracos: [p([0.04, 1.05], [0.16, 0.72], [0.16, 0.28], [0.04, -0.05])] },
  '&': {
    largura: 0.56,
    tracos: [
      p([0.48, 0], [0.08, 0.72], [0.18, 0.94], [0.32, 0.94], [0.38, 0.78], [0.32, 0.62], [0.08, 0.42], [0.04, 0.2], [0.16, 0.04], [0.32, 0], [0.46, 0.16], [0.5, 0.32]),
    ],
  },
  '+': { largura: 0.44, tracos: [s(0.03, 0.5, 0.41, 0.5), s(0.22, 0.2, 0.22, 0.8)] },
  '=': { largura: 0.44, tracos: [s(0.03, 0.38, 0.41, 0.38), s(0.03, 0.62, 0.41, 0.62)] },
  '%': {
    largura: 0.62,
    tracos: [
      s(0.04, 0, 0.56, 1),
      elipse(0.15, 0.78, 0.1, 0.14, 8),
      elipse(0.47, 0.22, 0.1, 0.14, 8),
    ],
  },
};

function comAcento(
  base: Glifo,
  tipo: 'agudo' | 'grave' | 'circunflexo' | 'til' | 'trema' | 'anel' | 'cedilha' | 'ogonek',
  novaLargura?: number,
): Glifo {
  const largura = novaLargura ?? base.largura;
  const fator = largura / base.largura;
  const tracos = base.tracos.map((t) => t.map(([x, y]) => [x * fator, y] as PontoFace));
  if (tipo === 'agudo') {
    tracos.push(s(largura * 0.32, 1.12, largura * 0.68, 1.34));
  } else if (tipo === 'grave') {
    tracos.push(s(largura * 0.32, 1.34, largura * 0.68, 1.12));
  } else if (tipo === 'circunflexo') {
    tracos.push(p([largura * 0.2, 1.12], [largura * 0.5, 1.32], [largura * 0.8, 1.12]));
  } else if (tipo === 'til') {
    tracos.push(
      p(
        [largura * 0.12, 1.14],
        [largura * 0.34, 1.28],
        [largura * 0.62, 1.12],
        [largura * 0.88, 1.26],
      ),
    );
  } else if (tipo === 'trema') {
    tracos.push(s(largura * 0.3, 1.16, largura * 0.3, 1.22), s(largura * 0.7, 1.16, largura * 0.7, 1.22));
  } else if (tipo === 'anel') {
    tracos.push(elipse(largura * 0.5, 1.22, largura * 0.14, 0.09, 8));
  } else if (tipo === 'cedilha') {
    tracos.push(p([largura * 0.45, 0], [largura * 0.56, -0.14], [largura * 0.4, -0.26]));
  } else if (tipo === 'ogonek') {
    tracos.push(p([largura * 0.42, 0], [largura * 0.62, -0.14], [largura * 0.46, -0.26]));
  }
  return { largura, tracos };
}

const g = (caractere: string): Glifo => {
  const base = BASE[caractere];
  if (!base) throw new Error(`glifo base ausente: ${caractere}`);
  return base;
};

const GLIFOS: Record<string, Glifo> = {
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
  Í: comAcento(g('I'), 'agudo', 0.2),
  Ì: comAcento(g('I'), 'grave', 0.2),
  Î: comAcento(g('I'), 'circunflexo', 0.28),
  Ï: comAcento(g('I'), 'trema', 0.28),
  Ł: { largura: 0.44, tracos: [s(0, 0, 0, 1), s(0, 0, 0.42, 0), s(-0.02, 0.2, 0.34, 0.64)] },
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
  Ż: comAcento(g('Z'), 'trema'),
  Ą: comAcento(g('A'), 'ogonek'),
};

const EXPANSOES: Record<string, string> = {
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
  if (expandido !== undefined) return [...expandido].every((x) => (GLIFOS[x]?.tracos.length ?? 0) > 0);
  const glifo = GLIFOS[c];
  return glifo !== undefined && glifo.tracos.length > 0;
}

/** Formas do texto em unidades de fonte (altura de maiúscula = 1), prontas para ajuste na região. */
export function formasDoTexto(texto: string, cor: string): FormaFace[] {
  const normalizado = normalizarTextoPlaca(texto).trim();
  const formas: FormaFace[] = [];
  let cursor = 0;
  for (const original of normalizado) {
    const expandido = EXPANSOES[original] ?? original;
    for (const caractere of expandido) {
      const glifo = GLIFOS[caractere] ?? GLIFOS['?'];
      if (!glifo) continue;
      for (const tracoPontos of glifo.tracos) {
        if (tracoPontos.length === 0) continue;
        const deslocado = tracoPontos.map(([x, y]) => [x + cursor, y] as PontoFace);
        for (const forma of traco(deslocado, ESPESSURA_FONTE, cor, true)) formas.push(forma);
      }
      cursor += glifo.largura + ESPESSURA_FONTE + ESPACO;
    }
  }
  return formas;
}

export function larguraGlifoPlaca(caractere: string): number | undefined {
  const c = caractere.normalize('NFC').toUpperCase();
  const glifo = GLIFOS[c];
  return glifo ? glifo.largura + ESPESSURA_FONTE : undefined;
}

export { H as MEIA_ESPESSURA_FONTE };
