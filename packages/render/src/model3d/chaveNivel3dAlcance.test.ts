/**
 * A malha guardada de um nível é refeita quando muda uma peça de OUTRO nível que a recorta, mesmo sem ser o nível
 * vizinho: a referência é a cena montada do zero sobre uma cópia do projeto.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeFloor, makeLevel, makeWall, type Element, type Project } from '@hestia/model';
import { construirVetoresVista3d, limparCacheVista3d } from '../sheet/vista3d.ts';

function com(p: Project, e: Omit<Element, 'order'>): Project {
  const order = (p.elements[e.id] as { order?: number } | undefined)?.order ?? p.nextOrder;
  return { ...p, elements: { ...p.elements, [e.id]: { ...e, order } as Element }, nextOrder: Math.max(p.nextOrder, order + 1) };
}
const alta = (y: number): Omit<Element, 'order'> => makeWall({ id: 'alta', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 2, y }, b: { x: 6, y }, height: 9 });
const triangulos = (p: Project): number => construirVetoresVista3d(p)!.triangleIndices.length / 3;
const retrato = (p: Project): string => [...construirVetoresVista3d(p)!.trianglePositions].map((v) => v.toFixed(3)).sort().join(',');

afterEach(() => limparCacheVista3d());

describe('cena 3D: alcance entre níveis afastados', () => {
  it('parede do térreo que atravessa o piso de dois níveis acima, movida, refaz aquele nível', () => {
    let p = createEmptyProject();
    p = { ...p, levels: [...p.levels, makeLevel({ id: 'lv_2', name: 'Nível 3', elevation: 6 })] };
    p = com(p, alta(2));
    p = com(p, makeFloor({ id: 'piso', typeId: 'ft_ceram', levelId: 'lv_2', boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }] }));
    expect(triangulos(p)).toBeGreaterThan(0);
    const depois = com(p, alta(5));
    const reaproveitado = retrato(depois);
    limparCacheVista3d();
    expect(reaproveitado).toBe(retrato(structuredClone(depois)));
  });
});
