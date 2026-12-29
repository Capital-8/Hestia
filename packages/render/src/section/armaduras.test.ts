import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  sectionLineOf,
  type ArmaduraDef,
  type Project,
  type SectionView,
} from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { COR_LONGITUDINAL_PILAR } from '../armaduras/index.ts';
import { buildSectionDrawList, type SectionInput } from './build.ts';
import {
  ALPHA_ARMADURA_OCULTA,
  ALPHA_CONTORNO_ISOLADO,
  DIAMETRO_MIN_ARMADURA_MM,
  opsDeArmadurasDaSecao,
  projetarArmadurasDaSecao,
} from './armaduras.ts';
import { sectionPartsOf } from '../sheet/viewports.ts';

const ARMADURA_PILAR: ArmaduraDef[] = [
  { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
  { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
];

function projetoPilar(): Project {
  const p = createEmptyProject('Armaduras 2D');
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: ARMADURA_PILAR };
  p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
  p.views = [{ ...VISTA_CORTE }, { ...VISTA_ELEVACAO }];
  return p;
}

const VISTA_CORTE: SectionView = {
  id: 'sv_corte',
  name: 'Corte 2D',
  kind: 'section',
  a: { x: 0, y: 2 },
  b: { x: 4, y: 2 },
  depth: 4,
};

const VISTA_ELEVACAO: SectionView = {
  id: 'sv_elev',
  name: 'Elevação 2D',
  kind: 'elevation',
  a: { x: 3, y: 0 },
  b: { x: 3, y: 6 },
  depth: 4,
};

function entrada(project: Project, view: SectionView, extra: Partial<SectionInput> = {}): SectionInput {
  return {
    project,
    view,
    section: computeSection(project, sectionLineOf(project, view)),
    viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
    ...extra,
  };
}

const coresDasPrimitivas = [
  COR_LONGITUDINAL_PILAR,
  '#e11d48',
  '#f59e0b',
  '#10b981',
  '#8b5cf6',
  '#3b82f6',
  '#06b6d4',
  '#ec4899',
  '#a3e635',
];
const corArmadura = (c: string): boolean => coresDasPrimitivas.includes(c);

describe('armaduras 2D no corte/elevação (DrawList)', () => {
  it('off ou sem a opção produz exatamente a mesma lista do desenho normal', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const normal = buildSectionDrawList(base);
    const semArmadura = buildSectionDrawList({ ...base, armaduras: undefined });
    const off = buildSectionDrawList({ ...base, armaduras: { modo: 'off' } });
    expect(semArmadura).toEqual(normal);
    expect(off).toEqual(normal);
  });

  it('sobrepor acrescenta dots preenchidos e linhas coloridos por papel sem remover o desenho normal', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const normal = buildSectionDrawList(base);
    const sobre = buildSectionDrawList({ ...base, armaduras: { modo: 'sobrepor' } });
    // O desenho normal permanece como prefixo; as armaduras entram no fim das camadas de fill/stroke.
    expect(sobre.background).toBe(normal.background);
    expect(sobre.labels.slice(0, normal.labels.length)).toEqual(normal.labels);
    expect(sobre.labels.some((l) => l.text === VISTA_CORTE.name && l.underline === true)).toBe(true);
    expect(sobre.labels.some((l) => l.text.startsWith('ESC 1:'))).toBe(true);
    expect(sobre.labels.some((l) => l.text === 'COTAS EM CM')).toBe(true);
    expect(sobre.fills.slice(0, normal.fills.length)).toEqual(normal.fills);
    expect(sobre.strokes.slice(0, normal.strokes.length)).toEqual(normal.strokes);
    expect(sobre.fills.length).toBeGreaterThan(normal.fills.length);
    const dots = sobre.fills.slice(normal.fills.length);
    expect(dots.length).toBeGreaterThan(0);
    for (const dot of dots) {
      expect(dot.alpha).toBe(1);
      expect(dot.color).toBe('#b45309'); // estribo cruza o plano vertical -> dots (paleta Detalhamento)
      expect(dot.polygons).toHaveLength(1);
      expect(dot.polygons[0]![0]!.length).toBe(16);
    }
  });

  it('elevação desenha longitudinais e estribos como strokes e dots nas posições (u,v) da vista', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_ELEVACAO);
    const normal = buildSectionDrawList(base);
    const sobre = buildSectionDrawList({ ...base, armaduras: { modo: 'sobrepor', estiloDetalhamento: { paleta: 'modelo' } } });
    const strokes = sobre.strokes.slice(normal.strokes.length);
    expect(strokes.length).toBeGreaterThan(0);
    const longitudinal = strokes.filter((s) => s.role === 'armadura:longitudinal');
    const estribo = strokes.filter((s) => s.role === 'armadura:estribo');
    expect(longitudinal.length).toBe(4);
    expect(estribo.length).toBeGreaterThan(0);
    for (const s of longitudinal) {
      // Longitudinal do pilar (vertical) é azul, distinta do vermelho das vigas.
      expect(s.color).toBe(COR_LONGITUDINAL_PILAR);
      expect(s.color).toBe('#2563eb');
      expect(s.widthPx).toBeGreaterThanOrEqual(1);
      expect(s.papel?.escala).toBeGreaterThan(0);
      // Longitudinais verticais do pilar: mesmo t (u) e cota de 0,03125 a 2,96875 (cobrimento 0,025 + raio 0,00625).
      expect(s.pts[0]!.x).toBeCloseTo(s.pts[1]!.x, 9);
      expect(Math.abs(s.pts[1]!.y - s.pts[0]!.y)).toBeCloseTo(2.9375, 9);
      expect(Math.min(s.pts[0]!.y, s.pts[1]!.y)).toBeCloseTo(0.03125, 9);
      expect(Math.max(s.pts[0]!.y, s.pts[1]!.y)).toBeCloseTo(2.96875, 9);
    }
    for (const s of estribo) expect(s.color).toBe('#f59e0b');
    const dots = sobre.fills.slice(normal.fills.length);
    expect(dots.length).toBeGreaterThan(0);
    expect(dots.every((d) => d.color === '#f59e0b')).toBe(true);
    // Dots dentro da janela da vista (u = y do pilar ≈ 2, v = cota entre 0 e 3).
    for (const dot of dots) {
      for (const pt of dot.polygons[0]![0]!) {
        expect(pt.x).toBeGreaterThan(1);
        expect(pt.x).toBeLessThan(3);
        expect(pt.y).toBeGreaterThanOrEqual(base.section.zMin - 0.5);
        expect(pt.y).toBeLessThanOrEqual(base.section.zMax + 0.5);
      }
    }
  });

  it('isolar esconde o desenho normal e deixa só armaduras + contorno tênue da silhueta', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_ELEVACAO);
    const isolado = buildSectionDrawList({ ...base, armaduras: { modo: 'isolar', estiloDetalhamento: { paleta: 'modelo' } } });
    expect(isolado.labels).toEqual([]);
    expect(isolado.fills.length).toBeGreaterThan(0);
    expect(isolado.fills.every((f) => corArmadura(f.color))).toBe(true);
    expect(isolado.strokes.some((s) => s.role?.startsWith('armadura:'))).toBe(true);
    expect(isolado.strokes.some((s) => s.color === LIGHT.inkSoft && s.alpha === ALPHA_CONTORNO_ISOLADO)).toBe(true);
    // Nenhum preenchimento/contorno do desenho normal sobra.
    expect(isolado.fills.some((f) => f.hatch !== undefined)).toBe(false);
  });

  it('mostrarOcultas desenha as barras ocultas como tracejadas e mais claras; padrão false não mostra', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const sem = buildSectionDrawList({ ...base, armaduras: { modo: 'sobrepor' } });
    const com = buildSectionDrawList({ ...base, armaduras: { modo: 'sobrepor', mostrarOcultas: true } });
    expect(sem.strokes.some((s) => s.role?.startsWith('armadura:') && s.dash)).toBe(false);
    const tracejadas = com.strokes.filter((s) => s.role?.startsWith('armadura:') && s.dash);
    expect(tracejadas.length).toBeGreaterThan(0);
    for (const s of tracejadas) {
      expect(s.dash).toEqual([5, 3]);
      expect(s.alpha).toBe(ALPHA_ARMADURA_OCULTA);
    }
  });

  it('respeita hidden de elementos/categorias e o recorte da janela', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const normal = buildSectionDrawList(base);
    const normalOculto = buildSectionDrawList({ ...base, hidden: new Set(['c1']) });
    const oculto = buildSectionDrawList({
      ...base,
      hidden: new Set(['c1']),
      armaduras: { modo: 'sobrepor' },
    });
    expect(oculto).toEqual(normalOculto);
    // Categoria oculta na vista (`column`) também não projeta as barras do pilar.
    const normalCat = buildSectionDrawList({ ...base, toneCategories: { column: 'hidden' } });
    const comCat = buildSectionDrawList({
      ...base,
      toneCategories: { column: 'hidden' },
      armaduras: { modo: 'sobrepor' },
    });
    expect(comCat).toEqual(normalCat);
    const recortado = buildSectionDrawList({
      ...base,
      armaduras: { modo: 'sobrepor', janela: { uMin: 100, uMax: 101, vMin: 100, vMax: 101 } },
    });
    expect(recortado).toEqual(normal);
  });

  it('dots respeitam o diâmetro mínimo legível em papel e as linhas o piso de espessura', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const normal = buildSectionDrawList(base);
    const ops = opsDeArmadurasDaSecao({
      project,
      section: base.section,
      view: VISTA_CORTE,
      opts: { modo: 'sobrepor', diametroMinMm: DIAMETRO_MIN_ARMADURA_MM, larguraMinMm: 0.3 },
      scale: 100,
      zoom: 60,
    });
    expect(ops.fills.length).toBeGreaterThan(0);
    for (const f of ops.fills) {
      const xs = f.polygons[0]![0]!.map((q) => q.x);
      const ys = f.polygons[0]![0]!.map((q) => q.y);
      const diametroM = Math.max(...xs) - Math.min(...xs);
      // Na escala 1:100, 1 mm de papel = 0,1 m; a bitola 8 mm real (0,008 m) fica abaixo do mínimo visual.
      expect(diametroM).toBeGreaterThanOrEqual(0.1 - 1e-9);
      expect(diametroM).toBeCloseTo(0.1, 3);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(diametroM, 2);
    }
    const linhaEstribo = ops.strokes.find((s) => s.role === 'armadura:estribo');
    if (linhaEstribo) expect(linhaEstribo.papel?.mm).toBeCloseTo(0.35, 9);
    const linhaPrincipal = ops.strokes.find((s) => s.role === 'armadura:longitudinal');
    if (linhaPrincipal) expect(linhaPrincipal.papel?.mm).toBeCloseTo(0.6, 9);
    expect(ops.strokes.filter((s) => s.role !== 'armaduraHalo').every((s) => (s.papel?.mm ?? 0) >= 0.35)).toBe(true);
    expect(normal.fills.some((f) => f.color === '#f59e0b')).toBe(false);
  });

  it('dots usam o diâmetro real de perto e piso em px só no zoom distante; linhas usam a espessura real', () => {
    const project = projetoPilar();
    const base = entrada(project, VISTA_CORTE);
    const larguraDe = (fills: ReturnType<typeof opsDeArmadurasDaSecao>['fills'], i: number): number => {
      const xs = fills[i]!.polygons[0]![0]!.map((q) => q.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    // Zoom próximo (1200 px/m): 8 mm = 0,008 m = 9,6 px > piso de 2 px -> diâmetro real.
    const perto = opsDeArmadurasDaSecao({
      project,
      section: base.section,
      view: VISTA_CORTE,
      opts: { modo: 'sobrepor' },
      scale: 50,
      zoom: 1200,
    });
    expect(perto.fills.length).toBeGreaterThan(0);
    for (let i = 0; i < perto.fills.length; i++) expect(larguraDe(perto.fills, i)).toBeCloseTo(0.008, 5);
    // Zoom distante (40 px/m): 8 mm teria 0,32 px; entra o piso de 2 px = 0,05 m.
    const longe = opsDeArmadurasDaSecao({
      project,
      section: base.section,
      view: VISTA_CORTE,
      opts: { modo: 'sobrepor' },
      scale: 50,
      zoom: 40,
    });
    for (let i = 0; i < longe.fills.length; i++) expect(larguraDe(longe.fills, i)).toBeCloseTo(2 / 40, 6);

    // Elevação: linhas na espessura por papel do detalhamento (barra principal 0,6 / estribo 0,35 mm).
    const elev = entrada(project, VISTA_ELEVACAO);
    const ops = opsDeArmadurasDaSecao({
      project,
      section: elev.section,
      view: VISTA_ELEVACAO,
      opts: { modo: 'sobrepor' },
      scale: 50,
      zoom: 100,
    });
    const long = ops.strokes.find((s) => s.role === 'armadura:longitudinal');
    const est = ops.strokes.find((s) => s.role === 'armadura:estribo');
    expect(long?.papel?.mm).toBeCloseTo(0.6, 9);
    expect(est?.papel?.mm).toBeCloseTo(0.35, 9);
    expect(long?.papel?.escala).toBe(50);
  });

  it('projeta pilar, viga, parede, laje/piso e sapata no mesmo pipeline', () => {
    const p = createEmptyProject('Todos os estruturais');
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: ARMADURA_PILAR };
    p.beamTypes!['bt_conc_15x40'] = {
      ...p.beamTypes!['bt_conc_15x40']!,
      armadura: [
        { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ],
    };
    p.footingTypes!['ft_iso_100x100'] = {
      ...p.footingTypes!['ft_iso_100x100']!,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 25 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 25 },
        { papel: 'arranque', bitolaMm: 10, quantidade: 4 },
      ],
    };
    p.wallTypes['wt_conc15'] = {
      ...p.wallTypes['wt_conc15']!,
      estrutural: true,
      armadura: [
        { papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 30 },
        { papel: 'borda', bitolaMm: 10 },
      ],
    };
    p.slabTypes['ls_mac12'] = {
      ...p.slabTypes['ls_mac12']!,
      estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 25 }],
    };
    const floorTypeId = Object.keys(p.floorTypes)[0]!;
    p.floorTypes[floorTypeId] = {
      ...p.floorTypes[floorTypeId]!,
      estrutural: true,
      armadura: [{ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 25 }],
    };
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
    p.elements.b1 = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3 }), order: 2 };
    p.elements.f1 = { ...makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 1, y: 2 }, columnId: 'c1' }), order: 3 };
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_conc15', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }), order: 4 };
    p.elements.s1 = {
      ...makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', heightOffset: 3.3, boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
      order: 5,
    };
    p.elements.fl1 = {
      ...makeFloor({ id: 'fl1', typeId: floorTypeId, levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }),
      order: 6,
      heightOffset: 3.5,
    };
    const view: SectionView = {
      id: 'sv_todos',
      name: 'Elevação geral',
      kind: 'elevation',
      a: { x: -5, y: -5 },
      b: { x: 15, y: -5 },
      depth: 30,
    };
    const section = computeSection(p, sectionLineOf(p, view));
    const proj = projetarArmadurasDaSecao(p, section, view, {
      modo: 'sobrepor',
      janela: { uMin: -20, uMax: 20, vMin: -5, vMax: 10 },
      mostrarOcultas: true,
    });
    const kinds = new Set(proj.primitivas.map((x) => x.elementoKind));
    for (const kind of ['column', 'beam', 'footing', 'wall', 'slab', 'floor']) {
      expect(kinds.has(kind as never), kind).toBe(true);
    }
    const papeis = new Set(proj.primitivas.map((x) => x.papel));
    expect(papeis.has('longitudinal')).toBe(true);
    expect(papeis.has('estribo')).toBe(true);
    expect(papeis.has('malha')).toBe(true);
    expect(papeis.has('arranque')).toBe(true);
    expect(papeis.has('borda')).toBe(true);
  });

  it('DrawList de elevação usa azul no longitudinal do pilar e vermelho no da viga', () => {
    const p = createEmptyProject('Pilar e viga armados');
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: ARMADURA_PILAR };
    p.beamTypes!['bt_conc_15x40'] = {
      ...p.beamTypes!['bt_conc_15x40']!,
      armadura: [
        { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
        { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
        { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
      ],
    };
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }), order: 1 };
    p.elements.b1 = {
      ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, zOffset: 3 }),
      order: 2,
    };
    const view: SectionView = {
      id: 'sv_pv',
      name: 'Elevação pilar e viga',
      kind: 'elevation',
      a: { x: -5, y: -5 },
      b: { x: 15, y: -5 },
      depth: 30,
    };
    const section = computeSection(p, sectionLineOf(p, view));
    const draw = buildSectionDrawList({
      project: p,
      view,
      section,
      viewport: { cx: 5, cy: 2, zoom: 60, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      armaduras: { modo: 'sobrepor', estiloDetalhamento: { paleta: 'modelo' }, janela: { uMin: -20, uMax: 20, vMin: -5, vMax: 10 } },
    });
    const longs = draw.strokes.filter((s) => s.role === 'armadura:longitudinal');
    expect(longs.some((s) => s.color === COR_LONGITUDINAL_PILAR)).toBe(true);
    expect(longs.some((s) => s.color === '#e11d48')).toBe(true);
    expect(longs.some((s) => s.color === '#2563eb')).toBe(true);
    // O contorno/desenho normal não usa essas cores de armadura; elas vêm das barras projetadas.
    const dotsArmadura = draw.fills.filter((f) => f.color === COR_LONGITUDINAL_PILAR || f.color === '#e11d48');
    for (const f of dotsArmadura) expect(corArmadura(f.color)).toBe(true);
  });

  it('vista segmentada: projeta por `planosDaSecaoView` juntando os trechos com u global', () => {
    const project = projetoPilar();
    const view: SectionView = {
      id: 'sv_seg',
      name: 'Corte segmentado',
      kind: 'section',
      a: { x: 0, y: 2 },
      b: { x: 1, y: 5 },
      vertices: [{ x: 1, y: 2 }],
      depth: 4,
    };
    const section = computeSection(project, sectionLineOf(project, view));
    const proj = projetarArmadurasDaSecao(project, section, view, { modo: 'sobrepor' });
    expect(proj.avisos).toEqual([]);
    expect(proj.primitivas.length).toBeGreaterThan(0);
    const draw = buildSectionDrawList({ ...entrada(project, view), armaduras: { modo: 'sobrepor', estiloDetalhamento: { paleta: 'modelo' } } });
    expect(draw.fills.some((f) => corArmadura(f.color))).toBe(true);
  });

  it('pré-requisito de prancha: sectionPartsOf aceita armaduras opcionais sem alterar o padrão', () => {
    const project = projetoPilar();
    const vp = {
      id: 'vp1',
      view: { kind: 'section' as const, sectionId: VISTA_CORTE.id },
      at: { x: 0, y: 0 },
      size: { w: 200, h: 150 },
      scale: 50,
    };
    const normal = sectionPartsOf(project, VISTA_CORTE.id, vp);
    const com = sectionPartsOf(project, VISTA_CORTE.id, vp, 'pt', { modo: 'sobrepor' });
    expect(com.fills.length).toBeGreaterThan(normal.fills.length);
    expect(com.fills.some((f) => f.color === '#b45309')).toBe(true);
    expect(sectionPartsOf(project, VISTA_CORTE.id, vp, 'pt', { modo: 'off' })).toEqual(normal);
  });
});
