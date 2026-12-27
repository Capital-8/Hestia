import { afterEach, describe, expect, it, vi } from 'vitest';
import { multiArea, pointInMulti, type MultiPolygon } from '@hestia/geom';
import { servicoTerreno, type LinhaCorteTN, type SectionOrigin, type SectionRegion, type SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeTerrain, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList, type SectionInput } from './build.ts';
import { estatisticasFaixaTerreno, faixasDoSoloNoCorte, pickTerrenoNoCorte, zerarEstatisticasFaixaTerreno } from './terreno.ts';
import { sectionStyleOf } from './style.ts';

/** Fundo reto do solo no corte: uma só cota para o corte inteiro, peças e vazios fora da hachura. Escala 1:100: 8 mm = 0,8 m e 5 mm = 0,5 m. */

const v = (x: number, y: number) => ({ x, y });
const pt = (s: number, z: number) => ({ s, z });

/** Solo cortado de `topo`, fechado pelo kernel na base `baseZ`. */
const linha = (topo: Array<[number, number]>, baseZ = 0, terrenoId = 'tn1'): LinhaCorteTN => ({
  terrenoId,
  papel: 'cortado',
  fechada: true,
  pontos: [...topo.map(([s, z]) => pt(s, z)), pt(topo[topo.length - 1]![0], baseZ), pt(topo[0]![0], baseZ)],
});
const PLANO: Array<[number, number]> = [[0, 10], [20, 10]];

const ret = (x0: number, z0: number, x1: number, z1: number): MultiPolygon => [[[v(x0, z0), v(x1, z0), v(x1, z1), v(x0, z1)]]];
const peca = (origin: SectionOrigin, polygons: MultiPolygon): SectionRegion => ({ materialId: 'mat_concreto', polygons, sources: [origin], parts: [{ origin, polygons }] });

const secao = (cut: SectionRegion[] = []): SectionResult =>
  ({ length: 20, zMin: 0, zMax: 12, cut, silhouette: [], beyond: [], openings: [], membranes: [], levels: [], plano: { a: v(0, 10), b: v(20, 10), depth: 12 } }) as unknown as SectionResult;

function projeto(ids: string[] = ['tn1']): Project {
  const st = new ProjectStore(createEmptyProject());
  for (const id of ids) st.exec({ type: 'addTerrain', terrain: makeTerrain({ id, levelId: 'lv_0', pontos: [0, 0, 10, 20, 0, 10, 20, 20, 10, 0, 20, 10] }) } as never);
  st.exec({ type: 'setSectionGraphics', patch: { scale: 100 } } as never);
  return st.project;
}

const entrada = (p: Project, s: SectionResult, extra: Partial<SectionInput> = {}): SectionInput => ({
  project: p, section: s, viewport: { cx: 10, cy: 5, zoom: 60, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false, ...extra,
});

/** Todos os anéis do solo (um multipolígono por terreno), pela mesma função que o DXF usa. */
function solo(p: Project, s: SectionResult, linhas: LinhaCorteTN[]): MultiPolygon {
  vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(linhas);
  return faixasDoSoloNoCorte(p, s, 100).flatMap((f) => f.faixa);
}
const fundoDe = (m: MultiPolygon): number => Math.min(...m.flat(2).map((q) => q.y));
const tem = (m: MultiPolygon, x: number, z: number): boolean => pointInMulti(v(x, z), m);

afterEach(() => {
  vi.restoreAllMocks();
  zerarEstatisticasFaixaTerreno();
});

describe('solo do corte com fundo reto', () => {
  it('a mesma cota em todo o corte, com dois terrenos e degrau vertical no perfil', () => {
    const linhas = [linha([[0, 10], [5, 10], [5, 8], [9, 8]]), linha([[11, 9], [20, 9]], 0, 'tn2')];
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(linhas);
    const faixas = faixasDoSoloNoCorte(projeto(['tn1', 'tn2']), secao(), 100);
    expect(faixas).toHaveLength(2);
    // Menor terreno = 8; fundo = 7,2 nos dois, mesmo no terreno que só desce a 9.
    for (const f of faixas) expect(fundoDe(f.faixa)).toBeCloseTo(7.2, 9);
    expect(multiArea(faixas[0]!.faixa)).toBeCloseTo(5 * 2.8 + 4 * 0.8, 6);
    expect(multiArea(faixas[1]!.faixa)).toBeCloseTo(9 * 1.8, 6);
  });

  it('terreno inclinado: fundo horizontal 8 mm abaixo do ponto mais baixo, nunca mais fino que isso', () => {
    const m = solo(projeto(), secao(), [linha([[0, 12], [20, 9]])]);
    expect(fundoDe(m)).toBeCloseTo(8.2, 9);
    expect(m.flat(2).filter((q) => Math.abs(q.y - 8.2) < 1e-9).map((q) => q.x).sort((a, b) => a - b)).toEqual([0, 20]);
    expect(multiArea(m)).toBeCloseTo(20 * (10.5 - 8.2), 6);
  });

  it('piscina: a terra encosta por fora, passa por baixo e não entra na água nem na borda livre', () => {
    const casco: MultiPolygon = [[[v(6, 7), v(14, 7), v(14, 10), v(13.8, 10), v(13.8, 7.2), v(6.2, 7.2), v(6.2, 10), v(6, 10)]]];
    const m = solo(projeto(), secao([peca({ poolId: 'p1' }, casco), peca({ poolId: 'p1' }, ret(6.2, 7.2, 13.8, 9.8))]), [linha(PLANO)]);
    expect(fundoDe(m)).toBeCloseTo(6.5, 9);
    for (const [x, z] of [[5.9, 8], [14.1, 8], [10, 6.8], [1, 6.6]] as const) expect(tem(m, x, z)).toBe(true);
    for (const [x, z] of [[10, 8], [10, 9.9], [6.1, 8], [10, 7.1]] as const) expect(tem(m, x, z)).toBe(false);
    expect(multiArea(m)).toBeCloseTo(20 * 3.5 - 8 * 3, 6);
  });

  it('sapatas em cotas diferentes: a mais funda dá a cota; a estaca não abaixa a linha e a terra encosta nela', () => {
    const cut = [
      peca({ footingId: 'rasa' }, ret(2, 8.5, 3.5, 9)),
      peca({ footingId: 'funda' }, ret(10, 6, 12, 6.5)),
      peca({ pileId: 'e1' }, ret(16, 1, 16.4, 9.5)),
      peca({ beamId: 'b1' }, ret(5, 9.4, 5.2, 10)),
    ];
    const m = solo(projeto(), secao(cut), [linha(PLANO)]);
    expect(fundoDe(m)).toBeCloseTo(5.5, 9);
    for (const [x, z] of [[2.7, 5.6], [2.7, 8.2], [11, 5.6], [15.9, 5.6], [16.5, 5.6]] as const) expect(tem(m, x, z)).toBe(true);
    for (const [x, z] of [[16.2, 5.6], [16.2, 9], [11, 6.2], [16.2, 3], [15.9, 5.4]] as const) expect(tem(m, x, z)).toBe(false);
  });

  it('viga aérea, parede do pavimento superior e peça fora do terreno não mudam a cota', () => {
    const cut = [peca({ beamId: 'aerea' }, ret(4, 12.5, 8, 13)), peca({ wallId: 'sup' }, ret(9, 13, 9.2, 16)), peca({ footingId: 'fora' }, ret(30, 1, 31, 2))];
    expect(fundoDe(solo(projeto(), secao(cut), [linha(PLANO)]))).toBeCloseTo(9.2, 9);
  });

  it('parede enterrada define a cota e a base rasa do terreno não a segura', () => {
    const m = solo(projeto(), secao([peca({ wallId: 'muro' }, ret(8, 7, 8.2, 11))]), [linha(PLANO, 9.5)]);
    expect(fundoDe(m)).toBeCloseTo(6.5, 9);
    expect(tem(m, 1, 6.6)).toBe(true);
  });

  it('base do terreno rasa: realce, revelar e clique descem até o fundo e não deixam linha da base no meio da hachura', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue([linha(PLANO, 9.5)]);
    const p = projeto();
    const s = secao([peca({ footingId: 'f' }, ret(8, 7, 9, 8))]);
    const r = buildSectionDrawList(entrada(p, s, { highlight: { selection: ['tn1'], hover: null }, revealed: new Set(['tn1']) }));
    expect(r.strokes.some((x) => x.pts.some((q) => Math.abs(q.y - 9.5) < 1e-9))).toBe(false);
    expect(r.strokes.filter((x) => x.closed && x.pts.some((q) => Math.abs(q.y - 6.5) < 1e-9))).toHaveLength(2);
    expect(pickTerrenoNoCorte(p, s, undefined, sectionStyleOf(p, 60).paint.site, v(2, 7), 0.05)).toBe('tn1');
    // Nenhum traço na linha do fundo sem seleção nem revelar.
    const limpo = buildSectionDrawList(entrada(p, s));
    expect(limpo.strokes.some((x) => x.pts.filter((q) => Math.abs(q.y - 6.5) < 1e-9).length >= 2)).toBe(false);
  });

  /** Caixa enterrada: paredes em x = 6 e 14, piso entre as faces internas (os cantos só se tocam num ponto) e laje por cima. */
  const subsolo = (comLaje: boolean): SectionRegion[] => [
    peca({ wallId: 'pe' }, ret(6, 7, 6.2, 10)),
    peca({ wallId: 'pd' }, ret(13.8, 7, 14, 10)),
    peca({ floorId: 'piso' }, ret(6.2, 6.85, 13.8, 7)),
    ...(comLaje ? [peca({ slabId: 'laje' }, ret(6, 10, 14, 10.15))] : []),
  ];

  it.each([true, false])('subsolo continua vazio (laje de cobertura: %s); há terra dos lados e por baixo', (comLaje) => {
    const m = solo(projeto(), secao(subsolo(comLaje)), [linha(PLANO)]);
    expect(fundoDe(m)).toBeCloseTo(6.35, 9);
    for (const [x, z] of [[5.9, 8], [14.1, 8], [10, 6.6], [6.1, 6.6]] as const) expect(tem(m, x, z)).toBe(true);
    for (const [x, z] of [[10, 8], [6.25, 7.05], [13.75, 9.95], [10, 9.9], [10, 6.9]] as const) expect(tem(m, x, z)).toBe(false);
  });

  it('terra sobre uma laje enterrada continua ligada à terra dos lados', () => {
    const cut = [peca({ slabId: 'teto' }, ret(6, 8, 14, 8.2)), peca({ wallId: 'pe' }, ret(6, 6, 6.2, 8)), peca({ wallId: 'pd' }, ret(13.8, 6, 14, 8)), peca({ floorId: 'piso' }, ret(6.2, 6, 13.8, 6.15))];
    const m = solo(projeto(), secao(cut), [linha(PLANO)]);
    expect(tem(m, 10, 9)).toBe(true);
    expect(tem(m, 10, 7)).toBe(false);
  });

  it('o DXF recebe a mesma geometria da tela e os dois usam um só cálculo por seção e escala', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue([linha(PLANO, 9.5)]);
    const p = projeto();
    const s = secao(subsolo(true));
    // O corte além do plano é aparado pelo terreno a cada montagem: isso não pode refazer o solo.
    s.beyond.push({ materialId: 'mat_concreto', polygons: ret(1, 8, 2, 11), wallId: 'fundo', layerIndex: 0, depth: 1 });
    zerarEstatisticasFaixaTerreno();
    const tela = buildSectionDrawList(entrada(p, s)).fills.find((f) => f.hatch?.kind === 'earth')!;
    buildSectionDrawList(entrada(p, s, { viewport: { cx: 4, cy: 6, zoom: 200, width: 500, height: 400 } }));
    buildSectionDrawList(entrada(p, s, { highlight: { selection: ['tn1'], hover: null } }));
    pickTerrenoNoCorte(p, s, undefined, sectionStyleOf(p, 60).paint.site, v(1, 7), 0.05);
    const dxf = faixasDoSoloNoCorte(p, s, 100);
    expect(estatisticasFaixaTerreno()).toEqual({ builds: 1, reuses: 3 });
    expect(dxf[0]!.faixa).toBe(tela.polygons);
  });
});
