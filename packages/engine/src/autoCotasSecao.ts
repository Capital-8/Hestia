import type { Vec2 } from '@hestia/geom';
import {
  dimensionFormatStyle,
  dimensionLeaderBandMm,
  dimensionStyleFor,
  formatDimension,
  sectionLineOf,
  unitsOf,
  type Dimension,
  type Id,
  type Project,
  type SectionView,
} from '@hestia/model';
import { chamadasPrevistas } from './autoCotasTexto.ts';
import { computeSection, type SectionResult } from './section.ts';

/** Lado da vista onde a cadeia vertical é lançada. */
export type LadoCotaSecao = 'esquerda' | 'direita' | 'ambos';

export interface AutoCotaSecaoOptions {
  /** Alturas entre níveis (cadeia externa). Padrão `true`. */
  niveis?: boolean;
  /** Peitoris e vergas dos vãos visíveis, com os níveis como origem (cadeia interna). Padrão `true`. */
  vaos?: boolean;
  /** Lado da vista: esquerda, direita (padrão) ou ambos. */
  lado?: LadoCotaSecao;
  /** Escala da vista (denominador 1:N) que converte mm de papel em metros. Padrão 100. */
  escala?: number;
  /** Distância da primeira linha ao elemento mais saliente do lado, em mm de papel. Padrão 10. */
  offsetMm?: number;
  /** Espaçamento entre linhas de cota, em mm de papel. Padrão 7. */
  espacamentoMm?: number;
  /** Altura do texto do valor, em mm de papel. Padrão: a do estilo de cotas do projeto. */
  textoMm?: number;
}

const MESMA = 0.02;
const MIN_TRECHO = 0.01;

const extremosT = (r: SectionResult): { min: number; max: number } => {
  const xs: number[] = [];
  const add = (polys: SectionResult['silhouette']): void => {
    for (const poly of polys) for (const ring of poly) for (const p of ring as Vec2[]) xs.push(p.x);
  };
  add(r.silhouette);
  for (const b of r.beyond) add(b.polygons);
  for (const o of r.openings) add(o.polygons);
  if (xs.length === 0) return { min: 0, max: r.length };
  return { min: Math.min(...xs), max: Math.max(...xs) };
};

const unicos = (valores: readonly number[]): number[] => {
  const out: number[] = [];
  for (const v of [...valores].filter(Number.isFinite).sort((a, b) => a - b)) {
    if (out.length === 0 || Math.abs(out[out.length - 1]! - v) > MESMA) out.push(v);
  }
  return out;
};

/**
 * Cotas verticais automáticas de cortes e elevações. A geometria é a da vista em `(t, z)`: cadeia interna com os
 * peitoris e vergas dos vãos visíveis (mais os níveis como origem) e cadeia externa com as alturas entre níveis.
 * Devolve as cotas prontas para `annotations.dimensions` da vista, sem repetir cadeia idêntica.
 */
export function cotasVerticaisSecao(
  p: Project,
  view: Pick<SectionView, 'id' | 'name' | 'kind' | 'a' | 'b' | 'depth' | 'vertices' | 'refs'>,
  opts: AutoCotaSecaoOptions = {},
): Dimension[] {
  if (view.kind !== 'section' && view.kind !== 'elevation') return [];
  const niveisOn = opts.niveis !== false;
  const vaosOn = opts.vaos !== false;
  if (!niveisOn && !vaosOn) return [];
  const result = computeSection(p, sectionLineOf(p, view as SectionView));
  const escalaLv = opts.escala !== undefined && Number.isFinite(opts.escala) && opts.escala > 0 ? opts.escala : 100;
  const mPorMm = escalaLv / 1000;
  const offset = (opts.offsetMm ?? 10) * mPorMm;
  const espacamento = (opts.espacamentoMm ?? 7) * mPorMm;
  const estilo = dimensionStyleFor(p.settings, {});
  const textoMm = opts.textoMm ?? (estilo.textHeight > 0 ? estilo.textHeight : 2.5);
  const unidades = unitsOf(p);
  const formato = dimensionFormatStyle(estilo);
  const faixa = (pistas: number): number => (dimensionLeaderBandMm(textoMm, estilo.stackSpacing, pistas) + estilo.textGap + textoMm * 1.25 + 1) * mPorMm;
  const largura = (t0: number, t1: number): number =>
    Math.max(1, formatDimension({ id: 'auto', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 0 }, Math.round((t1 - t0) * 1000) / 1000, unidades, formato).length) * textoMm * 0.6 * mPorMm;

  const zNiveis = unicos(p.levels.map((l) => l.elevation));
  const zVaos = unicos([...zNiveis, ...result.openings.flatMap((o) => [o.z0, o.z1])]);
  const candidatas: Array<{ tipo: 'vaos' | 'niveis'; zs: number[] }> = [];
  if (vaosOn && zVaos.length >= 2) candidatas.push({ tipo: 'vaos', zs: zVaos });
  if (niveisOn && zNiveis.length >= 2) candidatas.push({ tipo: 'niveis', zs: zNiveis });
  // Cadeia idêntica à anterior (sem vãos ou só níveis) não se repete.
  const cadeias = candidatas.filter((c, i) => !candidatas.slice(0, i).some((prev) => prev.zs.length === c.zs.length && prev.zs.every((z, k) => Math.abs(z - c.zs[k]!) <= MESMA)));
  if (cadeias.length === 0) return [];

  const ext = extremosT(result);
  const lados: Array<'esquerda' | 'direita'> = opts.lado === 'ambos' ? ['esquerda', 'direita'] : [opts.lado === 'esquerda' ? 'esquerda' : 'direita'];
  const out: Dimension[] = [];
  for (const lado of lados) {
    const baseX = lado === 'direita' ? ext.max : ext.min;
    let dist = offset;
    const niveisSegs = zNiveis.slice(0, -1).map((z0, i) => ({ z0, z1: zNiveis[i + 1]! }));
    for (const c of cadeias) {
      let segs = c.zs.slice(0, -1).map((z0, i) => ({ i, t0: z0, t1: c.zs[i + 1]! })).filter((s) => s.t1 - s.t0 >= MIN_TRECHO);
      // A corrente parcial (vãos) não repete um trecho que já é a corrente total de níveis (ex.: 0→3,10 e 6,35→7,25).
      if (c.tipo === 'vaos' && niveisOn) {
        segs = segs.filter((s) => !niveisSegs.some((n) => Math.abs(n.z0 - s.t0) <= MESMA && Math.abs(n.z1 - s.t1) <= MESMA));
      }
      if (segs.length === 0) continue;
      const offsetDim = lado === 'direita' ? -dist : dist;
      for (const s of segs) {
        const a: Vec2 = { x: baseX, y: s.t0 };
        const b: Vec2 = { x: baseX, y: s.t1 };
        out.push({ id: `auto-sec-${view.id}-${lado}-${c.tipo}-${s.i}`, a, b, offset: offsetDim, mode: 'vertical' });
      }
      const chamadas = chamadasPrevistas(segs, largura, estilo.textGap * mPorMm, 0.4 * mPorMm);
      dist += chamadas > 0 ? Math.max(espacamento, faixa(Math.ceil(chamadas / 2))) : espacamento;
    }
  }
  return out;
}

/** Cotas verticais automáticas antigas desta vista (ids `auto-sec-<vista>-…`) que a nova geração substitui. */
export function cotasSecaoAutomaticasSubstituidas(existentes: readonly Dimension[], viewId: Id): Id[] {
  const prefixo = `auto-sec-${viewId}-`;
  return existentes.filter((d) => d.id.startsWith(prefixo)).map((d) => d.id);
}
