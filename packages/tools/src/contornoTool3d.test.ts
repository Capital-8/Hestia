import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isCeiling,
  isFloor,
  isRoof,
  isSlab,
  levelElevation,
  makeLevel,
  makeSlab,
  makeWall,
  ProjectStore,
  type Ceiling,
  type Floor,
  type Roof,
  type Slab,
} from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Onda 2 (0.2.9): piso, laje, forro e telhado desenhados direto na vista 3D, no plano do nível clicado e na cota do
 * elemento. A prévia e o clique usam o mesmo cálculo; fechar no primeiro ponto grava num só passo de desfazer.
 * Níveis do cenário: lv_0 = 0 m; lv_1 = 3,0 m.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl_p2',
      typeId: 'ls_mac12',
      levelId: 'lv_1',
      boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
      heightOffset: 0,
    }),
  });
  const ctx = makeEnv(store, { levelId: 'lv_0' });
  return ctx;
}

/** Ponteiro 3D sobre uma superfície na cota absoluta `z`. */
function sobreSuperficie(elementId: string, z: number, x: number, y: number): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, y, z + 9], direcao: [0, 0, -1] },
    superficies3d: [{ elementId, ponto: [x, y, z], distancia: 9 }],
    hit3d: elementId,
    hitZ: z,
  };
}

/** Ponteiro 3D no plano horizontal na cota absoluta `z`, sem superfície sob o raio. */
function noPlano(x: number, y: number, z = 0): PointerInfo {
  return { raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] } };
}

/** Ponteiro 3D com a face de uma parede sob o cursor (o raio não importa para a escolha de paredes). */
function sobreParede(elementId: string, x: number, y: number, z = 1.4): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, y, z + 10], direcao: [0, 0, -1] },
    superficies3d: [{ elementId, ponto: [x, y, z], distancia: 10 }],
    hit3d: elementId,
    hitZ: z,
  };
}

const zDaPrevia = (t: ReturnType<typeof tool>): number[] => (t.preview3d?.() ?? []).flatMap((s) => [s.a[2], s.b[2]]);
const pisos = (s: ProjectStore): Floor[] => Object.values(s.project.elements).filter(isFloor);
const lajes = (s: ProjectStore): Slab[] => Object.values(s.project.elements).filter(isSlab);
const forros = (s: ProjectStore): Ceiling[] => Object.values(s.project.elements).filter(isCeiling);
const telhados = (s: ProjectStore): Roof[] => Object.values(s.project.elements).filter(isRoof);

/** Quatro cliques fechando no primeiro ponto. */
function contorno(t: ReturnType<typeof tool>, pontos: ReadonlyArray<readonly [number, number]>, z: number, sobre?: string): void {
  for (const [x, y] of pontos) {
    t.move(sobre ? sobreSuperficie(sobre, z, x, y) : noPlano(x, y, z));
    t.click(sobre ? sobreSuperficie(sobre, z, x, y) : noPlano(x, y, z));
  }
}

describe('Piso no 3D: nível clicado, cota e prévia = resultado', () => {
  it('clique no piso do pavimento 2 grava no lv_1 com topo em 3,0 e a espessura do tipo na prévia', () => {
    const ctx = ambiente();
    const t = tool('floor', ctx.env);
    contorno(t, [[1, 1], [5, 1], [5, 5], [1, 5]], 3, 'sl_p2');
    const previa = zDaPrevia(t);
    expect(Math.max(...previa)).toBeCloseTo(3, 9);
    // ft_ceram: 0,19 m de camadas; a peça desce de 3,00 a 2,81.
    expect(Math.min(...previa)).toBeCloseTo(2.81, 9);
    t.move(sobreSuperficie('sl_p2', 3, 1, 1));
    t.click(sobreSuperficie('sl_p2', 3, 1, 1));
    const [f] = pisos(ctx.store);
    expect(f).toBeDefined();
    expect(f!.levelId).toBe('lv_1');
    expect(f!.heightOffset).toBe(0);
    expect(f!.typeId).toBe('ft_ceram');
    expect(levelElevation(ctx.store.project, f!.levelId)).toBeCloseTo(3, 9);
    const coords = f!.boundary.map((p) => `${p.x},${p.y}`).sort();
    expect(coords).toEqual(['1,1', '1,5', '5,1', '5,5'].sort());
    expect(ctx.env.levelId()).toBe('lv_0');
  });

  it('fechar no primeiro ponto grava um só desfazer', () => {
    const ctx = ambiente();
    const t = tool('floor', ctx.env);
    contorno(t, [[1, 1], [4, 1], [4, 4], [1, 4], [1, 1]], 3, 'sl_p2');
    expect(pisos(ctx.store)).toHaveLength(1);
    ctx.store.undo();
    expect(pisos(ctx.store)).toHaveLength(0);
  });

  it('Esc cancela o contorno sem criar o piso', () => {
    const ctx = ambiente();
    const t = tool('floor', ctx.env);
    contorno(t, [[1, 1], [4, 1], [4, 4]], 3, 'sl_p2');
    t.cancel();
    expect(pisos(ctx.store)).toHaveLength(0);
  });
});

describe('Laje e forro no 3D: cota do deslocamento da barra', () => {
  it('laje nasce na cota do deslocamento (0,10 m) e a prévia mostra a espessura do tipo', () => {
    const ctx = ambiente();
    ctx.env.options().slabOffset = 0.1;
    const t = tool('slab', ctx.env);
    contorno(t, [[1, 1], [5, 1], [5, 5]], 0.1);
    const previa = zDaPrevia(t);
    expect(Math.max(...previa)).toBeCloseTo(0.1, 9);
    // ls_mac12: 0,12 m de camadas; a peça desce de 0,10 a -0,02.
    expect(Math.min(...previa)).toBeCloseTo(-0.02, 9);
    t.move(noPlano(1, 1, 0.1));
    t.click(noPlano(1, 1, 0.1));
    const s = lajes(ctx.store).find((x) => x.id !== 'sl_p2');
    expect(s).toBeDefined();
    expect(s!.heightOffset).toBeCloseTo(0.1, 9);
    expect(s!.typeId).toBe('ls_mac12');
  });

  it('forro nasce no pé-direito da barra (2,60 m) e a prévia mostra a espessura do tipo', () => {
    const ctx = ambiente();
    ctx.env.options().ceilingOffset = 2.6;
    const t = tool('ceiling', ctx.env);
    contorno(t, [[1, 1], [5, 1], [5, 5]], 2.6);
    const previa = zDaPrevia(t);
    expect(Math.max(...previa)).toBeCloseTo(2.6, 9);
    // ct_gesso: 0,0425 m de camadas; a peça desce de 2,60 a 2,5575.
    expect(Math.min(...previa)).toBeCloseTo(2.5575, 9);
    t.move(noPlano(1, 1, 2.6));
    t.click(noPlano(1, 1, 2.6));
    const [c] = forros(ctx.store);
    expect(c!.levelId).toBe('lv_0');
    expect(c!.heightOffset).toBeCloseTo(2.6, 9);
    expect(c!.typeId).toBe('ct_gesso');
  });
});

describe('Telhado no 3D: topo das paredes, inclinação e beiral', () => {
  it('contorno nasce no topo das paredes (2,80 m) com a inclinação e o beiral da planta', () => {
    const ctx = ambiente();
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 4, y: 0 }, b: { x: 4, y: 4 } }) });
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w3', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 4, y: 4 }, b: { x: 0, y: 4 } }) });
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w4', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 4 }, b: { x: 0, y: 0 } }) });
    ctx.env.options().roofSlope = 25;
    ctx.env.options().roofOverhang = 0.7;
    const t = tool('roof', ctx.env);
    contorno(t, [[0, 0], [4, 0], [4, 4], [0, 4]], 2.8);
    const previa = zDaPrevia(t);
    expect(Math.max(...previa)).toBeCloseTo(2.8, 9);
    // rt_ceramica: 0,095 m de camadas; a peça desce de 2,800 a 2,705.
    expect(Math.min(...previa)).toBeCloseTo(2.705, 9);
    t.move(noPlano(0, 0, 2.8));
    // Fechando no primeiro ponto, a prévia já mostra o beiral de 0,70 m que o commit grava (contorno de -0,70 a 4,70).
    const xs = (t.preview3d?.() ?? []).flatMap((s) => [s.a[0], s.b[0]]);
    expect(Math.min(...xs)).toBeCloseTo(-0.7, 9);
    expect(Math.max(...xs)).toBeCloseTo(4.7, 9);
    t.click(noPlano(0, 0, 2.8));
    const [r] = telhados(ctx.store);
    expect(r).toBeDefined();
    expect(r!.levelId).toBe('lv_0');
    expect(r!.heightOffset).toBeCloseTo(2.8, 9);
    expect(r!.slopePercent).toBe(25);
    expect(r!.edgeOverhangs).toEqual([0.7, 0.7, 0.7, 0.7]);
  });
});

describe('Contorno pelo clique nas paredes no 3D', () => {
  it('escolher paredes: quatro paredes fecham o contorno e criam o piso pela face externa', () => {
    const ctx = ambiente();
    for (const [id, a, b] of [
      ['w1', { x: 0, y: 0 }, { x: 4, y: 0 }],
      ['w2', { x: 4, y: 0 }, { x: 4, y: 4 }],
      ['w3', { x: 4, y: 4 }, { x: 0, y: 4 }],
      ['w4', { x: 0, y: 4 }, { x: 0, y: 0 }],
    ] as const) {
      ctx.store.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a, b }) });
    }
    ctx.env.options().outlinePickWalls = true;
    const t = tool('floor', ctx.env);
    // A face externa do tipo wt_alv14 fica 0,092 m fora do eixo (2+20+140+20+2 mm).
    for (const [id, x, y] of [['w1', 2, -0.092], ['w2', 4.092, 2], ['w3', 2, 4.092], ['w4', -0.092, 2]] as const) {
      t.move(sobreParede(id, x, y));
      t.click(sobreParede(id, x, y));
    }
    const [f] = pisos(ctx.store);
    expect(f).toBeDefined();
    expect(f!.levelId).toBe('lv_0');
    expect(f!.boundary).toHaveLength(4);
    const xs = f!.boundary.map((p) => p.x);
    const ys = f!.boundary.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(-0.092, 6);
    expect(Math.max(...xs)).toBeCloseTo(4.092, 6);
    expect(Math.min(...ys)).toBeCloseTo(-0.092, 6);
    expect(Math.max(...ys)).toBeCloseTo(4.092, 6);
  });
});
