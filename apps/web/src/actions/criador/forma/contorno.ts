/**
 * Traçado preso à borda: uma guia lisa passa pelos pontos grosseiros que a IA marca e, dentro de uma faixa em volta
 * dela, o traçado segue a borda sem saltos. Não depende de separar o fundo.
 */

import type { Gradiente } from './imagem.ts';
import type { V2 } from './linear.ts';

export interface Tracado {
  pontos: V2[];
  /** Índice, em `pontos`, de cada ponto marcado. */
  marcas: number[];
  /** Fração do caminho que caiu sobre borda de verdade (0 a 1). */
  apoio: number;
}

export interface OpcoesTracado {
  /** Meia largura da faixa, em px. */
  faixa: number;
  fechado?: boolean;
  /** Liga os pontos sem procurar borda (linha que não se vê na foto). */
  livre?: boolean;
  /** Índices das marcas que são quina. */
  quinas?: ReadonlySet<number>;
}

const BORDA_FRACA = 6;

/** Quanto o pixel parece borda atravessada por um caminho de direção (dx,dy). */
function forca(g: Gradiente, i: number, dx: number, dy: number): number {
  return Math.abs(g.gy[i]! * dx - g.gx[i]! * dy) / (Math.hypot(dx, dy) || 1);
}

function amostra(g: Gradiente, x: number, y: number, dx: number, dy: number): number {
  const xi = Math.round(x);
  const yi = Math.round(y);
  return xi < 0 || yi < 0 || xi >= g.largura || yi >= g.altura ? 0 : forca(g, yi * g.largura + xi, dx, dy);
}

/** Ajuste de fração de pixel: parábola do contraste na direção normal ao caminho. */
function refinar(g: Gradiente, pontos: V2[]): V2[] {
  return pontos.map((p, i) => {
    const a = pontos[Math.max(0, i - 3)]!;
    const b = pontos[Math.min(pontos.length - 1, i + 3)]!;
    const m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: V2 = [-(b[1] - a[1]) / m, (b[0] - a[0]) / m];
    const em = (t: number): number => amostra(g, p[0] + n[0] * t, p[1] + n[1] * t, b[0] - a[0], b[1] - a[1]);
    const [m1, c, p1] = [em(-1), em(0), em(1)];
    const den = m1 - 2 * c + p1;
    const t = den < 0 ? Math.max(-1, Math.min(1, (m1 - p1) / (2 * den))) : 0;
    return [p[0] + n[0] * t, p[1] + n[1] * t];
  });
}

const PASSO_GUIA = 1.5;
/** Quanto o caminho pode mudar de afastamento entre duas amostras da guia (px). */
const SALTO = 2;

interface Amostra {
  p: V2;
  n: V2;
  dir: V2;
  /** Aqui o afastamento pode mudar de uma vez (quina marcada). */
  solta: boolean;
}

/** Guia lisa pelos pontos marcados (Catmull-Rom; na quina a tangente é a do próprio trecho). */
function guia(marcados: readonly V2[], fechado: boolean, quinas: ReadonlySet<number>): { amostras: Amostra[]; marcas: number[] } {
  const n = marcados.length;
  const em = (i: number): V2 => marcados[fechado ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const amostras: Amostra[] = [];
  const marcas: number[] = [];
  const trechos = fechado ? n : n - 1;
  for (let i = 0; i < trechos; i++) {
    const [a, b] = [em(i), em(i + 1)];
    const corda: V2 = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(...corda);
    // Tangente limitada à corda, para marcas desiguais não fazerem laço.
    const tangente = (k: number): V2 => {
      if (quinas.has((k + n) % n) || (!fechado && (k <= 0 || k >= n - 1))) return corda;
      const t: V2 = [(em(k + 1)[0] - em(k - 1)[0]) / 2, (em(k + 1)[1] - em(k - 1)[1]) / 2];
      const escala = Math.min(1, len / (Math.hypot(...t) || 1));
      return [t[0] * escala, t[1] * escala];
    };
    const [ma, mb] = [tangente(i), tangente(i + 1)];
    const passos = Math.max(1, Math.round(len / PASSO_GUIA));
    marcas.push(amostras.length);
    for (let k = 0; k < passos + (i === trechos - 1 && !fechado ? 1 : 0); k++) {
      const t = k / passos;
      const [t2, t3] = [t * t, t * t * t];
      const h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2];
      const d = [6 * t2 - 6 * t, 3 * t2 - 4 * t + 1, -6 * t2 + 6 * t, 3 * t2 - 2 * t];
      const soma = (w: number[], c: 0 | 1): number => w[0]! * a[c] + w[1]! * ma[c] + w[2]! * b[c] + w[3]! * mb[c];
      const m = Math.hypot(soma(d, 0), soma(d, 1)) || 1;
      const dir: V2 = [soma(d, 0) / m, soma(d, 1) / m];
      amostras.push({ p: [soma(h, 0), soma(h, 1)], n: [-dir[1], dir[0]], dir, solta: k === 0 && quinas.has(i) });
    }
  }
  if (!fechado) marcas.push(amostras.length - 1);
  return { amostras, marcas };
}

/**
 * Afastamento de cada amostra em relação à guia: o caminho contínuo de maior contraste (programação dinâmica). Como o
 * afastamento só varia aos poucos, um reflexo ou uma borda vizinha mais forte não puxa o traçado em degraus.
 */
function afastamentos(g: Gradiente, amostras: readonly Amostra[], faixa: number): number[] {
  const alcance = Math.max(1, Math.round(faixa));
  const largura = 2 * alcance + 1;
  const forcas = amostras.map((a) =>
    Array.from({ length: largura }, (_, j) => amostra(g, a.p[0] + a.n[0] * (j - alcance), a.p[1] + a.n[1] * (j - alcance), a.dir[0], a.dir[1])),
  );
  // Régua local: o contraste que vale "borda" é o típico do melhor candidato da vizinhança, não o do reflexo mais claro.
  const melhores = forcas.map((f) => Math.max(...f));
  const veio = amostras.map(() => new Int16Array(largura));
  let custo = new Float64Array(largura);
  for (let i = 0; i < amostras.length; i++) {
    const vizinhos = melhores.slice(Math.max(0, i - 20), i + 21).sort((x, y) => x - y);
    // Satura cedo: toda borda nítida vale o mesmo e quem decide entre duas é a distância à guia.
    const teto = Math.max(BORDA_FRACA * 2, Math.min(BORDA_FRACA * 6, vizinhos[Math.floor(vizinhos.length / 2)]! * 0.5));
    const novo = new Float64Array(largura);
    for (let j = 0; j < largura; j++) {
      const desvio = (j - alcance) / alcance;
      const local = (1 - Math.min(1, forcas[i]![j]! / teto)) ** 2 + 0.4 * desvio * desvio;
      let [melhor, de] = [0, j];
      if (i > 0) {
        melhor = Infinity;
        const salto = amostras[i]!.solta ? largura : SALTO;
        for (let k = Math.max(0, j - salto); k <= Math.min(largura - 1, j + salto); k++) {
          const c = custo[k]! + (amostras[i]!.solta ? 0 : 0.2 * (k - j) ** 2);
          if (c < melhor) [melhor, de] = [c, k];
        }
      }
      veio[i]![j] = de;
      novo[j] = melhor + local;
    }
    custo = novo;
  }
  let j = custo.reduce((m, c, k) => (c < custo[m]! ? k : m), 0);
  const saida = new Array<number>(amostras.length);
  for (let i = amostras.length - 1; i >= 0; i--) {
    saida[i] = j - alcance;
    j = veio[i]![j]!;
  }
  return saida;
}

export function tracar(g: Gradiente, marcados: readonly V2[], opcoes: OpcoesTracado): Tracado {
  const fechado = opcoes.fechado === true;
  const { amostras, marcas } = guia(marcados, fechado, opcoes.quinas ?? new Set());
  let desvios = amostras.map(() => 0);
  if (!opcoes.livre) {
    // No fechado, as pontas se emendam: repete um pedaço antes e depois e fica com o miolo.
    const k = fechado ? Math.min(40, amostras.length) : 0;
    const volta = k ? [...amostras.slice(-k), ...amostras, ...amostras.slice(0, k)] : amostras;
    desvios = afastamentos(g, volta, opcoes.faixa).slice(k, k + amostras.length);
  }
  const preso = (v: number, max: number): number => Math.max(0, Math.min(max - 1, v));
  const pontos = amostras.map((a, i): V2 => [preso(a.p[0] + a.n[0] * desvios[i]!, g.largura), preso(a.p[1] + a.n[1] * desvios[i]!, g.altura)]);
  const finos = opcoes.livre ? pontos : refinar(g, pontos);
  const sobre = pontos.filter((p) => {
    const i = Math.round(p[1]) * g.largura + Math.round(p[0]);
    return Math.hypot(g.gx[i] ?? 0, g.gy[i] ?? 0) > BORDA_FRACA * 1.5;
  });
  return { pontos: finos, marcas, apoio: opcoes.livre ? 0 : sobre.length / Math.max(1, pontos.length) };
}
