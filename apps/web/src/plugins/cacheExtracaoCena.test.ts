import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CacheExtracaoCena } from './cacheExtracaoCena.ts';
import { extractElementMeshes } from './sceneExport.ts';

function criarGrupoTeste(): { raiz: THREE.Group; meshA: THREE.Mesh; meshB: THREE.Mesh } {
  const geoA = new THREE.BufferGeometry();
  geoA.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geoA.setIndex([0, 1, 2]);
  const meshA = new THREE.Mesh(geoA, new THREE.MeshBasicMaterial());
  meshA.userData = { materialId: 'mat1', ranges: [{ id: 'e1', start: 0, count: 3 }] };

  const geoB = new THREE.BufferGeometry();
  geoB.setAttribute('position', new THREE.Float32BufferAttribute([2, 0, 0, 3, 0, 0, 2, 1, 0], 3));
  geoB.setIndex([0, 1, 2]);
  const meshB = new THREE.Mesh(geoB, new THREE.MeshBasicMaterial());
  meshB.userData = { materialId: 'mat1', ranges: [{ id: 'e2', start: 0, count: 3 }] };

  const raiz = new THREE.Group();
  raiz.add(meshA, meshB);
  return { raiz, meshA, meshB };
}

describe('CacheExtracaoCena', () => {
  it('reaproveita entidades inalteradas e invalida só quem mudou matriz ou geometria', () => {
    const { raiz, meshA, meshB } = criarGrupoTeste();
    const cache = new CacheExtracaoCena();
    const validos = new Set(['mat1']);

    const out1 = extractElementMeshes(raiz, () => 'mat1', validos, cache);
    const ref1 = extractElementMeshes(raiz, () => 'mat1', validos);
    expect(out1.get('e1')).toEqual(ref1.get('e1'));
    expect(out1.get('e2')).toEqual(ref1.get('e2'));
    expect(cache.estatisticas()).toEqual({ acertos: 0, faltas: 2, tamanho: 2 });

    // Movimenta apenas meshB: e1 deve bater em cache, e2 deve recomputar idêntico ao caminho sem cache.
    cache.resetarEstatisticas();
    meshB.position.set(0, 4, 0);
    const out2 = extractElementMeshes(raiz, () => 'mat1', validos, cache);
    const ref2 = extractElementMeshes(raiz, () => 'mat1', validos);
    expect(cache.estatisticas()).toEqual({ acertos: 1, faltas: 1, tamanho: 2 });
    expect(out2.get('e1')).toBe(out1.get('e1'));
    expect(out2.get('e2')).toEqual(ref2.get('e2'));

    // Remoção de entidade poda o cache automaticamente.
    raiz.remove(meshA);
    const out3 = extractElementMeshes(raiz, () => 'mat1', validos, cache);
    expect(out3.size).toBe(1);
    expect(cache.estatisticas().tamanho).toBe(1);
  });
});
