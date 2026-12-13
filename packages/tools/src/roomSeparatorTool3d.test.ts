import { describe, expect, it } from 'vitest';
import { createEmptyProject, levelRoomSeparators, makeLevel, makeSlab, ProjectStore } from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

/*
 * Separador de ambiente no 3D (onda 2): traço clique-clique no plano do nível apontado, com prévia tracejada e o
 * comprimento. O separador é gravado no nível da superfície (não no nível ativo) e um Ctrl+Z desfaz a linha.
 */

function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  store.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }),
  });
  return makeEnv(store, { levelId: 'lv_0' });
}

function sobreLaje(x: number, y: number): PointerInfo {
  return {
    raw: { x, y },
    shift: false,
    ctrl: false,
    alt: false,
    ray3d: { origem: [x, y, 12], direcao: [0, 0, -1] },
    superficies3d: [{ elementId: 'sl_p2', ponto: [x, y, 3], distancia: 9 }],
    hit3d: 'sl_p2',
    hitZ: 3,
  };
}

describe('Separador de ambiente no 3D', () => {
  it('dois cliques no plano do pavimento 2 gravam a linha no lv_1, com a prévia tracejada e o comprimento', () => {
    const ctx = ambiente();
    const t = tool('roomsep', ctx.env);
    t.move(sobreLaje(1, 2));
    t.click(sobreLaje(1, 2));
    t.move(sobreLaje(5, 2));
    const previa = t.preview3d?.() ?? [];
    const linha = previa.find((s) => s.dashed && s.point === undefined && !s.label);
    expect(linha).toBeDefined();
    expect([linha!.a[0], linha!.a[1], linha!.b[0], linha!.b[1]]).toEqual([1, 2, 5, 2]);
    expect(previa.some((s) => s.label === '4,00 m')).toBe(true);
    t.click(sobreLaje(5, 2));
    const separadores = levelRoomSeparators(ctx.store.project, 'lv_1');
    expect(separadores).toHaveLength(1);
    expect(separadores[0]).toMatchObject({ a: { x: 1, y: 2 }, b: { x: 5, y: 2 } });
    expect(levelRoomSeparators(ctx.store.project, 'lv_0')).toHaveLength(0);
    expect(ctx.env.levelId()).toBe('lv_0');
  });

  it('Ctrl+Z desfaz a linha em um só passo', () => {
    const ctx = ambiente();
    const t = tool('roomsep', ctx.env);
    t.click(sobreLaje(1, 1));
    t.click(sobreLaje(4, 1));
    expect(levelRoomSeparators(ctx.store.project, 'lv_1')).toHaveLength(1);
    ctx.store.undo();
    expect(levelRoomSeparators(ctx.store.project, 'lv_1')).toHaveLength(0);
  });

  it('Esc cancela o primeiro ponto e a prévia da linha', () => {
    const ctx = ambiente();
    const t = tool('roomsep', ctx.env);
    t.click(sobreLaje(1, 1));
    expect(t.emAndamento?.()).toBe(true);
    t.cancel();
    expect(t.emAndamento?.()).toBe(false);
    expect(t.preview3d?.() ?? []).toHaveLength(0);
    expect(levelRoomSeparators(ctx.store.project, 'lv_1')).toHaveLength(0);
  });
});
