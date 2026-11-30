import type { PecaResolvida } from '@hestia/engine';
import {
  ajustarPecaCaixaria,
  alternarCadeadoDaDivisao,
  alternarCadeadoDaPeca,
  definirEspacoDaDivisao,
  definirMedidaDaPeca,
  encontrarDivisaoPorPecaId,
  encontrarVao,
  espacosAntesDasDivisoes,
  faixaDaDivisao,
  fixarMedidaDaPeca,
  limitarEspacoDaDivisao,
  soltarAjusteDaPeca,
  type DivisaoItem,
  type Familia,
  type VaoResolvido,
} from '@hestia/model';
import { executarPeca } from './familiaPecaAviso.ts';
import type { EixoPeca3, FaceDoArrasto } from './pecaArrasto.ts';

/*
 * Gravação das ações de arrastar peça: cada função é UM passo de desfazer (`executarPeca`). Os valores já chegam em mm,
 * arredondados pelo arraste; aqui só se traduz para as funções do modelo.
 */

/** Soltar o arraste de uma face: o ajuste é relativo à medida paramétrica da peça. */
export function gravarFaceDaPeca(pecaId: string, eixo: EixoPeca3, face: FaceDoArrasto, deltaMm: number, extensaoMm: number): string | null {
  return executarPeca('Redimensionar peça', (f) => ajustarPecaCaixaria(f, pecaId, eixo, face, deltaMm, extensaoMm));
}

/** Medida total digitada (Enter durante o arraste ou clique na cota). */
export function gravarMedidaDaPeca(pecaId: string, eixo: EixoPeca3, face: FaceDoArrasto, totalMm: number, extensaoMm: number): string | null {
  return executarPeca('Medida da peça', (f) => definirMedidaDaPeca(f, pecaId, eixo, face, totalMm, extensaoMm));
}

/** "Fixar medida": grava os valores atuais da peça (em mm) como absolutos nos eixos ajustados. */
export function gravarFixarMedida(peca: Pick<PecaResolvida, 'id' | 'origem' | 'extensao'>): string | null {
  const m = (v: number): number => Math.round(v * 1e6) / 1e3;
  return executarPeca('Fixar medida da peça', (f) =>
    fixarMedidaDaPeca(f, peca.id, [m(peca.origem[0]!), m(peca.origem[1]!), m(peca.origem[2]!)], [m(peca.extensao[0]!), m(peca.extensao[1]!), m(peca.extensao[2]!)]),
  );
}

/** "Voltar ao automático": apaga o ajuste da peça. */
export function gravarSoltarAjuste(pecaId: string): string | null {
  return executarPeca('Voltar ao automático', (f) => soltarAjusteDaPeca(f, pecaId));
}

/** Cadeado "acompanhar o tamanho" (E8): um clique fixa a cota na medida atual; outro volta a acompanhar o móvel. */
export function gravarCadeadoDaPeca(peca: Pick<PecaResolvida, 'id' | 'origem' | 'extensao'>, eixo: EixoPeca3): string | null {
  const m = (v: number): number => Math.round(v * 1e6) / 1e3;
  return executarPeca('Travar/soltar medida', (f) =>
    alternarCadeadoDaPeca(
      f,
      peca.id,
      eixo,
      [m(peca.origem[0]!), m(peca.origem[1]!), m(peca.origem[2]!)],
      [m(peca.extensao[0]!), m(peca.extensao[1]!), m(peca.extensao[2]!)],
    ),
  );
}

/** Cadeado da divisão (E8): proporcional (acompanha o espaço) ↔ cota fixa na posição atual. */
export function gravarCadeadoDaDivisao(vaoId: string, itemId: string, espacoMm: number, spanMm: number, espMm: number): string | null {
  return executarPeca('Travar/soltar posição da divisão', (f) => alternarCadeadoDaDivisao(f, vaoId, itemId, espacoMm, spanMm, espMm));
}

/** Contexto de uma divisão: o vão, o item, a posição dele na lista e as medidas do espaço (mm). */
export interface ContextoDivisao {
  vaoId: string;
  item: DivisaoItem;
  itens: readonly DivisaoItem[];
  indice: number;
  eixo: 'x' | 'z';
  /** Início do espaço no eixo (mm) e extensão dele (mm). */
  inicioMm: number;
  spanMm: number;
  /** Espaço (mm) entre o início do espaço e a face de baixo (ou da esquerda) da chapa. */
  espacoMm: number;
  espessuraMm: number;
}

/** Contexto da prateleira ou divisória `pecaId` (ou null se não for de divisão). Usa os vãos resolvidos e a chapa da peça. */
export function contextoDaDivisao(
  familia: Familia,
  pecaId: string,
  peca: Pick<PecaResolvida, 'extensao' | 'eixo'>,
  vaos: readonly VaoResolvido[],
): ContextoDivisao | null {
  const cx = familia.caixaria;
  if (cx === undefined) return null;
  const achada = encontrarDivisaoPorPecaId(cx.raiz, pecaId);
  if (achada === null) return null;
  const vao = vaos.find((v) => v.id === achada.vaoId);
  const itens = encontrarVao(cx.raiz, achada.vaoId)?.vao.divisao?.itens;
  if (vao === undefined || itens === undefined) return null;
  const idx = achada.eixo === 'x' ? 0 : 2;
  const mm = (m: number): number => Math.round(m * 1e6) / 1e3;
  const espessuraMm = mm(peca.extensao[peca.eixo === 'x' ? 0 : peca.eixo === 'y' ? 1 : 2]!);
  const spanMm = mm(vao.max[idx]! - vao.min[idx]!);
  const indice = itens.findIndex((i) => i.id === achada.item.id);
  const espacoMm = espacosAntesDasDivisoes(itens, spanMm, espessuraMm)[indice]!;
  return { vaoId: achada.vaoId, item: achada.item, itens, indice, eixo: achada.eixo, inicioMm: mm(vao.min[idx]!), spanMm, espacoMm, espessuraMm };
}

/** Prende o espaço na faixa permitida pelos vizinhos (usado pelo arraste de mover). */
export function limitarEspacoDoContexto(c: ContextoDivisao, espacoMm: number): number {
  return limitarEspacoDaDivisao(c.itens, c.indice, espacoMm, c.spanMm, c.espessuraMm);
}

/** Faixa [mín, máx] (mm) do espaço antes da chapa. */
export function faixaDoContexto(c: ContextoDivisao): [number, number] {
  return faixaDaDivisao(c.itens, c.indice, c.spanMm, c.espessuraMm);
}

/** Soltar o arraste de mover (ou digitar a cota): põe a chapa com o espaço pedido. */
export function gravarEspacoDaDivisao(c: Pick<ContextoDivisao, 'vaoId' | 'item' | 'spanMm' | 'espessuraMm'>, espacoMm: number): string | null {
  return executarPeca('Mover divisão', (f) => definirEspacoDaDivisao(f, c.vaoId, c.item.id, espacoMm, c.spanMm, c.espessuraMm));
}
