import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  legendaDaVista,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  estatisticasSimbolosConjunto,
  resolverComponente,
  simbolosDoComponenteNoConjunto,
  zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { LIGHT } from './types.ts';

/*
 * Placas e módulos elétricos novos (ficha elet-placas-modulos): símbolos 2D de tamanho de PAPEL com o mesmo tamanho em
 * 1:50 e 1:100 e cenário de 300 peças em planta com cache por desenho; mover um não recalcula os outros.
 */

const NOVAS = [
  'fam_tomada_tv',
  'fam_tomada_dados',
  'fam_tomada_telefone',
  'fam_tomada_cabo',
  'fam_tomada_cego',
  'fam_tomada_campainha',
  'fam_interruptor_dimmer',
  'fam_interruptor_bipolar',
  'fam_interruptor_pulsador',
  'fam_sensor_presenca_placa',
  'fam_placa_modular',
] as const;

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

function projetoCom(f: Familia): { p: Project; c: Component } {
  const p = createEmptyProject('placas-papel');
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? null,
    levelId: p.levels[0]!.id, order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
  p.elements[c.id] = c;
  return { p, c };
}

function caixaEmPapel(simb: ReturnType<typeof simbolosDePlanta>, escala: number): { largura: number; altura: number } {
  const pts = simb.strokes.flatMap((s) => s.pts);
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { largura: ((Math.max(...xs) - Math.min(...xs)) * 1000) / escala, altura: ((Math.max(...ys) - Math.min(...ys)) * 1000) / escala };
}

const LITERAIS: ReadonlyArray<readonly [string, number, number]> = [
  ['fam_tomada_tv', 2.4, 3.2],
  ['fam_tomada_dados', 2.4, 3.2],
  ['fam_tomada_telefone', 2.4, 3.2],
  ['fam_tomada_cabo', 1.8, 2.6],
  ['fam_tomada_cego', 1.8, 2.6],
  ['fam_tomada_campainha', 2.25, 2.6],
  ['fam_interruptor_dimmer', 1.8, 2.6],
  ['fam_interruptor_bipolar', 1.8, 2.6],
  ['fam_interruptor_pulsador', 1.9, 2.65],
  ['fam_sensor_presenca_placa', 1.9, 3.0],
  ['fam_placa_modular', 2.4, 3.6],
];

describe('símbolos 2D de papel das placas e módulos novos: mesmo tamanho em 1:50 e 1:100', () => {
  for (const [id, larguraMm, alturaMm] of LITERAIS) {
    it(`${id}: ${larguraMm} × ${alturaMm} mm de papel nas duas escalas`, () => {
      const { p, c } = projetoCom(familia(id));
      const conjunto = conjuntoPadraoDoPrograma();
      const s50 = simbolosDePlanta(p, c, '#111', 'medium', '#fff', 50, conjunto);
      const s100 = simbolosDePlanta(p, c, '#111', 'medium', '#fff', 100, conjunto);
      const em50 = caixaEmPapel(s50, 50);
      const em100 = caixaEmPapel(s100, 100);
      expect(em50.largura).toBeCloseTo(larguraMm, 3);
      expect(em50.altura).toBeCloseTo(alturaMm, 3);
      expect(em100.largura).toBeCloseTo(larguraMm, 3);
      expect(em100.altura).toBeCloseTo(alturaMm, 3);
      expect(em50.largura).toBeCloseTo(em100.largura, 6);
      expect(em50.altura).toBeCloseTo(em100.altura, 6);
      const simbolo = simbolosDoComponenteNoConjunto(p, c, conjunto, 100)!;
      expect(simbolo).toHaveLength(1);
      expect(simbolo[0]!.substituiGeometria).toBe(true);
    });
  }
});

function projetoGrande(): Project {
  const p = createEmptyProject('placas-fluidez-300');
  p.componentFamilies = {};
  for (const id of NOVAS) p.componentFamilies[id] = familia(id);
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const id = NOVAS[i % NOVAS.length]!;
    const f = p.componentFamilies[id]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: id, typeId: f.tipoPadrao ?? null, levelId: 'lv_0', order: order++,
      x: 1 + (i % 25) * 0.2, y: 1 + Math.floor(i / 25) * 0.2, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez das placas e módulos novos: 300 peças na planta e legenda', () => {
  it('desenha cada símbolo uma vez, vem do cache por quadro e mover um não recalcula os outros', () => {
    const s = new ProjectStore(projetoGrande());
    const conjunto = conjuntoPadraoDoPrograma();
    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    const inicial = ops(s.project, conjunto);
    const frio = performance.now() - t0;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(300);
    const primeira = estatisticasSimbolosConjunto();
    expect(primeira.calculos + primeira.acertos).toBe(300);
    expect(primeira.calculos).toBeLessThanOrEqual(NOVAS.length);
    expect(primeira.acertos).toBeGreaterThanOrEqual(300 - NOVAS.length);

    zerarEstatisticasSimbolosConjunto();
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const quente = performance.now() - t1;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    const antes = s.project.elements.c0 as Component;
    const refs = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, resolverComponente(s.project, s.project.elements[`c${i}`] as Component)]));
    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, conjunto);
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    expect(s.project.elements.c0).not.toBe(antes);
    for (let i = 1; i < 300; i++) expect(resolverComponente(s.project, s.project.elements[`c${i}`] as Component)).toBe(refs.get(`c${i}`));

    const itens = legendaDaVista(s.project, 'lv_0');
    for (const id of NOVAS) expect(itens.some((i) => i.familiaId === id), id).toBe(true);

    // units-ok: tetos de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 300 placas/módulos: planta frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(frio).toBeLessThan(5000);
    expect(quente).toBeLessThan(800);
    expect(msMove).toBeLessThan(2000);
  }, 60_000);
});
