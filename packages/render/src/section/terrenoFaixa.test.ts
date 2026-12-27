import { afterEach, describe, expect, it, vi } from 'vitest';
import { multiArea, pointInMulti } from '@hestia/geom';
import { servicoTerreno, type LinhaCorteTN, type SectionResult, type SectionRegion } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeTerrain, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList, type SectionInput } from './build.ts';
import { pickTerrenoNoCorte, terrenoCorteRealce, zerarEstatisticasFaixaTerreno, estatisticasFaixaTerreno } from './terreno.ts';

const v = (x: number, y: number) => ({ x, y });
const pt = (s: number, z: number) => ({ s, z });

function projetoComTerreno(extra: Record<string, unknown> = {}, tipo?: Record<string, unknown>): Project {
  const st = new ProjectStore(createEmptyProject());
  st.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'tn1', levelId: 'lv_0', pontos: [0, 0, 1, 20, 0, 1, 20, 20, 1, 0, 20, 1], ...extra }) } as never);
  if (tipo) {
    st.exec({ type: 'upsertTerrainType', tipo } as never);
    st.exec({ type: 'updateTerrain', id: 'tn1', patch: { tipoId: tipo.id } } as never);
  }
  return st.project;
}

const RETA: LinhaCorteTN[] = [{ terrenoId: 'tn1', papel: 'cortado', fechada: true, pontos: [pt(0, 10), pt(20, 10), pt(20, 0), pt(0, 0)] }];

const secao = (cut: SectionRegion[] = []): SectionResult =>
  ({ length: 20, zMin: 0, zMax: 12, cut, silhouette: [], beyond: [], openings: [], membranes: [], levels: [], plano: { a: v(0, 10), b: v(20, 10), depth: 12 } }) as unknown as SectionResult;

const entrada = (p: Project, s: SectionResult, extra: Partial<SectionInput> = {}): SectionInput => ({
  project: p,
  section: s,
  viewport: { cx: 10, cy: 5, zoom: 60, width: 800, height: 600 },
  theme: LIGHT,
  dark: false,
  showGrid: false,
  ...extra,
});

const comEscala = (p: Project, scale: number): Project => {
  const st = new ProjectStore(p);
  st.exec({ type: 'setSectionGraphics', patch: { scale } } as never);
  return st.project;
};

const preenchimentoSolo = (r: ReturnType<typeof buildSectionDrawList>) => r.fills.find((f) => f.hatch?.kind === 'earth' || f.hatch?.kind === 'sand' || f.hatch?.kind === 'gravel' || f.hatch?.kind === 'stone');

function retangulo(x0: number, z0: number, x1: number, z1: number) {
  return [[[v(x0, z0), v(x1, z0), v(x1, z1), v(x0, z1)]]];
}

afterEach(() => {
  vi.restoreAllMocks();
  zerarEstatisticasFaixaTerreno();
});

describe('faixa de solo do terreno no corte', () => {
  it('grama sem tipo não preenche a massa: sai a hachura earth e a cor de solo padrão', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = projetoComTerreno({ materialId: 'mat_grama' });
    const r = buildSectionDrawList(entrada(comEscala(p, 100), secao()));
    expect(r.fills[0]!.hatch).toMatchObject({ kind: 'earth' });
    const st = new ProjectStore(p);
    st.exec({ type: 'setSectionGraphics', patch: { scale: 100, style: 'shaded' } } as never);
    const ap = buildSectionDrawList(entrada(st.project, secao()));
    expect(ap.fills[0]!.color).toBe('#b5a27a');
  });

  it('areia definida no solo do tipo vence a superfície e dá a hachura sand', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = projetoComTerreno({ materialId: 'mat_grama' }, {
      id: 'tt_areia', name: 'Areia', superficieMaterialId: 'mat_grama', soloMaterialId: 'mat_areia_solo',
      intervaloCurvas: 1, mestraCada: 5, curvaPeso: 1, mestraPeso: 1.6, rotularCurvas: false, rotularCada: 1,
    });
    const r = buildSectionDrawList(entrada(comEscala(p, 100), secao()));
    expect(r.fills[0]!.hatch).toMatchObject({ kind: 'sand' });
  });

  it('sem peça, o fundo fica 8 mm de papel abaixo do terreno em 1:50 e em 1:100', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = projetoComTerreno({ materialId: 'mat_grama' });
    const altura = (scale: number): { h: number; mm: number } => {
      const r = buildSectionDrawList(entrada(comEscala(p, scale), secao()));
      const ys = r.fills[0]!.polygons.flatMap((poly) => poly.flat().map((q) => q.y));
      const h = Math.max(...ys) - Math.min(...ys);
      return { h, mm: (h * 1000) / scale };
    };
    const a50 = altura(50), a100 = altura(100);
    expect(a50.h).toBeCloseTo(0.4, 6);
    expect(a100.h).toBeCloseTo(0.8, 6);
    expect(a50.mm).toBeCloseTo(8, 6);
    expect(a100.mm).toBeCloseTo(8, 6);
  });

  it('sem peça, não há hachura na massa funda: o solo para na linha do fundo', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = comEscala(projetoComTerreno({ materialId: 'mat_grama' }), 100);
    const r = buildSectionDrawList(entrada(p, secao()));
    const f = preenchimentoSolo(r)!;
    expect(f).toBeDefined();
    expect(pointInMulti(v(10, 5), f.polygons)).toBe(false);
    expect(pointInMulti(v(10, 9.6), f.polygons)).toBe(true);
    expect(multiArea(f.polygons)).toBeCloseTo(16, 6);
  });

  it('sapata enterrada: solo do perfil à linha reta 5 mm abaixo dela, encostado na peça e sem cobrir o interior', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const peca = retangulo(8, 4, 12, 6);
    const cut: SectionRegion[] = [{
      materialId: 'mat_concreto',
      polygons: peca as never,
      sources: [{ footingId: 'f1' }],
      parts: [{ origin: { footingId: 'f1' }, polygons: peca as never }],
    }];
    const p = comEscala(projetoComTerreno({ materialId: 'mat_grama' }), 100);
    const r = buildSectionDrawList(entrada(p, secao(cut)));
    const f = preenchimentoSolo(r)!;
    expect(f).toBeDefined();
    // Fundo = 4 (base da sapata) - 5 mm em 1:100 = 3,5, o mesmo longe e debaixo da peça.
    for (const q of [v(7.75, 5), v(10, 6.25), v(7.4, 5), v(10, 6.75), v(10, 8), v(10, 3.75), v(0.1, 3.6), v(19.9, 3.6)]) expect(pointInMulti(q, f.polygons)).toBe(true);
    for (const q of [v(10, 5), v(10, 3.4), v(0.1, 3.4), v(19.9, 3.4), v(10, 10.1)]) expect(pointInMulti(q, f.polygons)).toBe(false);
    expect(Math.min(...f.polygons.flat(2).map((q) => q.y))).toBeCloseTo(3.5, 9);
    // Área exata: 20 × (10 - 3,5) menos a sapata (4 × 2).
    expect(multiArea(f.polygons)).toBeCloseTo(122, 6);
  });

  it('sem linha na base do solo cortado; a linha do terreno em cima continua forte e aberta', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = comEscala(projetoComTerreno({ materialId: 'mat_grama' }), 100);
    const r = buildSectionDrawList(entrada(p, secao()));
    expect(r.strokes.some((s) => s.pts.some((q) => Math.abs(q.y - 0) < 1e-9))).toBe(false);
    const topo = r.strokes.filter((s) => s.pts.length === 2 && s.pts.every((q) => Math.abs(q.y - 10) < 1e-9));
    expect(topo).toHaveLength(1);
    expect(topo[0]!.closed).toBe(false);
  });

  it('seleção e realce continuam valendo em toda a massa, também no meio fundo', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(RETA);
    const p = comEscala(projetoComTerreno({ materialId: 'mat_grama' }), 100);
    const s = secao();
    const paint = { visible: true, visual: 'hiddenLine', color: null, halftone: false, clareamento: 0, opacidade: 1, alpha: 1, cutPx: 3, projPx: 1, cut: { widthPx: 3 }, proj: { widthPx: 1 } } as never;
    expect(pickTerrenoNoCorte(p, s, undefined, paint, v(10, 3), 0.05)).toBe('tn1');
    const realce = terrenoCorteRealce(p, s, LIGHT, undefined, paint, { selection: ['tn1'], hover: null });
    expect(realce.fills).toHaveLength(1);
    expect(multiArea(realce.fills[0]!.polygons)).toBeCloseTo(200, 6);
    expect(pointInMulti(v(10, 2), realce.fills[0]!.polygons)).toBe(true);
  });

  it('calcula a faixa uma vez por vista e reutiliza no pan, zoom e realce em terreno de muitas curvas com 40 sapatas', () => {
    const perfil: Array<{ s: number; z: number }> = [];
    for (let i = 0; i < 900; i++) {
      const s = (i * 40) / 899;
      perfil.push({ s, z: 8 + 0.6 * Math.sin(i / 17) });
    }
    const linhas: LinhaCorteTN[] = [{ terrenoId: 'tn1', papel: 'cortado', fechada: true, pontos: [...perfil, pt(40, 0), pt(0, 0)] }];
    const corte = vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(linhas);
    const cut: SectionRegion[] = [];
    for (let i = 0; i < 40; i++) {
      const x = 0.5 + (i % 10) * 3.9;
      const z = 1 + Math.floor(i / 10) * 1.2;
      const pol = retangulo(x, z, x + 1, z + 0.5) as never;
      cut.push({ materialId: 'mat_concreto', polygons: pol, sources: [{ footingId: `f${i}` }], parts: [{ origin: { footingId: `f${i}` }, polygons: pol }] });
    }
    const p = comEscala(projetoComTerreno({ materialId: 'mat_terra' }), 100);
    const s = secao(cut);
    zerarEstatisticasFaixaTerreno();
    const t0 = performance.now();
    const r1 = buildSectionDrawList(entrada(p, s));
    const primeira = performance.now() - t0;
    expect(r1.fills.length).toBeGreaterThan(0);
    expect(estatisticasFaixaTerreno()).toEqual({ builds: 1, reuses: 0 });
    expect(corte).toHaveBeenCalledTimes(1);
    const t1 = performance.now();
    buildSectionDrawList(entrada(p, s, { viewport: { cx: 5, cy: 4, zoom: 120, width: 900, height: 500 } }));
    expect(estatisticasFaixaTerreno()).toEqual({ builds: 1, reuses: 1 });
    expect(corte).toHaveBeenCalledTimes(1);
    buildSectionDrawList(entrada(p, s, { highlight: { selection: ['tn1'], hover: null } }));
    const segunda = performance.now() - t1;
    expect(estatisticasFaixaTerreno()).toEqual({ builds: 1, reuses: 2 });
    expect(primeira).toBeLessThan(3000);
    expect(segunda).toBeLessThan(1000);
  });
});
