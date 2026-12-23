import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Project, type Wall } from '@hestia/model';
import { extensaoDaObra, extensaoDoModelo } from './extensaoDoModelo.ts';

function parede(id: string, levelId: string, x0: number, y0: number, x1: number, y1: number): Wall {
  return {
    ...makeWall({ id, typeId: 'wt_alv14', levelId, a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }),
    order: 1,
  };
}

/** Projeto com uma parede cujo `kind` conta as leituras da varredura. */
function projetoContado(): { p: Project; leituras: () => number } {
  const p = createEmptyProject('Cache');
  const w = parede('w1', 'lv_0', 0, 0, 4, 0) as unknown as Record<string, unknown>;
  let n = 0;
  Object.defineProperty(w, 'kind', {
    get() { n += 1; return 'wall'; },
    enumerable: true,
    configurable: true,
  });
  p.elements.w1 = w as unknown as Wall;
  return { p, leituras: () => n };
}

describe('extensaoDoModelo: cache por projeto imutável', () => {
  it('a mesma caixa (modelo, nível) é calculada uma vez só e não expõe o valor guardado', () => {
    const { p, leituras } = projetoContado();
    const b1 = extensaoDoModelo(p);
    expect(b1).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    const n1 = leituras();
    expect(n1).toBeGreaterThan(0);
    const b2 = extensaoDoModelo(p);
    expect(b2).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    expect(leituras()).toBe(n1);
    b2!.minX = 999;
    expect(extensaoDoModelo(p)!.minX).toBe(0);
    expect(leituras()).toBe(n1);
  });

  it('modelo, obra e níveis diferentes têm entradas próprias no cache', () => {
    const { p, leituras } = projetoContado();
    expect(extensaoDoModelo(p, 'lv_0')).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    const n1 = leituras();
    expect(extensaoDoModelo(p, 'lv_0')).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    expect(leituras()).toBe(n1);
    expect(extensaoDoModelo(p, 'lv_1')).toBeNull();
    const n2 = leituras();
    expect(n2).toBeGreaterThan(n1);
    expect(extensaoDaObra(p, 'lv_0')).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    const n3 = leituras();
    expect(n3).toBeGreaterThan(n2);
    expect(extensaoDaObra(p, 'lv_0')).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    expect(leituras()).toBe(n3);
    expect(extensaoDoModelo(p)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    const n4 = leituras();
    expect(n4).toBeGreaterThan(n3);
    expect(extensaoDoModelo(p)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    expect(leituras()).toBe(n4);
  });

  it('uma edição imutável do projeto recalcula com o novo elemento', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: parede('w1', 'lv_0', 0, 0, 4, 0) });
    const p1 = store.project;
    expect(extensaoDoModelo(p1)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
    store.exec({ type: 'addWall', wall: parede('w2', 'lv_0', 0, 0, 0, 5) });
    const p2 = store.project;
    expect(p2).not.toBe(p1);
    expect(extensaoDoModelo(p2)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 5 });
    // A entrada do projeto anterior continua com a caixa dele.
    expect(extensaoDoModelo(p1)).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 0 });
  });
});
