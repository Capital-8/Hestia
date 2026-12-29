import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  type ArmaduraDef,
  type FootingType,
  type Project,
} from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { projetarArmadurasPlanta } from './planta.ts';
import { opsDeArmadurasDaPlanta, DIAMETRO_MIN_PLANTA_MM } from '../plan/armadurasPlanta.ts';
import { buildPlanGeometry, type PlanInput } from '../plan/build.ts';
import { LIGHT } from '../plan/types.ts';

const COL_ARM: ArmaduraDef[] = [
  { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15, recobrimentoMm: 25 },
];

const BEAM_ARM: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25 },
];

function projetoComPilar(): Project {
  const p = createEmptyProject('Planta armaduras');
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: COL_ARM, recobrimentoMm: 25 };
  p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 3 }, height: 3 }), order: 1 };
  return p;
}

function planInput(p: Project, extra: Partial<PlanInput> = {}): PlanInput {
  return {
    project: p,
    levelId: 'lv_0',
    resolved: resolveLevel(p, 'lv_0', new Map()),
    below: null,
    viewport: { cx: 2, cy: 3, zoom: 50, width: 800, height: 600 },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
    ...extra,
  };
}

describe('armaduras na planta — pilar', () => {
  it('desenha 4 longitudinais como círculos cheios nos cantos e o estribo em retângulo com gancho', () => {
    const p = projetoComPilar();
    const r = projetarArmadurasPlanta(p, { levelId: 'lv_0' });
    const dots = r.dots.filter((d) => d.papel === 'longitudinal');
    expect(dots).toHaveLength(4);
    expect(dots.every((d) => d.elementoKind === 'column')).toBe(true);
    expect(dots.every((d) => d.diametroM === 0.0125)).toBe(true);
    const xs = dots.map((d) => d.x).sort((a, b) => a - b);
    const ys = dots.map((d) => d.y).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(1.937348, 4);
    expect(xs[3]).toBeCloseTo(2.062652, 4);
    expect(ys[0]).toBeCloseTo(2.837348, 4);
    expect(ys[3]).toBeCloseTo(3.162652, 4);
    const est = r.linhas.filter((l) => l.papel === 'estribo');
    expect(est).toHaveLength(1);
    expect(est[0]!.pontos.length).toBeGreaterThan(4);
    const ex = est[0]!.pontos.map((q) => q.x);
    const ey = est[0]!.pontos.map((q) => q.y);
    expect(Math.min(...ex)).toBeCloseTo(1.9275, 3);
    expect(Math.max(...ex)).toBeCloseTo(2.0725, 3);
    expect(Math.min(...ey)).toBeCloseTo(2.8275, 3);
    expect(Math.max(...ey)).toBeCloseTo(3.1725, 3);
  });

  it('respeita o plano de corte escolhendo o estribo mais próximo e o modo global da planta', () => {
    const p = projetoComPilar();
    const perto = projetarArmadurasPlanta(p, { levelId: 'lv_0', planoZ: 0.5 });
    const longe = projetarArmadurasPlanta(p, { levelId: 'lv_0', planoZ: 2.5 });
    const z = (r: ReturnType<typeof projetarArmadurasPlanta>) => r.linhas.find((l) => l.papel === 'estribo')?.barraId ?? null;
    expect(z(perto)).not.toBeNull();
    expect(z(longe)).not.toBeNull();
    expect(z(perto)).not.toEqual(z(longe));
    const normal = buildPlanGeometry(planInput(p));
    const off = buildPlanGeometry(planInput(p, { armaduras: { modo: 'off' } }));
    expect(off).toEqual(normal);
    const sobre = buildPlanGeometry(planInput(p, { armaduras: { modo: 'sobrepor' } }));
    expect(sobre.strokes.length).toBe(normal.strokes.length + 1);
    expect(sobre.fills.length).toBe(normal.fills.length + 4);
    expect(sobre.fills.slice(normal.fills.length).every((f) => f.color === '#111827')).toBe(true);
    const isolado = buildPlanGeometry(planInput(p, { armaduras: { modo: 'isolar' } }));
    expect(isolado.fills).toHaveLength(4);
    expect(isolado.strokes).toHaveLength(1);
    expect(isolado.strokes[0]!.role).toBe('armadura:estribo');
  });
});

describe('armaduras na planta — viga', () => {
  it('mostra superior e inferior em linhas e estribos como traços transversais', () => {
    const p = createEmptyProject('Planta viga');
    p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura: BEAM_ARM, recobrimentoMm: 25 };
    p.elements.b1 = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 } }), order: 1 };
    const r = projetarArmadurasPlanta(p, { levelId: 'lv_0' });
    const long = r.linhas.filter((l) => l.papel === 'longitudinal');
    expect(long).toHaveLength(4);
    expect(long.filter((l) => l.face === 'superior')).toHaveLength(2);
    expect(long.filter((l) => l.face === 'inferior')).toHaveLength(2);
    for (const l of long) {
      const xs = l.pontos.map((q) => q.x);
      const ys = l.pontos.map((q) => q.y);
      expect(Math.min(...xs)).toBeCloseTo(0.03, 4);
      expect(Math.max(...xs)).toBeCloseTo(4.97, 4);
      expect(Math.abs(ys[0]!)).toBeCloseTo(0.035, 4);
    }
    const est = r.linhas.filter((l) => l.papel === 'estribo');
    expect(est.length).toBeGreaterThan(10);
    const larg = est.map((l) => Math.abs(l.pontos[1]!.y - l.pontos[0]!.y));
    expect(Math.max(...larg)).toBeGreaterThan(0.08);
    expect(Math.max(...larg)).toBeLessThan(0.15);
    for (const l of est) expect(Math.abs(l.pontos[1]!.x - l.pontos[0]!.x)).toBeLessThan(1e-3);
  });
});

describe('armaduras na planta — sapata e bloco', () => {
  it('sapata: malha inferior e superior com ganchos, arranque e chamadas de espaçamento', () => {
    const p = createEmptyProject('Planta sapata');
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: COL_ARM, recobrimentoMm: 25 };
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 3 }, height: 3 }), order: 1 };
    const tipo: FootingType = {
      id: 'ft_teste',
      name: 'Sapata teste',
      code: 'ST-01',
      description: '',
      width: 1.5,
      length: 1.5,
      thickness: 0.5,
      materialId: 'mat_concreto',
      cost: 0,
      shape: 'retangular',
      recobrimentoMm: 25,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'arranque', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, gancho: 90 },
      ],
    };
    p.footingTypes!['ft_teste'] = tipo;
    p.elements.f1 = { ...makeFooting({ id: 'f1', typeId: 'ft_teste', levelId: 'lv_0', at: { x: 2, y: 3 }, columnId: 'c1' }), order: 2 };
    const r = projetarArmadurasPlanta(p, { levelId: 'lv_0' });
    const malha = r.linhas.filter((l) => l.papel === 'malha');
    expect(malha.filter((l) => l.face === 'inferior').length).toBeGreaterThan(0);
    expect(malha.filter((l) => l.face === 'superior').length).toBeGreaterThan(0);
    expect(malha.every((l) => l.pontos.length >= 4)).toBe(true);
    const arranque = r.linhas.filter((l) => l.papel === 'arranque');
    expect(arranque.length).toBe(4);
    expect(r.dots.filter((d) => d.papel === 'arranque')).toHaveLength(4);
    expect(r.chamadas.length).toBeGreaterThanOrEqual(4);
    expect(r.chamadas.some((c) => c.texto.includes('N1') && c.texto.includes('Ø10') && c.texto.includes('c/15'))).toBe(true);
    expect(r.chamadas.some((c) => c.texto.includes('Ø8') && c.texto.includes('N3'))).toBe(true);
    expect(r.chamadas.some((c) => c.texto.includes('Ø12,5') && c.texto.includes('N5'))).toBe(true);
  });

  it('bloco: mostra estacas com gaiola em seção, malha e arranque', () => {
    const p = createEmptyProject('Planta bloco');
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: COL_ARM, recobrimentoMm: 25 };
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }), order: 1 };
    p.footingTypes!['ft_bloco_teste'] = {
      id: 'ft_bloco_teste',
      name: 'Bloco teste',
      code: 'BT-01',
      description: '',
      width: 1.0,
      length: 0.8,
      thickness: 0.6,
      materialId: 'mat_concreto',
      cost: 0,
      shape: 'blocoEstaca',
      recobrimentoMm: 25,
      piles: [
        { pileTypeId: 'pt_conc_30', x: -0.25, y: 0, penetracaoM: 0.1, trechoAbaixoM: 4 },
        { pileTypeId: 'pt_conc_30', x: 0.25, y: 0, penetracaoM: 0.1, trechoAbaixoM: 4 },
      ],
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25 },
        { papel: 'arranque', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, gancho: 90 },
      ],
    };
    p.elements.fb1 = { ...makeFooting({ id: 'fb1', typeId: 'ft_bloco_teste', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'c1' }), order: 2 };
    const r = projetarArmadurasPlanta(p, { levelId: 'lv_0' });
    const contornos = r.linhas.filter((l) => l.contorno === true);
    expect(contornos).toHaveLength(2);
    for (const c of contornos) {
      expect(c.fechada).toBe(true);
      expect(c.pontos).toHaveLength(24);
    }
    expect(r.dots.filter((d) => d.elementoId === 'fb1' && d.papel === 'longitudinal')).toHaveLength(8);
    expect(r.dots.filter((d) => d.elementoId === 'c1' && d.papel === 'longitudinal')).toHaveLength(4);
    expect(r.linhas.filter((l) => l.elementoId === 'fb1' && l.papel === 'estribo').length).toBeGreaterThanOrEqual(2);
    expect(r.linhas.filter((l) => l.elementoId === 'fb1' && l.papel === 'malha').length).toBeGreaterThan(0);
    expect(r.dots.filter((d) => d.papel === 'arranque')).toHaveLength(4);
  });
});

describe('armaduras na planta — camadas, cores, escala e visibilidade', () => {
  it('scale da vista muda o peso de papel e o mínimo do círculo; cores seguem a paleta', () => {
    const p = projetoComPilar();
    const ops50 = opsDeArmadurasDaPlanta({ project: p, levelId: 'lv_0', escala: 50, zoom: 50, theme: LIGHT });
    const ops100 = opsDeArmadurasDaPlanta({ project: p, levelId: 'lv_0', escala: 100, zoom: 50, theme: LIGHT });
    expect(ops50.strokes).toHaveLength(1);
    expect(ops50.strokes[0]!.papel?.escala).toBe(50);
    expect(ops50.strokes[0]!.papel?.mm).toBeCloseTo(0.35, 6);
    expect(ops100.strokes[0]!.papel?.escala).toBe(100);
    expect(ops100.strokes[0]!.papel?.mm).toBeCloseTo(0.35, 6);
    expect(ops50.fills).toHaveLength(4);
    expect(ops50.fills.every((f) => f.color === '#111827')).toBe(true);
    expect(ops50.strokes[0]!.color).toBe('#b45309');
    const largura50 = Math.max(...ops50.fills[0]!.polygons[0]![0]!.map((q) => q.x)) - Math.min(...ops50.fills[0]!.polygons[0]![0]!.map((q) => q.x));
    const largura100 = Math.max(...ops100.fills[0]!.polygons[0]![0]!.map((q) => q.x)) - Math.min(...ops100.fills[0]!.polygons[0]![0]!.map((q) => q.x));
    expect(largura50).toBeCloseTo((DIAMETRO_MIN_PLANTA_MM * 50) / 1000, 6);
    expect(largura100).toBeCloseTo((DIAMETRO_MIN_PLANTA_MM * 100) / 1000, 6);
    const coords = ops50.strokes[0]!.pts;
    expect(coords.length).toBeGreaterThan(4);
  });

  it('respeita hidden, categorias ocultas e o par sobrepor/isolar', () => {
    const p = projetoComPilar();
    const normal = buildPlanGeometry(planInput(p));
    const oculto = buildPlanGeometry(planInput(p, { hidden: new Set(['c1']) }));
    const ocultoArm = buildPlanGeometry(planInput(p, { hidden: new Set(['c1']), armaduras: { modo: 'sobrepor' } }));
    expect(ocultoArm).toEqual(oculto);
    const opsCat = opsDeArmadurasDaPlanta({ project: p, levelId: 'lv_0', escala: 50, zoom: 50, theme: LIGHT, categoriasOcultas: new Set(['column']) });
    expect(opsCat.fills).toHaveLength(0);
    expect(opsCat.strokes).toHaveLength(0);
    const sobre = buildPlanGeometry(planInput(p, { armaduras: { modo: 'sobrepor' } }));
    expect(sobre.fills.length).toBeGreaterThan(normal.fills.length);
    expect(sobre.strokes.length).toBeGreaterThan(normal.strokes.length);
  });
});
