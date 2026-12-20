import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  type ArmaduraDef,
  type Project,
} from '@hestia/model';
import {
  estatisticasGeracaoArmadura,
  estatisticasProjecaoPlantaArmadura,
  projetarArmadurasPlanta,
  zerarEstatisticasGeracaoArmadura,
  zerarEstatisticasProjecaoPlantaArmadura,
} from './index.ts';
import {
  estatisticasOpsPlanta,
  opsDeArmadurasDaPlanta,
  zerarEstatisticasOpsPlanta,
} from '../plan/armadurasPlanta.ts';
import { planFrameUpdateOf } from '../plan/planFrame.ts';
import { LIGHT } from '../plan/types.ts';

const COL_ARM: ArmaduraDef[] = [
  { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25 },
];
const BEAM_ARM: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25 },
];
const FOOT_ARM: ArmaduraDef[] = [
  { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20, recobrimentoMm: 25 },
  { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20, recobrimentoMm: 25 },
];

function projetoGrande(): Project {
  const p = createEmptyProject('Fluidez planta armaduras');
  p.levels = Array.from({ length: 10 }, (_, i) => ({ ...p.levels[0]!, id: `lv_${i}`, name: `Nível ${i + 1}`, elevation: i * 3 }));
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: COL_ARM, recobrimentoMm: 25 };
  p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura: BEAM_ARM, recobrimentoMm: 25 };
  p.footingTypes!['ft_iso_100x100'] = { ...p.footingTypes!['ft_iso_100x100']!, armadura: FOOT_ARM, recobrimentoMm: 25 };
  let order = 1;
  for (let lv = 0; lv < 10; lv++) {
    const levelId = `lv_${lv}`;
    for (let i = 0; i < 15; i++) {
      const id = `c_${lv}_${i}`;
      p.elements[id] = { ...makeColumn({ id, typeId: 'ct_conc_20x40', levelId, at: { x: i * 4, y: lv * 4 }, height: 3 }), order: order++ };
    }
    for (let i = 0; i < 15; i++) {
      const id = `b_${lv}_${i}`;
      p.elements[id] = { ...makeBeam({ id, typeId: 'bt_conc_15x40', levelId, a: { x: i * 4, y: lv * 4 }, b: { x: i * 4 + 5, y: lv * 4 } }), order: order++ };
    }
    for (let i = 0; i < 10; i++) {
      const id = `f_${lv}_${i}`;
      p.elements[id] = { ...makeFooting({ id, typeId: 'ft_iso_100x100', levelId, at: { x: i * 5 + 2, y: lv * 4 + 2 } }), order: order++ };
    }
  }
  return p;
}

describe('fluidez da planta de armaduras em projeto grande', () => {
  it('400 elementos em 10 pavimentos: cache por vista, reuso por elemento e teto de tempo', () => {
    const p = projetoGrande();
    expect(Object.keys(p.elements)).toHaveLength(400);
    zerarEstatisticasGeracaoArmadura();
    zerarEstatisticasProjecaoPlantaArmadura();
    zerarEstatisticasOpsPlanta();
    const t0 = performance.now();
    for (let lv = 0; lv < 10; lv++) {
      const r = projetarArmadurasPlanta(p, { levelId: `lv_${lv}` });
      expect(r.elementos).toHaveLength(40);
    }
    const msPrimeira = performance.now() - t0;
    expect(estatisticasProjecaoPlantaArmadura().geometrias).toBe(10);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(400);
    expect(msPrimeira).toBeLessThan(10000);

    const t1 = performance.now();
    for (let lv = 0; lv < 10; lv++) projetarArmadurasPlanta(p, { levelId: `lv_${lv}` });
    const msCache = performance.now() - t1;
    expect(estatisticasProjecaoPlantaArmadura().geometriasReaproveitadas).toBe(10);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(400);
    expect(msCache).toBeLessThan(1000);

    for (let lv = 0; lv < 10; lv++) opsDeArmadurasDaPlanta({ project: p, levelId: `lv_${lv}`, escala: 50, zoom: 50, theme: LIGHT });
    expect(estatisticasOpsPlanta().montadas).toBe(10);
    for (let lv = 0; lv < 10; lv++) opsDeArmadurasDaPlanta({ project: p, levelId: `lv_${lv}`, escala: 50, zoom: 50, theme: LIGHT });
    expect(estatisticasOpsPlanta().reaproveitadas).toBe(10);
  });

  it('mover, selecionar ou inserir um elemento não recalcula os outros', () => {
    const p = projetoGrande();
    for (let lv = 0; lv < 10; lv++) projetarArmadurasPlanta(p, { levelId: `lv_${lv}` });
    const store = new ProjectStore(p);
    // Selecionar e passar o mouse só mudam as chaves de sobreposição, nunca a geometria nem a geração.
    const estadoBase = {
      project: store.project,
      version: store.version,
      levelId: 'lv_0',
      v: { cx: 0, cy: 0, zoom: 50, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      gpu: false,
      showGrid: false,
      showUnderlay: false,
      underlayLevel: null,
      showRoofProjection: true,
      thinLines: false,
      selection: [] as string[],
      hover: null,
      preview: [],
      inference: null,
      resolve: (id: string) => ({ levelId: id, walls: {}, clusters: [] }),
      armaduras: { modo: 'sobrepor' as const },
    };
    const u0 = planFrameUpdateOf(estadoBase);
    const uSel = planFrameUpdateOf({ ...estadoBase, selection: ['c_0_0'], hover: 'b_0_0' });
    expect(uSel.geometryKey).toBe(u0.geometryKey);
    expect(uSel.overlayKey).not.toBe(u0.overlayKey);

    // Mover um pilar: só ele regenera; os outros 399 continuam em cache.
    zerarEstatisticasGeracaoArmadura();
    zerarEstatisticasProjecaoPlantaArmadura();
    store.exec({ type: 'updateElements', ids: ['c_0_0'], patch: { at: { x: 100, y: 100 } } });
    for (let lv = 0; lv < 10; lv++) projetarArmadurasPlanta(store.project, { levelId: `lv_${lv}` });
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);
    expect(estatisticasGeracaoArmadura().reusos).toBeGreaterThanOrEqual(399);

    // Inserir um pilar: idem, só o novo é gerado.
    zerarEstatisticasGeracaoArmadura();
    store.exec({
      type: 'addColumn',
      column: makeColumn({ id: 'c_novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 50, y: 50 }, height: 3 }),
    });
    for (let lv = 0; lv < 10; lv++) projetarArmadurasPlanta(store.project, { levelId: `lv_${lv}` });
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);

    // Desfazer e refazer não deixam cache velho nem disparam geração em massa.
    store.undo();
    zerarEstatisticasGeracaoArmadura();
    projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(estatisticasGeracaoArmadura().geracoes).toBeLessThanOrEqual(1);
    store.redo();
    zerarEstatisticasGeracaoArmadura();
    const r = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(r.elementos).toContain('c_novo');
    expect(estatisticasGeracaoArmadura().geracoes).toBeLessThanOrEqual(1);
  });

  it('transformações (mover, girar, espelhar e copiar) e exclusão atualizam só o elemento tocado', () => {
    const p = createEmptyProject('Modificar estrutural');
    p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: COL_ARM, recobrimentoMm: 25 };
    p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura: BEAM_ARM, recobrimentoMm: 25 };
    p.elements.c1 = { ...makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 1 }, height: 3 }), order: 1 };
    p.elements.c2 = { ...makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 5, y: 1 }, height: 3 }), order: 2 };
    p.elements.b1 = { ...makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 3 };
    const base = projetarArmadurasPlanta(p, { levelId: 'lv_0' });
    expect(base.elementos).toEqual(['b1', 'c1', 'c2']);
    const store = new ProjectStore(p);
    zerarEstatisticasGeracaoArmadura();
    store.exec({ type: 'transform', ids: ['c1'], transform: { kind: 'translate', d: { x: 3, y: 2 } } });
    const movido = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    const dotsMov = movido.dots.filter((d) => d.elementoId === 'c1');
    expect(dotsMov[0]!.x).toBeGreaterThan(3.9);
    expect(dotsMov[0]!.x).toBeLessThan(4.1);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);

    zerarEstatisticasGeracaoArmadura();
    store.exec({ type: 'transform', ids: ['b1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } });
    expect(estatisticasGeracaoArmadura().geracoes).toBe(0); // ainda não projetado: gera ao projetar
    const rot = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);
    const longRot = rot.linhas.find((l) => l.elementoId === 'b1' && l.papel === 'longitudinal');
    expect(longRot).toBeDefined();
    expect(Math.abs(longRot!.pontos[0]!.x - longRot!.pontos[1]!.x)).toBeLessThan(1e-3);

    zerarEstatisticasGeracaoArmadura();
    store.exec({ type: 'transform', ids: ['c2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } });
    const esp = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    const c2 = esp.dots.find((d) => d.elementoId === 'c2')!;
    expect(c2.x).toBeCloseTo(-4.93735, 3);
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);

    zerarEstatisticasGeracaoArmadura();
    store.exec({
      type: 'transform',
      ids: ['c1'],
      transform: { kind: 'translate', d: { x: 10, y: 0 } },
      copy: { idMap: { c1: 'c1_copia' } },
    });
    const cop = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(cop.elementos).toContain('c1_copia');
    expect(estatisticasGeracaoArmadura().geracoes).toBe(1);

    store.exec({ type: 'deleteElements', ids: ['c1_copia'] });
    const aposDel = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(aposDel.elementos).not.toContain('c1_copia');
    store.undo();
    const aposUndo = projetarArmadurasPlanta(store.project, { levelId: 'lv_0' });
    expect(aposUndo.elementos).toContain('c1_copia');
  });
});
