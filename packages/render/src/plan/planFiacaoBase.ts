import type { LayoutEletrico, TextoColocado } from './planFiacao.ts';
import type { CaixaMm, Ocupacao } from './planFiacaoPosicao.ts';

/* O que a colocação de textos e de chamadas da planta elétrica tem em comum: o contexto e a escrita em mm de papel. */

export const TEXTO_PONTO_MM = 2.1;
export const LINHA_TEXTO_MM = 2.6;
export const TRACO_FIO_MM = 0.22;
export const TRACO_CHAMADA_MM = 0.13;
export const RAIO_NUMERO_MM = 2.4;

export interface Contexto {
  oc: Ocupacao;
  k: number;
  escala: number;
  ink: string;
  out: LayoutEletrico;
}

export const emModelo = (ctx: Contexto, x: number, y: number): { x: number; y: number } => ({ x: x / ctx.k, y: y / ctx.k });

export function traco(ctx: Contexto, pts: readonly (readonly [number, number])[], mm: number, color: string, role: string, closed = false): void {
  ctx.out.strokes.push({ pts: pts.map(([x, y]) => emModelo(ctx, x, y)), closed, widthPx: 1, papel: { mm, escala: ctx.escala }, color, alpha: 1, role });
}

export function rotulo(ctx: Contexto, x: number, y: number, text: string, mm: number): void {
  ctx.out.labels.push({ at: emModelo(ctx, x, y), text, color: ctx.ink, center: true, vcentro: true, papel: { escala: ctx.escala, fontMm: mm } });
}

export function registrarTexto(ctx: Contexto, caixa: CaixaMm, tipo: TextoColocado['tipo'], texto: string): void {
  ctx.oc.texto(caixa);
  ctx.out.textos.push({ caixa, tipo, texto });
}
