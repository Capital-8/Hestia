import type { PecaResolvida } from '@hestia/engine';
import { corDoTexto } from './logica.ts';

/*
 * Fita de borda no 3D: uma faixa fina em cada aresta com fita, na cor do catálogo. Puro e numérico (metros), sem WebGL,
 * para o visualizador montar uma `Mesh` por faixa e os testes conferirem posição/tamanho/cor sem abrir o navegador.
 */

export type LadoFitaVisual = 'n' | 's' | 'l' | 'o';

/** Dados de uma fita do catálogo usados no desenho (só o que o 3D precisa). */
export interface FitaVisual {
  /** Cor "#rrggbb"; ausente usa `COR_FITA_PADRAO`. */
  cor?: string;
  /** Espessura da fita (mm) para fora da aresta; ausente usa `ESPESSURA_FITA_PADRAO_MM`. */
  espessura?: number;
}

export interface FitaFaixa {
  lado: LadoFitaVisual;
  /** Centro da caixa da faixa no sistema da família (m). */
  centro: [number, number, number];
  /** Tamanho da caixa nos eixos X, Y e Z (m). */
  tamanho: [number, number, number];
  cor: number;
}

/** Cor neutra de uma fita sem cor no catálogo (creme, como as fitas claras de mercado). */
export const COR_FITA_PADRAO = 0xe2d7c2;
/** Espessura típica de fita de borda quando o catálogo não informa (mm). */
export const ESPESSURA_FITA_PADRAO_MM = 0.45;

type PecaParaFita = Pick<PecaResolvida, 'eixo' | 'origem' | 'tamanho' | 'espessura' | 'fita' | 'vazio'>;

/** Mapeia (u, v, w) do plano da chapa para o mundo, com a mesma convenção da malha. */
function paraMundo(peca: PecaParaFita, u: number, v: number, w: number): [number, number, number] {
  const [ox, oy, oz] = peca.origem;
  if (peca.eixo === 'x') return [ox + w, oy + u, oz + v];
  if (peca.eixo === 'y') return [ox + u, oy + w, oz + v];
  return [ox + u, oy + v, oz + w];
}

interface Intervalos {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/** Intervalos de (u, v) ocupados pela faixa de cada lado; a espessura `t` avança para fora da peça. */
function intervalosDoLado(lado: LadoFitaVisual, a: number, b: number, t: number): Intervalos {
  if (lado === 's') return { u0: 0, u1: a, v0: -t, v1: 0 };
  if (lado === 'n') return { u0: 0, u1: a, v0: b, v1: b + t };
  if (lado === 'o') return { u0: -t, u1: 0, v0: 0, v1: b };
  return { u0: a, u1: a + t, v0: 0, v1: b };
}

/** Caixa no mundo da faixa de um lado, dados os intervalos de u, v e a espessura da chapa em w. */
function caixaDaFaixa(peca: PecaParaFita, intervalos: Intervalos): { centro: [number, number, number]; tamanho: [number, number, number] } {
  const { u0, u1, v0, v1 } = intervalos;
  const w0 = 0;
  const w1 = peca.espessura;
  const cantos: Array<[number, number, number]> = [];
  for (const u of [u0, u1]) {
    for (const v of [v0, v1]) {
      for (const w of [w0, w1]) cantos.push(paraMundo(peca, u, v, w));
    }
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const canto of cantos) {
    for (let i = 0; i < 3; i++) {
      if (canto[i]! < min[i]!) min[i] = canto[i]!;
      if (canto[i]! > max[i]!) max[i] = canto[i]!;
    }
  }
  return {
    centro: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    tamanho: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
  };
}

function espessuraDaFita(fita: FitaVisual | undefined): number {
  const mm = fita?.espessura;
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return ESPESSURA_FITA_PADRAO_MM / 1000;
  return mm / 1000;
}

function corDaFita(fita: FitaVisual | undefined): number {
  if (fita?.cor === undefined) return COR_FITA_PADRAO;
  return corDoTexto(fita.cor) ?? COR_FITA_PADRAO;
}

/**
 * Fita padrão das famílias (a que a caixaria põe sozinha): é a fita "na cor da chapa", então não ganha faixa própria —
 * a aresta aparece com o material da peça. Desenhada em creme, parecia fresta clara nos cantos de gavetas e prateleiras.
 * As fitas escolhidas no catálogo (0,45, 1 e 2 mm) continuam com a cor delas.
 */
export const FITA_DA_COR_DA_CHAPA = 'fita_pvc';

/** Faixas de fita de uma peça, na ordem n, s, l, o. Peça vazia, sem fita ou com medida inválida devolve lista vazia. */
export function fitasDaPeca(
  peca: PecaParaFita,
  fitas: Readonly<Record<string, FitaVisual>> = {},
): FitaFaixa[] {
  if (peca.vazio) return [];
  const [a, b] = peca.tamanho;
  if (!(Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 && Number.isFinite(peca.espessura) && peca.espessura > 0)) return [];
  const faixas: FitaFaixa[] = [];
  for (const lado of ['n', 's', 'l', 'o'] as const) {
    const id = peca.fita?.[lado];
    if (id === undefined || id === FITA_DA_COR_DA_CHAPA) continue;
    const fita = fitas[id];
    const t = espessuraDaFita(fita);
    const caixa = caixaDaFaixa(peca, intervalosDoLado(lado, a, b, t));
    faixas.push({ lado, ...caixa, cor: corDaFita(fita) });
  }
  return faixas;
}
