import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  createEmptyProject,
  makeBeam,
  makeColumn,
  sectionLineOf,
  type ArmaduraDef,
  type Project,
  type SectionView,
} from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { LARGURA_CONTORNO_ARMADURA } from '../section/armadurasAplicar.ts';
import { projetarArmaduras, type PlanoDeVista } from './index.ts';

function projetoViga(armadura: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
  { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 2 },
  { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
]): Project {
  const p = createEmptyProject('Corte detalhado');
  p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura };
  p.elements.b1 = {
    ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }),
    order: 1,
  };
  return p;
}

function projetoPilar(): Project {
  const p = createEmptyProject('Pilar detalhado');
  p.columnTypes!['ct_conc_20x40'] = {
    ...p.columnTypes!['ct_conc_20x40']!,
    armadura: [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 },
      { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
    ],
  };
  p.elements.c1 = {
    ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 2 }, height: 3 }),
    order: 1,
  };
  return p;
}

describe('corte transversal: estribo mais próximo dentro de meio espaçamento', () => {
  it('viga cortada em x=2,50 (fora de qualquer estribo) mostra o estribo mais próximo como retângulo fechado + gancho', () => {
    const p = projetoViga();
    const plano: PlanoDeVista = {
      origem: [2.5, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(4);
    expect(r.linhas).toHaveLength(30);
    expect(r.linhas.every((l) => l.papel === 'estribo' && l.estado === 'visivel' && l.motivo === 'corte')).toBe(true);
    expect(r.linhas.every((l) => Math.abs(l.profundidadeM) < 1e-12)).toBe(true);
    // Retângulo do estribo 15×40 com cobrimento 25 mm e Ø8: meias dimensões 0,046 × 0,171 em torno de v = −0,2.
    const us = r.linhas.flatMap((l) => [l.a.u, l.b.u]);
    const vs = r.linhas.flatMap((l) => [l.a.v, l.b.v]);
    expect(Math.max(...us)).toBeCloseTo(0.046, 9);
    expect(Math.min(...us)).toBeCloseTo(-0.046, 9);
    expect(Math.max(...vs)).toBeCloseTo(-0.029, 9);
    expect(Math.min(...vs)).toBeCloseTo(-0.371, 9);
    // Há trechos diagonais/arcos de canto (gancho) além dos lados retos.
    expect(r.linhas.some((l) => Math.abs(l.a.u - l.b.u) > 1e-9 && Math.abs(l.a.v - l.b.v) > 1e-9)).toBe(true);
  });

  it('pilar cortado fora dos estribos (z=1,45) mostra 4 barras e o estribo mais próximo', () => {
    const p = projetoPilar();
    const plano: PlanoDeVista = {
      origem: [1, 2, 1.45],
      direcao: [1, 0, 0],
      normal: [0, 0, 1],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.5 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(4);
    expect(r.dots.every((d) => d.papel === 'longitudinal' && d.estado === 'visivel')).toBe(true);
    expect(r.linhas).toHaveLength(30);
    expect(r.linhas.every((l) => l.papel === 'estribo' && l.estado === 'visivel' && l.motivo === 'corte')).toBe(true);
  });

  it('plano fora do vão não força estribo nenhum', () => {
    const p = projetoViga();
    const plano: PlanoDeVista = {
      origem: [10, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    expect(r.dots).toHaveLength(0);
    expect(r.linhas).toHaveLength(0);
  });
});

describe('corte longitudinal pelo eixo da viga/pilar', () => {
  it('viga: longitudinais viram linhas ao longo do vão e estribos viram traços verticais no espaçamento real', () => {
    const p = projetoViga();
    const plano: PlanoDeVista = {
      origem: [0, 0, 0],
      direcao: [1, 0, 0],
      normal: [0, 1, 0],
      janela: { uMin: -0.1, uMax: 4.1, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    const longs = r.linhas.filter((l) => l.papel === 'longitudinal' && l.estado === 'visivel');
    expect(longs).toHaveLength(2);
    const superiores = longs.filter((l) => l.face === 'superior');
    const inferiores = longs.filter((l) => l.face === 'inferior');
    expect(superiores).toHaveLength(1);
    expect(inferiores).toHaveLength(1);
    expect(Math.min(superiores[0]!.a.u, superiores[0]!.b.u)).toBeCloseTo(0.03125, 9);
    expect(Math.max(superiores[0]!.a.u, superiores[0]!.b.u)).toBeCloseTo(3.96875, 9);
    expect(superiores[0]!.a.v).toBeCloseTo(-0.03925, 9);
    expect(Math.min(inferiores[0]!.a.u, inferiores[0]!.b.u)).toBeCloseTo(0.033, 9);
    expect(Math.max(inferiores[0]!.a.u, inferiores[0]!.b.u)).toBeCloseTo(3.967, 9);
    expect(inferiores[0]!.a.v).toBeCloseTo(-0.359, 9);

    const est = r.linhas.filter((l) => l.papel === 'estribo' && l.estado === 'visivel');
    expect(est.length).toBeGreaterThan(0);
    expect(est.every((l) => Math.abs(l.a.u - l.b.u) < 1e-9)).toBe(true);
    const xs = [...new Set(est.map((l) => Number(l.a.u.toFixed(6))))].sort((a, b) => a - b);
    expect(xs).toHaveLength(21);
    expect(xs[0]).toBeCloseTo(0.029, 6);
    expect(xs[20]).toBeCloseTo(3.971, 6);
    // Espaçamento real: 20 estribos uniformes entre 0,029 e 3,971 → passo 0,1971 m.
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(0.1971, 4);
  });

  it('pilar: longitudinais viram linhas verticais e estribos viram traços horizontais nos níveis reais', () => {
    const p = projetoPilar();
    const plano: PlanoDeVista = {
      origem: [1, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: 0.5, uMax: 3.5, vMin: -0.5, vMax: 3.5 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, plano);
    const longs = r.linhas.filter((l) => l.papel === 'longitudinal' && l.estado === 'visivel');
    expect(longs).toHaveLength(2);
    for (const l of longs) {
      expect(Math.abs(l.a.u - l.b.u)).toBeLessThan(1e-9);
      expect(Math.abs(Math.abs(l.a.u - 2) - 0.157894291)).toBeLessThan(1e-6);
      expect(Math.min(l.a.v, l.b.v)).toBeCloseTo(0.03125, 9);
      expect(Math.max(l.a.v, l.b.v)).toBeCloseTo(2.96875, 9);
    }
    const est = r.linhas.filter((l) => l.papel === 'estribo' && l.estado === 'visivel');
    expect(est.length).toBeGreaterThan(0);
    expect(est.every((l) => Math.abs(l.a.v - l.b.v) < 1e-9)).toBe(true);
    const zs = [...new Set(est.map((l) => Number(l.a.v.toFixed(6))))].sort((a, b) => a - b);
    expect(zs).toHaveLength(16);
    expect(zs[0]).toBeCloseTo(0.029, 6);
    expect(zs[15]).toBeCloseTo(2.971, 6);
  });
});

describe('barra longitudinal parcial no corte', () => {
  const armaduraParcial: ArmaduraDef[] = [
    { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 2 },
    { papel: 'longitudinal', face: 'superior', bitolaMm: 12.5, quantidade: 1, inicioParcial: 0, fimParcial: 0.25, unidadeParcial: 'fracao' },
    { papel: 'estribo', bitolaMm: 8, espacamentoCm: 20 },
  ];

  it('corte transversal mostra a barra parcial só onde ela existe e o corte longitudinal mostra o trecho', () => {
    const p = projetoViga(armaduraParcial);
    const dentro: PlanoDeVista = {
      origem: [0.5, 0, 0],
      direcao: [0, 1, 0],
      normal: [-1, 0, 0],
      janela: { uMin: -0.5, uMax: 0.5, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const fora: PlanoDeVista = { ...dentro, origem: [2.5, 0, 0] };
    expect(projetarArmaduras(p, dentro).dots.filter((d) => d.papel === 'longitudinal')).toHaveLength(3);
    expect(projetarArmaduras(p, fora).dots.filter((d) => d.papel === 'longitudinal')).toHaveLength(2);

    const longitudinal: PlanoDeVista = {
      origem: [0, 0, 0],
      direcao: [1, 0, 0],
      normal: [0, 1, 0],
      janela: { uMin: -0.1, uMax: 4.1, vMin: -0.5, vMax: 0.1 },
      modo: 'corte',
    };
    const r = projetarArmaduras(p, longitudinal);
    const parciais = r.linhas.filter((l) => l.papel === 'longitudinal' && l.face === 'superior' && l.estado === 'visivel');
    expect(parciais).toHaveLength(1);
    expect(Math.min(parciais[0]!.a.u, parciais[0]!.b.u)).toBeCloseTo(0.03125, 9);
    expect(Math.max(parciais[0]!.a.u, parciais[0]!.b.u)).toBeCloseTo(1, 9);
  });
});

describe('contorno do concreto mais grosso no corte e barras em círculo cheio', () => {
  it('corte com armaduras acrescenta contorno grosso e dots preenchidos na cor do papel', () => {
    const p = projetoViga();
    const view: SectionView = {
      id: 'sv',
      name: 'Corte transversal da viga',
      kind: 'section',
      a: { x: 2, y: -2 },
      b: { x: 2, y: 2 },
      depth: 4,
    };
    const section = computeSection(p, sectionLineOf(p, view));
    const normal = buildSectionDrawList({
      project: p,
      view,
      section,
      viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
    });
    const com = buildSectionDrawList({
      project: p,
      view,
      section,
      viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      armaduras: { modo: 'sobrepor' },
    });
    const contornos = com.strokes.filter((s) => s.role === 'armadura:contorno');
    expect(contornos.length).toBeGreaterThan(0);
    for (const c of contornos) {
      expect(c.closed).toBe(true);
      expect(c.papel?.mm).toBe(0.25);
      expect(c.papel?.mm).toBe(LARGURA_CONTORNO_ARMADURA);
      expect(LARGURA_CONTORNO_ARMADURA).toBeLessThan(0.35);
    }
    const dots = com.fills.slice(normal.fills.length);
    expect(dots.length).toBeGreaterThan(0);
    for (const d of dots) {
      expect(d.alpha).toBe(1);
      expect(d.polygons[0]![0]!.length).toBe(16);
      expect(d.color).toBe('#111827');
    }
  });
});
