import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PreviaVegetacao3d } from './previaVegetacao3d.ts';

const planta = { tipo: 'planta' as const, especieId: 'oiti', x: 1, y: 2, z: 0.3, altura: 6, copa: 4, giro: 1 };

describe('PreviaVegetacao3d', () => {
  it('monta a malha uma vez por espécie e só move a matriz', () => {
    const p = new PreviaVegetacao3d();
    p.atualizar(planta);
    const mesh = p.grupo.children[0] as THREE.Mesh;
    const geo = mesh.geometry;
    for (let i = 0; i < 100; i++) p.atualizar({ ...planta, x: i, altura: 3 });
    expect(p.montagens).toBe(1);
    expect((p.grupo.children[0] as THREE.Mesh).geometry).toBe(geo);
    expect(mesh.position.toArray()).toEqual([99, 2, 0.3]);
    const caixa = new THREE.Box3().setFromObject(mesh);
    expect(caixa.max.z - caixa.min.z).toBeLessThan(3.4);
    p.atualizar({ ...planta, especieId: 'clusia' });
    p.atualizar(planta);
    expect(p.montagens).toBe(2);
    p.destruir();
  });

  it('é translúcida, fora do raio de seleção, e some sem alvo', () => {
    const p = new PreviaVegetacao3d();
    p.atualizar(planta);
    const mesh = p.grupo.children[0] as THREE.Mesh;
    expect(mesh.userData.semPick).toBe(true);
    expect((mesh.material as THREE.Material[]).every((m) => m.transparent && m.opacity < 1)).toBe(true);
    p.atualizar(null);
    expect(p.grupo.visible).toBe(false);
    p.atualizar({ tipo: 'faixa', pontos: [[0, 0, 0], [0, 0, 2], [3, 0, 0], [3, 0, 2]] });
    expect(mesh.visible).toBe(false);
    expect(p.grupo.visible).toBe(true);
    p.destruir();
  });
});
