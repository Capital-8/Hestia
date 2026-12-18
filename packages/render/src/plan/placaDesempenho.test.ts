import { performance } from 'node:perf_hooks';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CONTEUDOS_PLACA,
  ProjectStore,
  createEmptyProject,
  facePlacaCacheStats,
  familiaDaBiblioteca,
  limparCacheFacePlaca,
  makeWall,
  type Component,
  type Familia,
  type Opening,
  type Project,
} from '@hestia/model';
import { computeSection, resolveLevel } from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { buildPlanDrawList, buildPlanDrawListPapel } from './build.ts';
import { planViewOf } from './view.ts';
import { LIGHT } from './types.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { buildComponentSolids } from '../model3d/componentSolids.ts';
import { ModelScene } from '../model3d/scene3d.ts';

const FAMILIAS = ['fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_placa_hidrante', 'fam_inc_placa_alarme', 'fam_inc_placa_seta'];
const MODOS = ['figura', 'texto', 'figura_texto'] as const;
const TECS = ['fotoluminescente', 'iluminada'] as const;
const FACES = ['simples', 'dupla'] as const;
const MONTS = ['parede', 'sobre_porta', 'bandeira', 'suspensa'] as const;

function familias(): Project['componentFamilies'] {
  const out: Record<string, Familia> = {};
  for (const id of FAMILIAS) out[id] = structuredClone(familiaDaBiblioteca(id) as Familia);
  return out;
}

function comp(id: string, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: null, levelId: 'lv_0',
    order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('placas');
  p.componentFamilies = familias();
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

function cenarioGrande(): Project {
  const p = createEmptyProject('placas');
  p.componentFamilies = familias();
  let order = 0;
  const paredes: Array<[string, number, number, number, number]> = [
    ['w0', 0, 0, 20, 0], ['w1', 20, 0, 40, 0], ['w2', 40, 0, 40, 15],
    ['w3', 40, 15, 20, 15], ['w4', 20, 15, 0, 15], ['w5', 0, 15, 0, 0],
    ['w6', 10, 0, 10, 15], ['w7', 30, 0, 30, 15],
  ];
  for (const [id, ax, ay, bx, by] of paredes) {
    p.elements[id] = { ...makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } }), order: order++ };
  }
  const base = { flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
  for (let i = 0; i < 4; i++) {
    const id = `d${i}`;
    p.elements[id] = { id, kind: 'door', typeId: 'ot_p80', hostId: i % 2 === 0 ? 'w0' : 'w2', offset: 2 + (i % 2) * 4, ...base } as Opening;
  }
  for (let i = 0; i < 200; i++) {
    const c = comp(`placa_${i}`, {
      familyId: FAMILIAS[i % FAMILIAS.length]!,
      order: order++,
      x: 2 + (i % 20) * 1.9,
      y: 1.5 + Math.floor(i / 20) * 1.4,
      values: {
        conteudo: CONTEUDOS_PLACA[i % CONTEUDOS_PLACA.length]!,
        modo: MODOS[i % MODOS.length]!,
        tecnologia: TECS[i % TECS.length]!,
        face: FACES[i % FACES.length]!,
        montagem: MONTS[(i >> 1) % MONTS.length]!,
        L: 200 + (i % 8) * 50,
        A: 100 + (i % 5) * 30,
        ...(i % 2 === 0 ? { texto: `PLACA ${i}` } : {}),
      },
    });
    p.elements[c.id] = c;
  }
  return p;
}

const inputPlanta = (p: Project, zoom = 60) => ({
  project: p,
  levelId: 'lv_0',
  resolved: resolveLevel(p, 'lv_0'),
  below: null,
  viewport: { cx: 20, cy: 7.5, zoom, width: 1280, height: 800 },
  theme: LIGHT,
  dark: false,
  selection: [],
  hover: null,
  preview: [],
  inference: null,
  showGrid: false,
});

const linhaCorte = { a: { x: 0, y: 2 }, b: { x: 40, y: 2 }, depth: 20 };

function desenharPlanta(p: Project, zoom = 60): void {
  planViewOf(p, 'lv_0');
  buildPlanDrawList(inputPlanta(p, zoom));
}

function desenharCorte(p: Project): void {
  const section = computeSection(p, linhaCorte);
  buildSectionDrawList({
    project: p,
    section,
    viewport: { cx: 20, cy: 2.3, zoom: 60, width: 1280, height: 800 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
  });
}

function ms(f: () => void): number {
  const t = performance.now();
  f();
  return performance.now() - t;
}

const ops = (p: Project, opts: Parameters<typeof componentsPlanOps>[7] = {}) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, opts);

describe('placas: cache por contagem de cálculo da face', () => {
  beforeEach(() => limparCacheFacePlaca());

  it('redesenhar não recalcula a face; mover uma não recalcula nenhuma; inserir calcula só a placa nova', () => {
    const p0 = cena(
      comp('p1', { order: 1, values: { texto: 'PLACA A' } }),
      comp('p2', { order: 2, familyId: 'fam_inc_placa_extintor', values: { conteudo: 'extintor', texto: 'PLACA B' } }),
      comp('p3', { order: 3, values: { texto: 'PLACA C', tecnologia: 'iluminada' } }),
    );
    ops(p0, { escala: 100 });
    const base = facePlacaCacheStats().calculos;
    expect(base).toBe(3);
    ops(p0, { escala: 100 });
    expect(facePlacaCacheStats().calculos).toBe(base);

    const s = new ProjectStore(p0);
    s.exec({ type: 'transform', ids: ['p1'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, { escala: 100 });
    expect(facePlacaCacheStats().calculos).toBe(base);

    // Inserir uma placa com combinação já existente não calcula face nova.
    s.exec({ type: 'addComponent', component: comp('p4', { order: 4, values: { texto: 'PLACA A' } }) });
    ops(s.project, { escala: 100 });
    expect(facePlacaCacheStats().calculos).toBe(base);

    // Inserir uma placa com parâmetros novos calcula só a dela.
    s.exec({ type: 'addComponent', component: comp('p5', { order: 5, values: { texto: 'PLACA NOVA', modo: 'figura_texto' } }) });
    ops(s.project, { escala: 100 });
    expect(facePlacaCacheStats().calculos).toBe(base + 1);
  });

  it('planta, corte, DXF/PDF e 3D reaproveitam a mesma face calculada', () => {
    const p = cena(
      comp('p1', { order: 1, values: { texto: 'REUSO A' } }),
      comp('p2', { order: 2, familyId: 'fam_inc_placa_extintor', values: { conteudo: 'extintor', texto: 'REUSO B', tecnologia: 'iluminada' } }),
    );
    ops(p, { escala: 100 });
    const calculos = facePlacaCacheStats().calculos;
    expect(calculos).toBe(2);

    // A planta usa a face com prioridade ao texto (papel de poucos mm); o corte (elevação paralela às faces) e o 3D leem a face de placa real,
    // que é calculada uma vez por combinação (2 placas distintas = +2) e reaproveitada pelo 3D.
    const section = computeSection(p, linhaCorte);
    buildSectionDrawList({ project: p, section, viewport: { cx: 1.5, cy: 2.3, zoom: 200, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false });
    const comReal = facePlacaCacheStats().calculos;
    expect(comReal).toBe(calculos + 2);
    buildComponentSolids(p, 'lv_0');
    expect(facePlacaCacheStats().calculos).toBe(comReal);
    // Prancha/PDF usa o mesmo desenho completo em papel (a face de planta já calculada), e redesenhar a planta não recalcula.
    buildPlanDrawListPapel({ ...inputPlanta(p, 10), showGrid: false });
    ops(p, { escala: 100 });
    expect(facePlacaCacheStats().calculos).toBe(comReal);
  });

  it('9 placas iguais no 3D compartilham a malha e a face é calculada uma vez', () => {
    const p = cena(...Array.from({ length: 9 }, (_, i) => comp(`ig_${i}`, { order: i + 1, x: i * 2, rotation: i * 0.2, values: { texto: 'NOVE IGUAIS' } })));
    buildComponentSolids(p, 'lv_0');
    expect(facePlacaCacheStats().calculos).toBe(1);
  });
});

describe('placa afastada: versão simplificada só na tela, prancha/PDF completos', () => {
  it('zoom pequeno desenha só o retângulo na cor, sem glifos; zoom normal mantém a face', () => {
    const p = cena(comp('p1'));
    const longe = ops(p, { escala: 100, zoom: 5 });
    expect(longe.fills).toHaveLength(1);
    expect(longe.fills[0]!.color).toBe('#0b6b3c');
    expect(longe.strokes).toHaveLength(1);
    expect(longe.labels).toHaveLength(0);

    const perto = ops(p, { escala: 100, zoom: 100 });
    expect(perto.fills.length).toBeGreaterThan(1);
    expect(perto.fills.some((f) => f.color === '#ebe6b4')).toBe(true);
    expect(perto.labels.some((l) => l.text === '1')).toBe(true);
  });

  it('a prancha/PDF não simplifica mesmo com a vista em zoom pequeno', () => {
    const p = cena(comp('p1'));
    const papel = buildPlanDrawListPapel({ ...inputPlanta(p, 5), showGrid: false });
    expect(papel.fills.length).toBeGreaterThan(1);
    expect(papel.labels.some((l) => l.text === '1')).toBe(true);
  });
});

describe('placas: teto de tempo folgado no cenário grande', () => {
  it('200 placas variadas + paredes e portas: montar, inserir, mover, arrastar e mudar zoom', { timeout: 120000 }, () => {
    // Aquece kernel/JIT num projeto pequeno (com parede e porta) antes de cronometrar o cenário grande.
    const pequeno = cena(comp('warm', { x: 3, y: 2, values: { texto: 'AQUECE' } }));
    pequeno.elements.w0 = { ...makeWall({ id: 'w0', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 2, y: 0 }, b: { x: 2, y: 15 } }), order: 1 };
    pequeno.elements.d0 = { id: 'd0', kind: 'door', typeId: 'ot_p80', hostId: 'w0', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening;
    desenharPlanta(pequeno);
    desenharCorte(pequeno);
    const cenaWarm = new ModelScene();
    cenaWarm.update(pequeno, [resolveLevel(pequeno, 'lv_0')], { edges: true, shadows: false, dark: false });
    buildComponentSolids(pequeno, 'lv_0');
    cenaWarm.dispose();

    limparCacheFacePlaca();
    const p = cenarioGrande();
    const tPlanta = ms(() => desenharPlanta(p));
    const tCorte = ms(() => desenharCorte(p));
    const cena3d = new ModelScene();
    const t3d = ms(() => {
      cena3d.update(p, [resolveLevel(p, 'lv_0')], { edges: true, shadows: false, dark: false });
      buildComponentSolids(p, 'lv_0');
    });

    const s = new ProjectStore(p);
    s.exec({
      type: 'addComponent',
      component: comp('placa_nova', {
        order: 999, x: 18, y: 8, values: { conteudo: CONTEUDOS_PLACA[5]!, modo: 'figura_texto', tecnologia: 'iluminada', face: 'dupla', montagem: 'parede', L: 475, A: 217, texto: 'NOVA PLACA' },
      }),
    });
    const tInserir = ms(() => desenharPlanta(s.project));
    s.exec({ type: 'transform', ids: ['placa_0'], transform: { kind: 'translate', d: { x: 0.4, y: 0.2 } } });
    const tMover = ms(() => {
      desenharPlanta(s.project);
      desenharCorte(s.project);
      cena3d.update(s.project, [resolveLevel(s.project, 'lv_0')], { edges: true, shadows: false, dark: false });
    });
    const tArrastar = ms(() => {
      for (let k = 0; k < 10; k++) {
        s.exec({ type: 'transform', ids: ['placa_0'], transform: { kind: 'translate', d: { x: 0.02, y: 0 } } });
        desenharPlanta(s.project);
      }
    }) / 10;
    const tZoom = ms(() => {
      for (const z of [10, 25, 60, 150, 400]) desenharPlanta(s.project, z);
    }) / 5;
    cena3d.dispose();
    console.log(`placas 200: planta ${tPlanta.toFixed(0)} ms, corte ${tCorte.toFixed(0)} ms, 3D ${t3d.toFixed(0)} ms, inserir ${tInserir.toFixed(0)} ms, mover ${tMover.toFixed(0)} ms, arrastar/quadro ${tArrastar.toFixed(0)} ms, zoom ${tZoom.toFixed(0)} ms`);

    // Tetos folgados: detectam regressão de ordem de grandeza sem reprovar por contenção da máquina
    // nem pela primeira chamada fria do kernel de paredes.
    expect(tPlanta).toBeLessThan(8000);
    expect(tCorte).toBeLessThan(20000);
    expect(t3d).toBeLessThan(15000);
    expect(tInserir).toBeLessThan(3000);
    expect(tMover).toBeLessThan(10000);
    expect(tArrastar).toBeLessThan(2000);
    expect(tZoom).toBeLessThan(2000);
  });
});
