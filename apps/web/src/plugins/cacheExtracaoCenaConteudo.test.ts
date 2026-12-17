import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CacheExtracaoCena, impressaoDoTrecho } from './cacheExtracaoCena.ts';
import { extractElementMeshes } from './sceneExport.ts';

/** Malha com dois triângulos de elementos diferentes (e1, e2) no mesmo buffer, como o lote fundido de um nível. */
function lote(posicoes: number[], faixas: Array<{ id: string; start: number; count: number }>): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
  const n = posicoes.length / 9;
  geo.setIndex(Array.from({ length: n * 3 }, (_, i) => i));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.userData = { materialId: 'mat1', ranges: faixas };
  return mesh;
}

const T1 = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const T2 = [2, 0, 0, 3, 0, 0, 2, 1, 0];
const T2b = [2, 0, 0, 3, 0, 0, 2, 2, 0];

describe('impressão do conteúdo do trecho (chave do cache por entidade)', () => {
  it('não depende de uuid, versão do buffer nem da posição do trecho no buffer', () => {
    const a = lote([...T1, ...T2], [{ id: 'e1', start: 0, count: 3 }, { id: 'e2', start: 3, count: 3 }]);
    const b = lote([...T2, ...T1], [{ id: 'e2', start: 0, count: 3 }, { id: 'e1', start: 3, count: 3 }]);
    expect(a.geometry.uuid).not.toBe(b.geometry.uuid);
    expect(impressaoDoTrecho(a, 0, 3)).toBe(impressaoDoTrecho(b, 3, 3));
    expect(impressaoDoTrecho(a, 3, 3)).toBe(impressaoDoTrecho(b, 0, 3));
    expect(impressaoDoTrecho(a, 0, 3)).not.toBe(impressaoDoTrecho(a, 3, 3));
  });

  it('muda quando um vértice ou o reaproveitamento de vértices muda', () => {
    const a = lote(T1, [{ id: 'e1', start: 0, count: 3 }]);
    const b = lote([0, 0, 0, 1, 0, 0, 0, 1.0001, 0], [{ id: 'e1', start: 0, count: 3 }]);
    expect(impressaoDoTrecho(a, 0, 3)).not.toBe(impressaoDoTrecho(b, 0, 3));
    // Mesmos pontos, mas um com vértice repartilhado (índice repetido) e outro com vértice duplicado: a extração difere.
    const compart = new THREE.BufferGeometry();
    compart.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    compart.setIndex([0, 1, 2, 0, 1, 2]);
    const dup = new THREE.BufferGeometry();
    dup.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    dup.setIndex([0, 1, 2, 3, 4, 5]);
    const m1 = new THREE.Mesh(compart);
    const m2 = new THREE.Mesh(dup);
    expect(impressaoDoTrecho(m1, 0, 6)).not.toBe(impressaoDoTrecho(m2, 0, 6));
  });
});

describe('cache por entidade com lote fundido refeito', () => {
  it('refazer o lote (novo uuid, outro deslocamento) só invalida a entidade que mudou e iguala o caminho sem cache', () => {
    const validos = new Set(['mat1']);
    const cache = new CacheExtracaoCena();
    const v1 = lote([...T1, ...T2], [{ id: 'e1', start: 0, count: 3 }, { id: 'e2', start: 3, count: 3 }]);
    const raiz1 = new THREE.Group();
    raiz1.add(v1);
    const out1 = extractElementMeshes(raiz1, () => 'mat1', validos, cache);
    expect(cache.estatisticas()).toEqual({ acertos: 0, faltas: 2, tamanho: 2 });

    // O lote é refeito do zero (a edição de e2 troca a geometria inteira) e e3 entra na frente: e1 muda de posição no buffer.
    cache.resetarEstatisticas();
    const T3 = [5, 5, 0, 6, 5, 0, 5, 6, 0];
    const v2 = lote([...T3, ...T1, ...T2b], [{ id: 'e3', start: 0, count: 3 }, { id: 'e1', start: 3, count: 3 }, { id: 'e2', start: 6, count: 3 }]);
    const raiz2 = new THREE.Group();
    raiz2.add(v2);
    const out2 = extractElementMeshes(raiz2, () => 'mat1', validos, cache);
    const ref2 = extractElementMeshes(raiz2, () => 'mat1', validos);
    expect(cache.estatisticas()).toEqual({ acertos: 1, faltas: 2, tamanho: 3 });
    expect(out2.get('e1')).toBe(out1.get('e1'));
    for (const id of ['e1', 'e2', 'e3']) expect(out2.get(id)).toEqual(ref2.get(id));
    expect(out2.get('e2')).not.toEqual(out1.get('e2'));
  });

  it('mudar o material do elemento invalida só a entidade dele', () => {
    const validos = new Set(['mat1', 'mat2']);
    const cache = new CacheExtracaoCena();
    const raiz = new THREE.Group();
    raiz.add(lote([...T1, ...T2], [{ id: 'e1', start: 0, count: 3 }, { id: 'e2', start: 3, count: 3 }]));
    extractElementMeshes(raiz, () => 'mat1', validos, cache);
    cache.resetarEstatisticas();
    const out = extractElementMeshes(raiz, (id) => (id === 'e2' ? 'mat2' : 'mat1'), validos, cache);
    const ref = extractElementMeshes(raiz, (id) => (id === 'e2' ? 'mat2' : 'mat1'), validos);
    expect(cache.estatisticas()).toEqual({ acertos: 1, faltas: 1, tamanho: 2 });
    expect(out.get('e2')).toEqual(ref.get('e2'));
  });
});
