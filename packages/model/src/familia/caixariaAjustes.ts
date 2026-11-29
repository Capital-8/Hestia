import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { campoDaExtensao, type EixoPeca } from './caixariaAjustesAplicar.ts';
import type { Familia } from './tipos.ts';
import type { AjustePecaCaixaria } from './tiposCaixaria.ts';

/*
 * Ajuste de peças da caixaria por arraste no 3D (estilo empurrar/puxar). O ajuste é RELATIVO à medida paramétrica: a
 * peça `cx_*` é gerada pela árvore de vãos e o ajuste soma milímetros à fórmula dela. Sem fórmula visível ao usuário.
 * "Fixar" troca o relativo por uma medida absoluta (a peça deixa de acompanhar o módulo naquele eixo).
 */

export type { EixoPeca };
export { aplicarAjustesDePecas, campoDaExtensao } from './caixariaAjustesAplicar.ts';
export type FacePeca = 'min' | 'max';
type Tri = [number, number, number];
type TriNulo = [number | null, number | null, number | null];

/** Menor extensão (mm) que o arraste deixa numa peça. */
export const EXTENSAO_MINIMA_MM = 1;

const arredondar = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

const ehNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function vazioTri(v: readonly (number | null)[] | undefined, nulo: number | null): boolean {
  return v === undefined || v.every((x) => x === nulo);
}

/** Cópia profunda manual: o ajuste pode ser um rascunho do histórico (immer), que `structuredClone` não aceita. */
function copiarAjuste(a: AjustePecaCaixaria): AjustePecaCaixaria {
  const c: AjustePecaCaixaria = {};
  if (a.origem !== undefined) c.origem = [a.origem[0], a.origem[1], a.origem[2]];
  if (a.extensao !== undefined) c.extensao = [a.extensao[0], a.extensao[1], a.extensao[2]];
  if (a.fixaOrigem !== undefined) c.fixaOrigem = [a.fixaOrigem[0], a.fixaOrigem[1], a.fixaOrigem[2]];
  if (a.fixaExtensao !== undefined) c.fixaExtensao = [a.fixaExtensao[0], a.fixaExtensao[1], a.fixaExtensao[2]];
  return c;
}

/** Remove vetores zerados; `true` quando o ajuste ficou vazio. */
function limpar(a: AjustePecaCaixaria): boolean {
  if (vazioTri(a.origem, 0)) delete a.origem;
  if (vazioTri(a.extensao, 0)) delete a.extensao;
  if (vazioTri(a.fixaOrigem, null)) delete a.fixaOrigem;
  if (vazioTri(a.fixaExtensao, null)) delete a.fixaExtensao;
  return a.origem === undefined && a.extensao === undefined && a.fixaOrigem === undefined && a.fixaExtensao === undefined;
}

/** Ajuste atual da peça (cópia), ou `undefined`. */
export function ajusteDaPeca(f: Familia, pecaId: string): AjustePecaCaixaria | undefined {
  const a = f.caixaria?.ajustes?.[pecaId];
  return a === undefined ? undefined : copiarAjuste(a);
}

/** Eixos (0..2) com algum ajuste (relativo ou fixo) na peça. */
export function eixosAjustados(a: AjustePecaCaixaria | undefined): EixoPeca[] {
  if (a === undefined) return [];
  return ([0, 1, 2] as const).filter((i) => (a.origem?.[i] ?? 0) !== 0 || (a.extensao?.[i] ?? 0) !== 0 || ehNumero(a.fixaOrigem?.[i]) || ehNumero(a.fixaExtensao?.[i]));
}

/** Eixos em que a medida está fixada (absoluta). */
export function eixosFixados(a: AjustePecaCaixaria | undefined): EixoPeca[] {
  if (a === undefined) return [];
  return ([0, 1, 2] as const).filter((i) => ehNumero(a.fixaOrigem?.[i]) || ehNumero(a.fixaExtensao?.[i]));
}

function pecaAjustavel(f: Familia, pecaId: string): string | null {
  const cx = f.caixaria;
  if (cx === undefined) return 'a família não tem caixaria';
  if (!pecaId.startsWith('cx_') || !f.pecas.some((p) => p.id === pecaId)) return `peça “${pecaId}” não é da caixaria`;
  if (cx.pecasDesvinculadas?.includes(pecaId)) return 'peça editada à mão (desvinculada): re-vincule para ajustá-la por arraste';
  return null;
}

function gravar(f: Familia, pecaId: string, a: AjustePecaCaixaria): void {
  const cx = f.caixaria;
  if (cx === undefined) return;
  if (limpar(a)) {
    if (cx.ajustes !== undefined) {
      delete cx.ajustes[pecaId];
      if (Object.keys(cx.ajustes).length === 0) delete cx.ajustes;
    }
    return;
  }
  cx.ajustes = { ...cx.ajustes, [pecaId]: a };
}

/**
 * Move a face `face` do eixo `eixo` da peça em `deltaMm` (positivo = no sentido +eixo; negativo = no sentido -eixo). A face
 * oposta fica fixa. Grava como ajuste relativo (soma às fórmulas). `extensaoAtualMm` (opcional) barra a peça que ficaria
 * com menos de 1 mm. Devolve o motivo da recusa ou `null`.
 */
export function ajustarPecaCaixaria(
  f: Familia,
  pecaId: string,
  eixo: EixoPeca,
  face: FacePeca,
  deltaMm: number,
  extensaoAtualMm?: number,
): string | null {
  const recusa = pecaAjustavel(f, pecaId);
  if (recusa !== null) return recusa;
  if (!ehNumero(deltaMm)) return 'medida inválida';
  const variacao = face === 'max' ? deltaMm : -deltaMm;
  if (extensaoAtualMm !== undefined && extensaoAtualMm + variacao < EXTENSAO_MINIMA_MM) {
    return `a peça ficaria com menos de ${EXTENSAO_MINIMA_MM} mm`;
  }
  const a: AjustePecaCaixaria = copiarAjuste(f.caixaria?.ajustes?.[pecaId] ?? {});
  const origem: Tri = [...(a.origem ?? [0, 0, 0])];
  const extensao: Tri = [...(a.extensao ?? [0, 0, 0])];
  const fixaO: TriNulo = [...(a.fixaOrigem ?? [null, null, null])];
  const fixaE: TriNulo = [...(a.fixaExtensao ?? [null, null, null])];
  const deslocaOrigem = face === 'min' ? deltaMm : 0;
  if (ehNumero(fixaE[eixo])) fixaE[eixo] = arredondar(fixaE[eixo] + variacao);
  else extensao[eixo] = arredondar(extensao[eixo] + variacao);
  if (ehNumero(fixaO[eixo])) fixaO[eixo] = arredondar(fixaO[eixo] + deslocaOrigem);
  else origem[eixo] = arredondar(origem[eixo] + deslocaOrigem);
  a.origem = origem;
  a.extensao = extensao;
  a.fixaOrigem = fixaO;
  a.fixaExtensao = fixaE;
  gravar(f, pecaId, a);
  sincronizarCaixaria(f);
  return null;
}

/** Define a medida TOTAL (mm) da peça no eixo, movendo `face` (a oposta fica). Equivale a `ajustarPecaCaixaria` com a diferença. */
export function definirMedidaDaPeca(
  f: Familia,
  pecaId: string,
  eixo: EixoPeca,
  face: FacePeca,
  totalMm: number,
  extensaoAtualMm: number,
): string | null {
  if (!ehNumero(totalMm) || totalMm < EXTENSAO_MINIMA_MM) return `a medida precisa ser de pelo menos ${EXTENSAO_MINIMA_MM} mm`;
  const delta = totalMm - extensaoAtualMm;
  return ajustarPecaCaixaria(f, pecaId, eixo, face, face === 'max' ? delta : -delta, extensaoAtualMm);
}

/**
 * "Fixar medida": grava os valores atuais (mm) como absolutos nos eixos já ajustados (ou no eixo `so`). A peça deixa de
 * acompanhar o módulo nesses eixos. Sem ajuste, não faz nada.
 */
export function fixarMedidaDaPeca(
  f: Familia,
  pecaId: string,
  origemAtualMm: readonly [number, number, number],
  extensaoAtualMm: readonly [number, number, number],
  so?: EixoPeca,
): string | null {
  const recusa = pecaAjustavel(f, pecaId);
  if (recusa !== null) return recusa;
  const a: AjustePecaCaixaria = copiarAjuste(f.caixaria?.ajustes?.[pecaId] ?? {});
  const eixos = so !== undefined ? [so] : eixosAjustados(a);
  if (eixos.length === 0) return 'a peça não tem ajuste para fixar';
  const fixaO: TriNulo = [...(a.fixaOrigem ?? [null, null, null])];
  const fixaE: TriNulo = [...(a.fixaExtensao ?? [null, null, null])];
  const origem: Tri = [...(a.origem ?? [0, 0, 0])];
  const extensao: Tri = [...(a.extensao ?? [0, 0, 0])];
  for (const i of eixos) {
    fixaO[i] = arredondar(origemAtualMm[i]!);
    fixaE[i] = arredondar(extensaoAtualMm[i]!);
    origem[i] = 0;
    extensao[i] = 0;
  }
  a.origem = origem;
  a.extensao = extensao;
  a.fixaOrigem = fixaO;
  a.fixaExtensao = fixaE;
  gravar(f, pecaId, a);
  sincronizarCaixaria(f);
  return null;
}

/** "Voltar ao automático": apaga o ajuste da peça (todos os eixos ou só `so`). */
export function soltarAjusteDaPeca(f: Familia, pecaId: string, so?: EixoPeca): string | null {
  const a = f.caixaria?.ajustes?.[pecaId];
  if (a === undefined) return null;
  const copia: AjustePecaCaixaria = copiarAjuste(a);
  for (const i of so === undefined ? ([0, 1, 2] as const) : [so]) {
    if (copia.origem) copia.origem[i] = 0;
    if (copia.extensao) copia.extensao[i] = 0;
    if (copia.fixaOrigem) copia.fixaOrigem[i] = null;
    if (copia.fixaExtensao) copia.fixaExtensao[i] = null;
  }
  gravar(f, pecaId, copia);
  sincronizarCaixaria(f);
  return null;
}
