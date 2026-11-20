/*
 * Encaixe dos módulos aninhados no vizinho e rotação em múltiplos de 90° do editor de famílias. Funções puras, no
 * sistema local da família (mm): x = largura, y = profundidade (frente = mínimo, fundo = máximo), z = altura. Não tocam
 * em DOM, React nem engine: devolvem o deslocamento a aplicar, que o chamador aplica com `transladar`
 * (de `alinharAninhados.ts`).
 */

import type { CaixaMm, Deslocamento } from './alinharAninhados.ts';

export type EixoEncaixe = 'x' | 'y' | 'z';

export interface GuiaEncaixe {
  eixo: EixoEncaixe;
  tipo: 'encosta' | 'alinha';
  /** Coordenada (mm) final da aresta/face no eixo. */
  posicao: number;
  vizinhoId: string;
}

export interface ResultadoEncaixe {
  delta: Deslocamento;
  guias: GuiaEncaixe[];
}

/** Folga (mm) abaixo da qual o móvel encosta ou alinha no vizinho. */
export const LIMIAR_ENCAIXE_MM = 20;

type Indice = 0 | 1 | 2;

const LETRA_DO_EIXO: Readonly<Record<Indice, EixoEncaixe>> = { 0: 'x', 1: 'y', 2: 'z' };
const OUTROS_EIXOS: Readonly<Record<Indice, readonly [Indice, Indice]>> = {
  0: [1, 2],
  1: [0, 2],
  2: [0, 1],
};

interface Candidato {
  delta: number;
  tipo: 'encosta' | 'alinha';
  posicao: number;
  vizinhoId: string;
}

/** Normaliza `-0` para `0` (`-0 === 0` é verdadeiro, então o retorno é sempre o zero positivo). */
const semMenosZero = (v: number): number => (v === 0 ? 0 : v);

const tresFinitos = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

const vetor3 = (a: number, b: number, c: number): [number, number, number] => [
  semMenosZero(a),
  semMenosZero(b),
  semMenosZero(c),
];

/** Recusa caixa com número não finito ou `min > max`. */
function validarCaixa(c: CaixaMm): void {
  const ok =
    tresFinitos(c.min) &&
    tresFinitos(c.max) &&
    c.min[0] <= c.max[0] &&
    c.min[1] <= c.max[1] &&
    c.min[2] <= c.max[2];
  if (!ok) throw new Error('caixa inválida');
}

/** Comprimento da sobreposição no eixo (> 0 = sobreposição positiva). */
const sobreposicao = (a: CaixaMm, b: CaixaMm, e: Indice): number =>
  Math.min(a.max[e], b.max[e]) - Math.max(a.min[e], b.min[e]);

/** Separação no eixo: folga (positiva) entre os intervalos, ou o negativo da sobreposição. */
const separacao = (a: CaixaMm, b: CaixaMm, e: Indice): number => Math.max(b.min[e] - a.max[e], a.min[e] - b.max[e]);

/**
 * Candidatos de um vizinho no eixo `e`, na ordem: encosta, alinha na face mínima, alinha na face máxima.
 * Encosta exige sobreposição positiva nos outros dois eixos; alinha exige sobreposição positiva ou folga entre 0 e o
 * limiar em cada um deles.
 */
function candidatosDoVizinho(m: CaixaMm, v: CaixaMm, e: Indice, limiar: number): Candidato[] {
  const [o1, o2] = OUTROS_EIXOS[e];
  const out: Candidato[] = [];

  if (sobreposicao(m, v, o1) > 0 && sobreposicao(m, v, o2) > 0) {
    const folgaDireita = m.min[e] - v.max[e]; // móvel depois do vizinho
    const folgaEsquerda = v.min[e] - m.max[e]; // móvel antes do vizinho
    if (folgaDireita >= 0 && folgaDireita <= limiar) {
      out.push({ delta: semMenosZero(-folgaDireita), tipo: 'encosta', posicao: semMenosZero(v.max[e]), vizinhoId: v.id });
    } else if (folgaEsquerda >= 0 && folgaEsquerda <= limiar) {
      out.push({ delta: semMenosZero(folgaEsquerda), tipo: 'encosta', posicao: semMenosZero(v.min[e]), vizinhoId: v.id });
    }
  }

  const alinhadoOk = (o: Indice): boolean => {
    const s = separacao(m, v, o);
    return sobreposicao(m, v, o) > 0 || (s >= 0 && s <= limiar);
  };
  if (alinhadoOk(o1) && alinhadoOk(o2)) {
    const dMin = v.min[e] - m.min[e];
    if (Math.abs(dMin) <= limiar) {
      out.push({ delta: semMenosZero(dMin), tipo: 'alinha', posicao: semMenosZero(v.min[e]), vizinhoId: v.id });
    }
    const dMax = v.max[e] - m.max[e];
    if (Math.abs(dMax) <= limiar) {
      out.push({ delta: semMenosZero(dMax), tipo: 'alinha', posicao: semMenosZero(v.max[e]), vizinhoId: v.id });
    }
  }
  return out;
}

/**
 * Escolhe o candidato de menor |delta|. Empate: 'encosta' vence 'alinha'; depois vale a ordem da lista (a geração
 * já segue a ordem dos vizinhos e, dentro deles, encosta, face mínima, face máxima).
 */
function escolherCandidato(cs: readonly Candidato[]): Candidato | undefined {
  let melhor: Candidato | undefined;
  for (const c of cs) {
    if (melhor === undefined) {
      melhor = c;
      continue;
    }
    const dc = Math.abs(c.delta);
    const dm = Math.abs(melhor.delta);
    if (dc < dm || (dc === dm && c.tipo === 'encosta' && melhor.tipo === 'alinha')) melhor = c;
  }
  return melhor;
}

/**
 * Encaixa o móvel nos vizinhos. Cada eixo é avaliado de forma independente, sobre as posições originais do móvel; o
 * vizinho com o mesmo id do móvel é ignorado. Devolve o deslocamento do eixo (0 se não há candidato) e uma guia por
 * eixo com candidato escolhido.
 */
export function encaixarNoVizinho(
  movel: CaixaMm,
  vizinhos: readonly CaixaMm[],
  limiar: number = LIMIAR_ENCAIXE_MM,
): ResultadoEncaixe {
  if (!Number.isFinite(limiar) || limiar < 0) throw new Error('limiar inválido');
  validarCaixa(movel);
  for (const v of vizinhos) validarCaixa(v);

  const delta: Deslocamento = [0, 0, 0];
  const guias: GuiaEncaixe[] = [];
  const outros = vizinhos.filter((v) => v.id !== movel.id);

  for (const e of [0, 1, 2] as const) {
    const cs: Candidato[] = [];
    for (const v of outros) cs.push(...candidatosDoVizinho(movel, v, e, limiar));
    const escolhido = escolherCandidato(cs);
    if (escolhido === undefined) continue;
    delta[e] = escolhido.delta;
    guias.push({
      eixo: LETRA_DO_EIXO[e],
      tipo: escolhido.tipo,
      posicao: escolhido.posicao,
      vizinhoId: escolhido.vizinhoId,
    });
  }
  return { delta: vetor3(delta[0], delta[1], delta[2]), guias };
}

/** Múltiplo de 90° mais próximo (empate para cima), em [0, 360). */
export function normalizarRotacao90(graus: number): 0 | 90 | 180 | 270 {
  if (!Number.isFinite(graus)) throw new Error('rotação inválida');
  const q = Math.floor(graus / 90 + 0.5);
  return ((((q % 4) + 4) % 4) * 90) as 0 | 90 | 180 | 270;
}

/** Gira a caixa em torno do centro, no plano XY, em `quartos` de volta de 90° (qualquer sinal). z não muda. */
export function rotacionarCaixa90(c: CaixaMm, quartos: number): CaixaMm {
  if (!Number.isInteger(quartos)) throw new Error('quartos inválidos');
  validarCaixa(c);
  const k = ((quartos % 4) + 4) % 4;
  if (k === 0 || k === 2) {
    return { id: c.id, min: vetor3(c.min[0], c.min[1], c.min[2]), max: vetor3(c.max[0], c.max[1], c.max[2]) };
  }
  const cx = (c.min[0] + c.max[0]) / 2;
  const cy = (c.min[1] + c.max[1]) / 2;
  const hx = (c.max[0] - c.min[0]) / 2;
  const hy = (c.max[1] - c.min[1]) / 2;
  return {
    id: c.id,
    min: vetor3(cx - hy, cy - hx, c.min[2]),
    max: vetor3(cx + hy, cy + hx, c.max[2]),
  };
}
