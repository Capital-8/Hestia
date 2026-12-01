import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, makeLevel, makeWall, type Wall } from '@hestia/model';

// Espiões do desempenho: quantas resoluções de nível e quantos cortes exatos o commit dispara na hora (síncrono).
const espiao = vi.hoisted(() => ({ cortes: 0 }));
vi.mock('@hestia/engine/src/worker/cliente.ts', async (orig) => {
  const m = await orig<typeof import('@hestia/engine/src/worker/cliente.ts')>();
  const resolver = m.ClienteResolucao.prototype.resolver;
  m.ClienteResolucao.prototype.resolver = function (this: unknown, tipo: never, ...r: never[]) {
    if ((tipo as string) === 'corte') espiao.cortes++;
    return (resolver as (...a: unknown[]) => Promise<unknown>).call(this, tipo, ...r);
  } as typeof resolver;
  return m;
});

import { editor } from './controller.ts';
import { commitLevelElevation } from './commitLevelElevation.ts';
import { useUi } from './state.ts';

const cotaDe = (id: string): number => editor.project.levels.find((l) => l.id === id)!.elevation;
const marca = (id: string): number => editor.sectionOf('v1')!.levels.find((l) => l.levelId === id)!.z;
const topo = (): number => Math.max(...editor.sectionOf('v1')!.cut.flatMap((c) => c.polygons.flat(2).map((p) => p.y)));

describe('commit da cota do nível no corte: aparece na hora, o exato chega depois', () => {
  beforeEach(async () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'P3', elevation: 6 }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'wA', typeId: 'wt_alv14', levelId: 'lv_0', topLevelId: 'lv_1', height: 3, a: { x: 0, y: 1 }, b: { x: 4, y: 1 } }) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'wB', typeId: 'wt_alv14', levelId: 'lv_1', topLevelId: 'lv_2', height: 3, a: { x: 0, y: 1 }, b: { x: 4, y: 1 } }) });
    store.exec({ type: 'addView', view: { id: 'v1', name: 'AA', kind: 'section', a: { x: 2, y: -2 }, b: { x: 2, y: 6 }, depth: 4 } });
    editor.load(store.project, 'teste.hestia.json');
    editor.openSection('v1');
    await editor.sectionReady('v1');
    useUi.setState({ status: '' });
    espiao.cortes = 0;
  });

  it('logo depois do commit a linha do nível e o topo da parede presa já estão na cota nova (sem esperar o worker)', async () => {
    expect(marca('lv_1')).toBe(3);
    expect(topo()).toBeCloseTo(6, 6);
    const ok = commitLevelElevation('lv_1', 3.4);
    expect(ok).toBe(true);
    expect(cotaDe('lv_1')).toBe(3.4);
    // Síncrono: nenhum await entre o commit e a leitura.
    expect(editor.sectionFresh('v1')).toBe(false);
    expect(marca('lv_1')).toBe(3.4);
    expect(marca('lv_0')).toBe(0);
    expect(marca('lv_2')).toBe(6);
    expect(topo()).toBeCloseTo(6, 6);
    // O exato é pedido uma única vez e substitui o provisório sem mudar a cota.
    const exato = await editor.sectionReady('v1');
    expect(editor.sectionFresh('v1')).toBe(true);
    expect(exato!.levels.find((l) => l.levelId === 'lv_1')!.z).toBe(3.4);
    expect(marca('lv_1')).toBe(3.4);
    expect(espiao.cortes).toBe(1);
  });

  it('o mesmo modelo final de antes e um passo de desfazer: o desfazer também aparece na hora', async () => {
    const antes = editor.project;
    commitLevelElevation('lv_1', 3.4);
    await editor.sectionReady('v1');
    const wA = editor.project.elements.wA as Wall;
    expect(wA.topLevelId).toBe('lv_1');
    editor.store.undo();
    expect(editor.project).toEqual(antes);
    expect(cotaDe('lv_1')).toBe(3);
    // Depois do desfazer o corte guardado é o do projeto desfeito mais um: a cota volta na hora.
    expect(marca('lv_1')).toBe(3);
    editor.store.redo();
    expect(cotaDe('lv_1')).toBe(3.4);
    expect(marca('lv_1')).toBe(3.4);
  });
});
