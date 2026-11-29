import { alterarDivisaoItem, dividirVao, encontrarVao } from './caixaria.ts';
import type { Familia } from './tipos.ts';
import type { DivisaoItem } from './tiposCaixaria.ts';

/*
 * Mover uma prateleira ou divisória já criada: setas, cota editável e arraste no 3D usam estas funções puras.
 * "Espaço antes" = distância (mm) do início do vão até a face de baixo (ou da esquerda) da chapa da divisão.
 * Ao mover, o item mantém o modo que já tinha (proporcional, fixo no início ou fixo no fim) e a ordem das divisões.
 */

/** Folga mínima (mm) entre duas chapas vizinhas (ou entre a chapa e a borda do vão) ao mover. */
export const FOLGA_MINIMA_DIVISAO_MM = 20;

/** Espaço antes (mm) de cada item da divisão, na ordem dos itens. `spanMm` = extensão do vão no eixo; `espMm` = espessura da chapa. */
export function espacosAntesDasDivisoes(itens: readonly DivisaoItem[], spanMm: number, espMm: number): number[] {
  const luz = spanMm - itens.length * espMm;
  return itens.map((item, k) => {
    if (item.modo === 'fixo_inicio') return item.valor;
    if (item.modo === 'fixo_fim') return spanMm - espMm - item.valor;
    return luz * item.valor + k * espMm;
  });
}

/** Faixa [min, max] (mm) em que o item `k` pode ficar sem encostar nos vizinhos nem nas bordas do vão. */
export function faixaDaDivisao(itens: readonly DivisaoItem[], k: number, spanMm: number, espMm: number): [number, number] {
  const pos = espacosAntesDasDivisoes(itens, spanMm, espMm);
  const min = k === 0 ? FOLGA_MINIMA_DIVISAO_MM : pos[k - 1]! + espMm + FOLGA_MINIMA_DIVISAO_MM;
  const max = k === itens.length - 1 ? spanMm - espMm - FOLGA_MINIMA_DIVISAO_MM : pos[k + 1]! - espMm - FOLGA_MINIMA_DIVISAO_MM;
  return [min, max];
}

/** Prende `espacoMm` na faixa permitida do item `k`. */
export function limitarEspacoDaDivisao(itens: readonly DivisaoItem[], k: number, espacoMm: number, spanMm: number, espMm: number): number {
  const [min, max] = faixaDaDivisao(itens, k, spanMm, espMm);
  return Math.min(max, Math.max(min, espacoMm));
}

/** Valor do item (no modo dele) que dá `espacoMm` de espaço antes. */
function valorParaEspaco(item: DivisaoItem, k: number, n: number, espacoMm: number, spanMm: number, espMm: number): number {
  if (item.modo === 'fixo_inicio') return espacoMm;
  if (item.modo === 'fixo_fim') return spanMm - espMm - espacoMm;
  return (espacoMm - k * espMm) / (spanMm - n * espMm);
}

/**
 * Põe a chapa do item com `espacoMm` de espaço antes (preso à faixa permitida). Grava com `alterarDivisaoItem`.
 * Devolve o motivo da recusa (família intacta) ou `null`.
 */
export function definirEspacoDaDivisao(
  f: Familia,
  vaoId: string,
  itemId: string,
  espacoMm: number,
  spanMm: number,
  espMm: number,
): string | null {
  if (!Number.isFinite(espacoMm) || !Number.isFinite(spanMm) || !Number.isFinite(espMm)) return 'medida inválida';
  const cx = f.caixaria;
  const achado = cx === undefined ? null : encontrarVao(cx.raiz, vaoId);
  const itens = achado?.vao.divisao?.itens;
  if (achado === null || itens === undefined) return `vão “${vaoId}” não possui divisão`;
  const k = itens.findIndex((it) => it.id === itemId);
  if (k < 0) return `item de divisão “${itemId}” não existe`;
  const [min, max] = faixaDaDivisao(itens, k, spanMm, espMm);
  if (min > max) return 'não há espaço para mover esta divisão';
  const espaco = Math.round(limitarEspacoDaDivisao(itens, k, espacoMm, spanMm, espMm) * 1000) / 1000;
  const valor = valorParaEspaco(itens[k]!, k, itens.length, espaco, spanMm, espMm);
  return alterarDivisaoItem(f, vaoId, itemId, { valor });
}

/** Move a chapa do item `deltaMm` (positivo = para cima/direita). */
export function moverDivisao(
  f: Familia,
  vaoId: string,
  itemId: string,
  deltaMm: number,
  spanMm: number,
  espMm: number,
): string | null {
  const cx = f.caixaria;
  const itens = cx === undefined ? undefined : encontrarVao(cx.raiz, vaoId)?.vao.divisao?.itens;
  const k = itens === undefined ? -1 : itens.findIndex((it) => it.id === itemId);
  if (itens === undefined || k < 0) return `item de divisão “${itemId}” não existe`;
  const atual = espacosAntesDasDivisoes(itens, spanMm, espMm)[k]!;
  return definirEspacoDaDivisao(f, vaoId, itemId, atual + deltaMm, spanMm, espMm);
}

/**
 * Cria uma prateleira (`eixo` 'z') ou divisória ('x') no vão com `espacoAntesMm` exatos de espaço antes (cota do clique já
 * arredondada). Nasce proporcional (acompanha o módulo) e é ajustada em seguida para dar exatamente a cota pedida.
 */
export function dividirVaoNaCota(
  f: Familia,
  vaoId: string,
  eixo: 'x' | 'z',
  espacoAntesMm: number,
  spanMm: number,
  espMm: number,
  recuoFrente?: number,
): string | null {
  if (!Number.isFinite(espacoAntesMm) || !Number.isFinite(spanMm) || spanMm <= espMm) return 'medida inválida';
  const itensVivos = encontrarVao(f.caixaria?.raiz ?? { id: '' }, vaoId)?.vao.divisao?.itens ?? [];
  const posicoes = espacosAntesDasDivisoes(itensVivos, spanMm, espMm);
  // Cópia: `dividirVao` insere no mesmo array.
  const itensAntes = itensVivos.map((item, k) => ({ id: item.id, espaco: posicoes[k]! }));
  const antes = new Set(itensAntes.map((i) => i.id));
  const fracao = Math.min(0.999, Math.max(0.001, espacoAntesMm / (spanMm - espMm)));
  const erro = dividirVao(f, vaoId, eixo, 'proporcional', fracao, recuoFrente);
  if (erro !== null) return erro;
  const novo = encontrarVao(f.caixaria!.raiz, vaoId)?.vao.divisao?.itens.find((i) => !antes.has(i.id));
  if (novo === undefined) return null;
  // Divisão proporcional reparte a luz entre todas: devolve cada divisão antiga à cota em que estava.
  for (const item of itensAntes) definirEspacoDaDivisao(f, vaoId, item.id, item.espaco, spanMm, espMm);
  return definirEspacoDaDivisao(f, vaoId, novo.id, espacoAntesMm, spanMm, espMm);
}
