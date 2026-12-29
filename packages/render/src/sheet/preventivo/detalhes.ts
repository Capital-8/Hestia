import { unitsOf, valoresDoDetalhePreventivo, viewportAnchor, definicaoDoDetalhePreventivo, type DetalhePreventivoId, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../../i18n.ts';
import { emptyParts, type ViewportParts } from '../types.ts';
import { Desenho } from './desenho.ts';
import { desenharAbrigoGas } from './detAbrigoGas.ts';
import { desenharAbrigoMangueira } from './detAbrigoMangueira.ts';
import { desenharAcionadorCentral } from './detAcionadorCentral.ts';
import { desenharExtintorParede, desenharExtintorPiso } from './detExtintor.ts';
import { desenharPlacasAltura } from './detPlacasAltura.ts';
import { desenharRegistroRecalque } from './detRegistroRecalque.ts';

/*
 * Detalhes construtivos do preventivo como vista de prancha. O desenho é calculado em mm reais e convertido pela escala da
 * vista; o resultado é centrado na âncora da caixa. Sem o projeto no cálculo (só o separador decimal), o cache da prancha
 * guarda o desenho por chave de vista, escala e caixa, e mover a vista não recalcula nada.
 */

export type DetalhePreventivoSource = Extract<SheetViewSource, { kind: 'detalhePreventivo' }>;

type Desenhista = (valores: Record<string, number>, lang: Lang, d: Desenho) => void;

const DESENHISTAS: Record<DetalhePreventivoId, Desenhista> = {
  'placas-altura': desenharPlacasAltura,
  'extintor-parede': desenharExtintorParede,
  'extintor-piso': desenharExtintorPiso,
  'abrigo-mangueira': desenharAbrigoMangueira,
  'registro-recalque': desenharRegistroRecalque,
  'abrigo-gas': desenharAbrigoGas,
  'acionador-central': desenharAcionadorCentral,
};

/** Desenha o detalhe na origem (0, 0) do papel e devolve o pincel com a caixa do que foi desenhado. */
export function desenhoDoDetalhe(view: DetalhePreventivoSource, scale: number, lang: Lang, dec: ',' | '.'): Desenho {
  const d = new Desenho(1 / scale, dec);
  DESENHISTAS[view.detalhe](valoresDoDetalhePreventivo(view.detalhe, view.valores), lang, d);
  return d;
}

/** Folga em volta do desenho (mm de papel). */
const FOLGA_MM = 6;

/** Tamanho do conteúdo (mm de papel) do detalhe na escala dada, com a folga. */
export function detalhePreventivoContentMm(p: Project, view: DetalhePreventivoSource, scale: number, lang: Lang = 'pt'): { w: number; h: number } {
  const d = desenhoDoDetalhe(view, scale, lang, unitsOf(p).decimalSymbol);
  if (d.vazio) return { w: 60, h: 40 };
  return { w: (d.caixa.maxX - d.caixa.minX) * d.k + 2 * FOLGA_MM, h: (d.caixa.maxY - d.caixa.minY) * d.k + 2 * FOLGA_MM };
}

/** Escala de nascimento do detalhe (denominador). */
export const escalaDoDetalhePreventivo = (id: DetalhePreventivoId): number => definicaoDoDetalhePreventivo(id).escala;

/** Partes do detalhe na caixa da vista: o desenho fica centrado na âncora da vista. */
export function detalhePreventivoPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind !== 'detalhePreventivo') return emptyParts();
  const d = desenhoDoDetalhe(vp.view, vp.scale, lang, unitsOf(p).decimalSymbol);
  if (d.vazio) return emptyParts();
  const a = viewportAnchor(vp);
  const cx = ((d.caixa.minX + d.caixa.maxX) / 2) * d.k;
  const cy = ((d.caixa.minY + d.caixa.maxY) / 2) * d.k;
  const dx = a.x - cx;
  const dy = a.y - cy;
  const o = d.out;
  const mv = (q: { x: number; y: number }): { x: number; y: number } => ({ x: q.x + dx, y: q.y + dy });
  return {
    fills: o.fills.map((f) => ({ ...f, polygons: f.polygons.map((poly) => poly.map((ring) => ring.map(mv))) })),
    paths: o.paths.map((s) => ({ ...s, pts: s.pts.map(mv) })),
    texts: o.texts.map((t) => ({ ...t, at: mv(t.at) })),
  };
}
