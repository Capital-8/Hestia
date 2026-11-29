import { alterarDivisaoItem, encontrarVao } from './caixaria.ts';
import { fixarMedidaDaPeca, soltarAjusteDaPeca } from './caixariaAjustes.ts';
import { espacosAntesDasDivisoes } from './caixariaDivisaoMover.ts';
import type { EixoPeca } from './caixariaAjustesAplicar.ts';
import type { Familia } from './tipos.ts';

/*
 * Cadeado "acompanhar o tamanho" (E8): um clique por cota prende a peça à medida do móvel ou a uma medida fixa.
 * Não há fórmula visível: por baixo, "acompanha" = sem `fixa*` no eixo (a fórmula gerada segue L, A, P e o ajuste
 * relativo, se houver); "fixa" = `fixaOrigem`/`fixaExtensao` com o valor absoluto atual (a peça deixa de acompanhar).
 * A divisão (prateleira/divisória) tem o mesmo cadeado na posição: proporcional = acompanha o espaço; fixo = cota fixa.
 */

/** Estado do cadeado de uma cota: `acompanha` o tamanho do móvel ou está em `fixa` (medida absoluta). */
export type EstadoCadeado = 'acompanha' | 'fixa';

const arredondar = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

const ehNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Estado do cadeado da peça no eixo (0 = largura/X, 1 = profundidade/Y, 2 = altura/Z). Basta um `fixaOrigem` ou
 * `fixaExtensao` no eixo para a cota estar travada. Peça sem ajuste acompanha.
 */
export function estadoCadeadoDaPeca(f: Familia, pecaId: string, eixo: EixoPeca): EstadoCadeado {
  const a = f.caixaria?.ajustes?.[pecaId];
  return ehNumero(a?.fixaOrigem?.[eixo]) || ehNumero(a?.fixaExtensao?.[eixo]) ? 'fixa' : 'acompanha';
}

/**
 * Um clique no cadeado da peça: se acompanha, grava a medida atual (mm) como fixa no eixo; se está fixa, volta a
 * acompanhar o móvel (limpa o ajuste relativo e o fixo daquele eixo, como "Voltar ao automático").
 * `origemAtualMm` e `extensaoAtualMm` são o canto mínimo e o tamanho resolvidos, em mm. Devolve o motivo da recusa ou null.
 */
export function alternarCadeadoDaPeca(
  f: Familia,
  pecaId: string,
  eixo: EixoPeca,
  origemAtualMm: readonly [number, number, number],
  extensaoAtualMm: readonly [number, number, number],
): string | null {
  if (estadoCadeadoDaPeca(f, pecaId, eixo) === 'fixa') return soltarAjusteDaPeca(f, pecaId, eixo);
  return fixarMedidaDaPeca(f, pecaId, origemAtualMm, extensaoAtualMm, eixo);
}

/**
 * Estado do cadeado de uma prateleira/divisória: `acompanha` quando o modo é proporcional (a posição segue o espaço),
 * `fixa` quando a cota é fixa no início ou no fim. `null` quando o espaço ou o item não existem.
 */
export function estadoCadeadoDaDivisao(f: Familia, vaoId: string, itemId: string): EstadoCadeado | null {
  const cx = f.caixaria;
  if (cx === undefined) return null;
  const itens = encontrarVao(cx.raiz, vaoId)?.vao.divisao?.itens;
  const item = itens?.find((i) => i.id === itemId);
  if (item === undefined) return null;
  return item.modo === 'proporcional' ? 'acompanha' : 'fixa';
}

/**
 * Um clique no cadeado da divisão: proporcional → cota fixa no início do espaço com a posição atual (mm);
 * cota fixa → proporcional que mantém a posição atual. `spanMm` = extensão do espaço no eixo da divisão,
 * `espMm` = espessura da chapa. Devolve o motivo da recusa ou null.
 */
export function alternarCadeadoDaDivisao(
  f: Familia,
  vaoId: string,
  itemId: string,
  espacoMm: number,
  spanMm: number,
  espMm: number,
): string | null {
  if (!ehNumero(espacoMm) || !ehNumero(spanMm) || !ehNumero(espMm)) return 'medida inválida';
  const cx = f.caixaria;
  if (cx === undefined) return 'a família não tem caixaria';
  const itens = encontrarVao(cx.raiz, vaoId)?.vao.divisao?.itens;
  const k = itens?.findIndex((i) => i.id === itemId) ?? -1;
  if (itens === undefined || k < 0) return `item de divisão “${itemId}” não existe`;

  const item = itens[k]!;
  if (item.modo === 'proporcional') {
    return alterarDivisaoItem(f, vaoId, itemId, { modo: 'fixo_inicio', valor: arredondar(Math.max(1, espacoMm)) });
  }
  const luz = spanMm - itens.length * espMm;
  if (!(luz > 0)) return 'não há espaço para a divisão acompanhar o móvel';
  const fracao = (espacoMm - k * espMm) / luz;
  return alterarDivisaoItem(f, vaoId, itemId, { modo: 'proporcional', valor: arredondar(Math.min(0.999, Math.max(0.001, fracao))) });
}

/** Posição (mm) de cada item da divisão no espaço, na ordem dos itens; conveniência para a tela e os testes. */
export function posicoesDaDivisao(f: Familia, vaoId: string, spanMm: number, espMm: number): number[] | null {
  const itens = f.caixaria === undefined ? undefined : encontrarVao(f.caixaria.raiz, vaoId)?.vao.divisao?.itens;
  return itens === undefined ? null : espacosAntesDasDivisoes(itens, spanMm, espMm);
}
