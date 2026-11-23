/** Um grupo por material: o render recebe a cor/textura de cada peça, não só a da primeira camada. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { extractElementMeshes } from './sceneExport.ts';

function malha(materialId: string | undefined, ranges: Array<{ id: string; start: number; count: number }>, x0: number): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, 0, x0 + 1, 0, 0, x0, 1, 0, x0 + 1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  m.userData = { ranges, ...(materialId ? { materialId } : {}) };
  return m;
}

describe('extractElementMeshes: grupos por material', () => {
  it('um elemento em duas malhas de materiais diferentes vira 2 grupos com os ids certos', () => {
    const raiz = new THREE.Group();
    raiz.add(malha('mad', [{ id: 'e1', start: 0, count: 6 }], 0));
    raiz.add(malha('gran', [{ id: 'e1', start: 0, count: 6 }], 2));
    const out = extractElementMeshes(raiz, () => 'principal', new Set(['mad', 'gran', 'principal']));
    const m = out.get('e1')!;
    expect(m.groups).toEqual([
      { start: 0, count: 6, materialId: 'mad' },
      { start: 6, count: 6, materialId: 'gran' },
    ]);
    expect(m.indexCount).toBe(12);
  });
  it('malha sem materialId usa o principal; id desconhecido cai no principal; variante #vidro cai no base', () => {
    const raiz = new THREE.Group();
    raiz.add(malha(undefined, [{ id: 'e2', start: 0, count: 6 }], 0));
    raiz.add(malha('fantasma', [{ id: 'e2', start: 0, count: 6 }], 2));
    raiz.add(malha('vid#fume', [{ id: 'e2', start: 0, count: 6 }], 4));
    const out = extractElementMeshes(raiz, () => 'principal', new Set(['vid', 'principal']));
    expect(out.get('e2')!.groups.map((g) => g.materialId)).toEqual(['principal', 'principal', 'vid']);
  });
});
