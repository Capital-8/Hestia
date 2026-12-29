import { describe, expect, it } from 'vitest';
import { definicaoDoDetalhePreventivo, valoresDoDetalhePreventivo, type DetalhePreventivoId } from '@hestia/model';
import { desenhoDoDetalhe } from './detalhes.ts';
import { larguraTexto, TRACO_FINO } from './desenho.ts';

/*
 * Sobreposições nos detalhes de extintor do preventivo (parede e piso): nenhuma linha de chamada ou de cota passa por dentro de
 * um texto, e nenhuma borda do quadro corta um texto (em todos os idiomas). A caixa do texto é a mesma estimativa do desenho.
 */

type Caixa = { x0: number; y0: number; x1: number; y1: number; texto: string };
type Pt = { x: number; y: number };

function caixasDoTexto(d: ReturnType<typeof desenhoDoDetalhe>): Caixa[] {
  return d.out.texts
    .filter((t) => (t.rotation ?? 0) === 0)
    .map((t) => {
      const w = larguraTexto(t.text, t.sizeMm);
      const x0 = t.center ? t.at.x - w / 2 : t.at.x;
      return { x0, y0: t.at.y, x1: x0 + w, y1: t.at.y + t.sizeMm, texto: t.text };
    });
}

/** O segmento (a, b) toca o retângulo da caixa (amostragem fina, com margem em mm de papel). */
function segmentoTocaCaixa(a: Pt, b: Pt, c: Caixa, margem: number): boolean {
  for (let i = 0; i <= 400; i++) {
    const t = i / 400;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (x >= c.x0 - margem && x <= c.x1 + margem && y >= c.y0 - margem && y <= c.y1 + margem) return true;
  }
  return false;
}

function cruzamentos(id: DetalhePreventivoId, filtro: (s: { pts: Pt[]; closed: boolean; widthMm: number; dashMm?: [number, number] }) => boolean): string[] {
  const escala = definicaoDoDetalhePreventivo(id).escala;
  const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id, valores: valoresDoDetalhePreventivo(id) }, escala, 'pt', ',');
  const caixas = caixasDoTexto(d);
  const achados: string[] = [];
  for (const s of d.out.paths.filter(filtro)) {
    for (let i = 0; i + 1 < s.pts.length; i++) {
      for (const c of caixas) {
        if (segmentoTocaCaixa(s.pts[i]!, s.pts[i + 1]!, c, 0.3)) achados.push(`${id}: traço (${s.pts[i]!.x.toFixed(1)},${s.pts[i]!.y.toFixed(1)})-(${s.pts[i + 1]!.x.toFixed(1)},${s.pts[i + 1]!.y.toFixed(1)}) toca "${c.texto}"`);
      }
    }
  }
  return achados;
}

/** Linhas de chamada e de cota: traços finos de dois pontos, abertos e sem tracejado. */
const chamadaOuCota = (s: { pts: Pt[]; closed: boolean; widthMm: number; dashMm?: [number, number] }): boolean => s.pts.length === 2 && !s.closed && !s.dashMm && s.widthMm === TRACO_FINO;

/** Bordas do quadro de fundo (preenchimento '#eef0f2') como segmentos. */
function bordasDoQuadro(d: ReturnType<typeof desenhoDoDetalhe>): Array<[Pt, Pt]> {
  const f = d.out.fills.find((x) => x.color === '#eef0f2');
  const ring = f?.polygons[0]?.[0] ?? [];
  return ring.map((q, i) => [q, ring[(i + 1) % ring.length]!] as [Pt, Pt]);
}

describe('extintor do preventivo: textos sem cruzamento', () => {
  for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
    it(`no extintor na parede (${lang}), a linha de chamada não passa por nenhum texto`, () => {
      const id = 'extintor-parede' as const;
      const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id, valores: valoresDoDetalhePreventivo(id) }, definicaoDoDetalhePreventivo(id).escala, lang, ',');
      const caixas = caixasDoTexto(d);
      const achados = d.out.paths.filter(chamadaOuCota).flatMap((s) => caixas.filter((c) => segmentoTocaCaixa(s.pts[0]!, s.pts[1]!, c, 0.3)).map((c) => `linha (${s.pts[0]!.x.toFixed(2)},${s.pts[0]!.y.toFixed(2)})-(${s.pts[1]!.x.toFixed(2)},${s.pts[1]!.y.toFixed(2)}) toca "${c.texto}" em (${c.x0.toFixed(2)},${c.y0.toFixed(2)})-(${c.x1.toFixed(2)},${c.y1.toFixed(2)})`));
      expect(achados).toEqual([]);
    });

    it(`no extintor na parede (${lang}), nenhum texto é cortado pela borda do quadro`, () => {
      const id = 'extintor-parede' as const;
      const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id, valores: valoresDoDetalhePreventivo(id) }, definicaoDoDetalhePreventivo(id).escala, lang, ',');
      const caixas = caixasDoTexto(d);
      const achados = bordasDoQuadro(d).flatMap(([a, b]) => caixas.filter((c) => segmentoTocaCaixa(a, b, c, 0.3)).map((c) => `borda corta "${c.texto}"`));
      expect(achados).toEqual([]);
    });
  }

  it('no extintor sobre suporte, nenhuma linha de chamada ou cota passa por um texto', () => {
    expect(cruzamentos('extintor-piso', chamadaOuCota)).toEqual([]);
  });
});

