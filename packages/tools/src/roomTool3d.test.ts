import { describe, expect, it } from 'vitest';
import { roomsOnLevel, makeLevel, makeSlab, makeWall, createEmptyProject, ProjectStore } from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Ambiente no 3D (onda 2): o clique no piso de um recinto fechado por paredes cria o ambiente no nível DO PISO, com
 * o contorno detectado pela mesma regra da planta; a prévia mostra o contorno e a etiqueta na cota do nível. Níveis do
 * cenário: lv_0 = 0 m; lv_1 = 3,0 m.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  // Quatro paredes de 4 x 3 no pavimento 2 (o piso do recinto é a laje no topo do nível).
  for (const [id, a, b] of [
    ['w1', { x: 0, y: 0 }, { x: 4, y: 0 }],
    ['w2', { x: 4, y: 0 }, { x: 4, y: 3 }],
    ['w3', { x: 4, y: 3 }, { x: 0, y: 3 }],
    ['w4', { x: 0, y: 3 }, { x: 0, y: 0 }],
  ] as const) {
    store.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_1', a, b }) });
  }
  store.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], heightOffset: 0 }),
  });
  return makeEnv(store, { levelId: 'lv_0' });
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

describe('Ambiente no 3D: nível do piso, prévia = resultado e etiqueta no nível', () => {
  it('clicar no piso do pavimento 2 cria o ambiente no lv_1 com o contorno detectado e a etiqueta em 3,0 m', () => {
    const ctx = ambiente();
    const t = tool('room', ctx.env);
    const p = sobreSuperficie('sl_p2', 3, 2, 1.5);
    t.move(p);
    const previa = t.preview3d?.() ?? [];
    expect(previa.length).toBeGreaterThan(3);
    // O contorno é o do recinto (face interna das paredes, ~0,092 m para dentro do eixo) e fica na cota do nível.
    for (const s of previa) {
      expect(s.a[2]).toBeCloseTo(3, 6);
      expect(s.b[2]).toBeCloseTo(3, 6);
    }
    const xs = previa.flatMap((s) => [s.a[0], s.b[0]]);
    expect(Math.min(...xs)).toBeGreaterThan(0.05);
    expect(Math.max(...xs)).toBeLessThan(3.95);
    const etiqueta = previa.find((s) => s.label);
    expect(etiqueta?.label).toMatch(/^Ambiente 1 · \d+,\d\d m²$/);
    t.click(p);
    const rooms = roomsOnLevel(ctx.store.project, 'lv_1');
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.point).toEqual({ x: 2, y: 1.5 });
    expect(ctx.env.levelId()).toBe('lv_0');
    expect(t.preview3d?.() ?? []).toHaveLength(0);
  });

  it('prévia e ambiente usam o mesmo contorno: o anel da prévia é o circuito do nível', () => {
    const ctx = ambiente();
    const t = tool('room', ctx.env);
    t.move(sobreSuperficie('sl_p2', 3, 1, 1));
    const previa = t.preview3d?.() ?? [];
    const pontos = previa.filter((s) => !s.dashed && !s.label).map((s) => `${s.a[0].toFixed(3)},${s.a[1].toFixed(3)}`).sort();
    t.click(sobreSuperficie('sl_p2', 3, 1, 1));
    // O ambiente não guarda o polígono: ele é derivado do circuito. O contorno da prévia fechou nos quatro cantos.
    expect(pontos.length).toBe(4);
    expect(roomsOnLevel(ctx.store.project, 'lv_1')).toHaveLength(1);
  });

  it('Ctrl+Z desfaz o ambiente criado no 3D num só passo', () => {
    const ctx = ambiente();
    const t = tool('room', ctx.env);
    t.click(sobreSuperficie('sl_p2', 3, 2, 1.5));
    expect(roomsOnLevel(ctx.store.project, 'lv_1')).toHaveLength(1);
    ctx.store.undo();
    expect(roomsOnLevel(ctx.store.project, 'lv_1')).toHaveLength(0);
  });

  it('fora de circuito no 3D mostra o motivo e não cria nada; Esc não cria', () => {
    const ctx = ambiente();
    const t = tool('room', ctx.env);
    const fora = { ...sobreSuperficie('sl_p2', 3, 10, 10), superficies3d: [{ elementId: 'sl_p2', ponto: [10, 10, 3] as const, distancia: 9 }] };
    t.move(fora);
    expect(t.preview3d?.() ?? []).toHaveLength(1);
    t.cancel();
    t.click(fora);
    expect(roomsOnLevel(ctx.store.project, 'lv_1')).toHaveLength(0);
  });
});
