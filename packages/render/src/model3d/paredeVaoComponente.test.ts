import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeLevel, makeWall, ProjectStore, type Component, type Project } from '@hestia/model';
import { resolveLevel, volumeDaMalha, type Malha } from '@hestia/engine';
import { buildLevelSolids, clearWallLayerCache, wallLayerCacheStats, wallLayerSolid } from './solids.ts';
import { buildLevelSolidsComCaixas } from './paredesInstanciadas3d.ts';

const CAIXA = 'fam_caixa_4x2';

function caixa(id: string, extra: Partial<Component> = {}): Omit<Component, 'order'> {
  return {
    id, kind: 'component', familyId: CAIXA, typeId: null, levelId: 'lv_0',
    x: 2.05, y: 0.092, z: 0, rotation: Math.PI, mirrored: false, mark: id,
    hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 },
    ...extra,
  };
}

function projeto(comCaixa = true): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(CAIXA)!) });
  if (comCaixa) s.exec({ type: 'addComponent', component: caixa('c1') });
  return s;
}

function volumeLote(b: { positions: number[]; normals: number[]; indices: number[] }): number {
  const m: Malha = { positions: b.positions, normals: b.normals, indices: b.indices, pecaDoTriangulo: [] };
  return volumeDaMalha(m);
}

describe('vão de componente hospedado na parede (3D)', () => {
  beforeEach(() => clearWallLayerCache());

  it('a parede emite o nicho: volume de cada camada cai exatamente pelo vão dentro da espessura', () => {
    const sem = projeto(false);
    const rwSem = resolveLevel(sem.project, 'lv_0').walls.w1!;
    const volsSem = rwSem.layers.map((l) => volumeLote(wallLayerSolid(rwSem, l, undefined, sem.project)));

    const com = projeto(true);
    const rwCom = resolveLevel(com.project, 'lv_0').walls.w1!;
    expect(rwCom.vaosComponente).toHaveLength(1);
    const vao = rwCom.vaosComponente![0]!;
    expect(vao.profundidade).toBeCloseTo(0.05, 6);
    expect(vao.espessuraParede).toBeCloseTo(0.184, 6);
    expect(vao.volumeNaParede).toBeCloseTo(0.00025, 8);
    const volsCom = rwCom.layers.map((l) => volumeLote(wallLayerSolid(rwCom, l, undefined, com.project)));
    const reducao = volsSem.reduce((a, b) => a + b, 0) - volsCom.reduce((a, b) => a + b, 0);
    expect(reducao).toBeCloseTo(0.00025, 7);
    expect(volsCom[0]!).toBeLessThan(volsSem[0]!); // camada mais externa (tinta 2mm) dentro do vão
  });

  it('mover o componente muda o vão; parede sem vão não é refeita e reaproveita o cache', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 5 }, b: { x: 4, y: 5 }, height: 3 }) });
    s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(CAIXA)!) });
    s.exec({ type: 'addComponent', component: caixa('c1') });
    const lv0 = resolveLevel(s.project, 'lv_0');
    buildLevelSolids(lv0, undefined, s.project);
    clearWallLayerCache();
    buildLevelSolids(resolveLevel(s.project, 'lv_0'), undefined, s.project);
    const camadasW1 = resolveLevel(s.project, 'lv_0').walls.w1!.layers.length;
    const camadasW2 = resolveLevel(s.project, 'lv_0').walls.w2!.layers.length;
    const antes = wallLayerCacheStats();
    s.exec({ type: 'updateComponent', id: 'c1', patch: { hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2.5, profundidadeMm: 0 } } });
    const depoisDoMover = resolveLevel(s.project, 'lv_0');
    expect(depoisDoMover.walls.w1!.vaosComponente![0]!.t0).toBeGreaterThan(2.4);
    buildLevelSolids(depoisDoMover, undefined, s.project);
    const depois = wallLayerCacheStats();
    expect(depois.misses - antes.misses).toBe(camadasW1);
    expect(depois.hits - antes.hits).toBe(camadasW2);
  });

  it('excluir o componente devolve a parede inteira e desfazer restaura o nicho', () => {
    const s = projeto(true);
    const rw0 = resolveLevel(s.project, 'lv_0').walls.w1!;
    const volCom = rw0.layers.reduce((a, l) => a + volumeLote(wallLayerSolid(rw0, l, undefined, s.project)), 0);
    s.exec({ type: 'deleteElements', ids: ['c1'] });
    const rw1 = resolveLevel(s.project, 'lv_0').walls.w1!;
    expect(rw1.vaosComponente).toBeUndefined();
    const volSem = rw1.layers.reduce((a, l) => a + volumeLote(wallLayerSolid(rw1, l, undefined, s.project)), 0);
    expect(volSem - volCom).toBeCloseTo(0.00025, 7);
    s.undo();
    const rw2 = resolveLevel(s.project, 'lv_0').walls.w1!;
    expect(rw2.vaosComponente).toHaveLength(1);
    const volVolta = rw2.layers.reduce((a, l) => a + volumeLote(wallLayerSolid(rw2, l, undefined, s.project)), 0);
    expect(volVolta).toBeCloseTo(volCom, 7);
  });

  it('fluidez: 100 caixas em 30 paredes de 10 pavimentos — mover uma só refaz a parede dela', () => {
    const base = createEmptyProject('grande-vao');
    const familia = structuredClone(familiaDaBiblioteca(CAIXA)!);
    const levels = Array.from({ length: 10 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `N${i}`, elevation: i * 3 }));
    const elements: Project['elements'] = {};
    let order = 1;
    for (let w = 0; w < 30; w++) {
      const lv = `lv_${w % 10}`;
      const id = `w_${w}`;
      const offsetY = Math.floor(w / 10) * 4;
      elements[id] = { ...makeWall({ id, typeId: 'wt_alv14', levelId: lv, a: { x: 0, y: offsetY }, b: { x: 12, y: offsetY }, height: 3 }), order: order++ };
    }
    for (let i = 0; i < 100; i++) {
      const w = i % 30;
      const slot = Math.floor(i / 30);
      const wall = elements[`w_${w}`] as { id: string; levelId: string };
      const offsetY = Math.floor(w / 10) * 4;
      const aoLongo = 1 + slot * 0.5;
      elements[`c_${i}`] = {
        id: `c_${i}`, kind: 'component', familyId: CAIXA, typeId: null, levelId: wall.levelId,
        order: order++, x: aoLongo + 0.05, y: offsetY + 0.092, z: 0, rotation: Math.PI, mirrored: false, mark: `c_${i}`,
        hospedeiro: { tipo: 'parede', id: wall.id, lado: 'esquerda', aoLongo, profundidadeMm: 0 },
      };
    }
    const project: Project = { ...base, levels, elements, componentFamilies: { [familia.id]: familia } };
    const store = new ProjectStore(project);
    const construirTodos = (p: Project): void => {
      for (const lv of levels) {
        const r = resolveLevel(p, lv.id);
        if (process.env.DEBUG_VAO) console.log('lv', lv.id, Object.keys(r.walls).length, Object.values(r.walls).map((w) => w.vaosComponente?.length ?? 0));
        buildLevelSolidsComCaixas(r, undefined, false, p);
      }
    };
    clearWallLayerCache();
    const t0 = performance.now();
    construirTodos(store.project);
    const msInicial = performance.now() - t0;
    const inicial = wallLayerCacheStats();
    expect(inicial.misses).toBe(30 * 5);
    // Uma caixa da parede w_0 (pavimento lv_0) anda 0,2 m ao longo da mesma parede.
    const c0 = store.project.elements.c_0 as Component;
    const h = c0.hospedeiro as Extract<NonNullable<Component['hospedeiro']>, { tipo: 'parede' }>;
    store.exec({ type: 'updateComponent', id: 'c_0', patch: { hospedeiro: { ...h, aoLongo: h.aoLongo + 0.2 } } });
    const antes = wallLayerCacheStats();
    const t1 = performance.now();
    construirTodos(store.project);
    const msMover = performance.now() - t1;
    const depois = wallLayerCacheStats();
    expect(depois.misses - antes.misses).toBe(5);
    expect(depois.hits - antes.hits).toBe(29 * 5);
    expect(msInicial).toBeLessThan(8000);
    expect(msMover).toBeLessThan(3000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 100 caixas/30 paredes/10 pavimentos: inicial ${msInicial.toFixed(1)} ms, mover 1 caixa ${msMover.toFixed(1)} ms (${depois.misses - antes.misses} camadas refeitas)`);
  }, 60_000);
});
