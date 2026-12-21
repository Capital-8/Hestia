/** Serializa um desenho do detalhamento em SVG (mm de papel), pelo mesmo caminho de conversão da prancha (`partsOf`). */
import { partsOf } from '../../packages/render/src/sheet/convert.ts';
import { LIGHT } from '../../packages/render/src/plan/types.ts';
import type { DesenhoDetalhe } from '../../packages/render/src/detalhamento/index.ts';

const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface SvgDesenho {
  /** Conteúdo SVG (sem o elemento raiz) em mm de papel, origem no canto superior esquerdo da caixa + margem. */
  corpo: string;
  larguraMm: number;
  alturaMm: number;
}

/** Margem em mm de papel em volta do desenho. */
const MARGEM = 6;

export function desenhoParaSvg(d: DesenhoDetalhe, perfilSemFundo = false): SvgDesenho {
  const k = 1000 / d.escala;
  const c = d.caixa;
  const larguraMm = (c.maxX - c.minX) * k + 2 * MARGEM;
  const alturaMm = (c.maxY - c.minY) * k + 2 * MARGEM;
  const to = (q: { x: number; y: number }) => ({ x: (q.x - c.minX) * k + MARGEM, y: (q.y - c.minY) * k + MARGEM });
  const partes = partsOf(d.lista, to, LIGHT);
  const y = (v: number): number => alturaMm - v;
  const out: string[] = [];
  if (!perfilSemFundo) out.push(`<rect x="0" y="0" width="${n(larguraMm)}" height="${n(alturaMm)}" fill="${d.lista.background}"/>`);
  for (const f of partes.fills) {
    const dd = f.polygons.map((poly) => poly.map((ring) => `M${ring.map((q) => `${n(q.x)} ${n(y(q.y))}`).join('L')}Z`).join('')).join('');
    out.push(`<path d="${dd}" fill="${f.color}" fill-rule="evenodd" stroke="none"/>`);
  }
  for (const s of partes.paths) {
    const dd = `M${s.pts.map((q) => `${n(q.x)} ${n(y(q.y))}`).join('L')}${s.closed ? 'Z' : ''}`;
    out.push(`<path d="${dd}" fill="none" stroke="${s.color}" stroke-width="${n(s.widthMm)}" stroke-linejoin="round" stroke-linecap="round"${s.dashMm ? ` stroke-dasharray="${s.dashMm.map(n).join(' ')}"` : ''}/>`);
  }
  for (const t of partes.texts) {
    const x = n(t.at.x);
    const yy = n(y(t.at.y));
    out.push(
      `<text x="${x}" y="${yy}" font-size="${n(t.sizeMm)}" fill="${t.color}" text-anchor="${t.center ? 'middle' : 'start'}" font-family="Helvetica, Arial, Liberation Sans, sans-serif"${t.rotation ? ` transform="rotate(${n(-t.rotation)} ${x} ${yy})"` : ''}>${esc(t.text)}</text>`,
    );
  }
  return { corpo: out.join('\n'), larguraMm, alturaMm };
}

/** Documento SVG completo de um desenho, em `pxPorMm` pixels por mm de papel. */
export function svgCompleto(corpo: string, larguraMm: number, alturaMm: number, pxPorMm: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(larguraMm * pxPorMm)}" height="${Math.ceil(alturaMm * pxPorMm)}" viewBox="0 0 ${n(larguraMm)} ${n(alturaMm)}">\n${corpo}\n</svg>\n`;
}
