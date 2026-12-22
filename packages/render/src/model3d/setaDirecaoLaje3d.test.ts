import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ProjectStore, createEmptyProject, makeSlab, type Project } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { SetasDirecaoLaje3d, centroDaLaje, comprimentoSetaDirecaoLaje } from './setaDirecaoLaje3d.ts';
import { ModelScene } from './scene3d.ts';

const RECT = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 0, y: 3 }];

function projeto(direcaoArmadura?: { modo: 'angulo'; graus: number }): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac15', levelId: 'lv_0', boundary: RECT, ...(direcaoArmadura ? { direcaoArmadura } : {}) }) });
  return s.project;
}

const posicoes = (camada: THREE.Object3D): number[] => {
  let out: number[] = [];
  camada.traverse((o) => {
    const l = o as THREE.LineSegments;
    if (l.isLineSegments) out = Array.from((l.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array);
  });
  return out;
};

describe('seta da direção da armadura no 3D', () => {
  it('centro, comprimento e direção resolvida no topo da laje', () => {
    const p = projeto({ modo: 'angulo', graus: 90 });
    const raiz = new THREE.Group();
    const setas = new SetasDirecaoLaje3d(raiz);
    setas.atualizar(p, ['s'], '#1d6fe0');
    expect(setas.quantidade()).toBe(1);
    expect(centroDaLaje(RECT)).toEqual({ x: 3, y: 1.5 });
    const len = comprimentoSetaDirecaoLaje(RECT);
    expect(len).toBeCloseTo(Math.hypot(6, 3) / 4, 9);
    const pos = posicoes(setas.camada);
    // Primeiro segmento: haste centrada em (3, 1,5), no sentido Y, na cota do topo + epsilon.
    expect(pos[0]).toBeCloseTo(3, 9);
    expect(pos[1]).toBeCloseTo(1.5 - len / 2, 5);
    expect(pos[2]).toBeCloseTo(0.02, 9);
    expect(pos[3]).toBeCloseTo(3, 9);
    expect(pos[4]).toBeCloseTo(1.5 + len / 2, 5);
    expect(pos.length).toBe(18);
    // mesma seleção/posição/direção: não refaz a geometria.
    const geo = (setas.camada.children[0] as THREE.LineSegments).geometry;
    setas.atualizar(p, ['s'], '#1d6fe0');
    expect((setas.camada.children[0] as THREE.LineSegments).geometry).toBe(geo);
    setas.atualizar(p, [], '#1d6fe0');
    expect(setas.quantidade()).toBe(0);
    expect(setas.camada.children).toHaveLength(0);
  });

  it('a cena 3D atualiza a seta na seleção e a apaga ao desselecionar; a direção muda a seta sem refazer o modelo', () => {
    const p = projeto();
    const ms = new ModelScene({ instanciar: false });
    ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
    ms.highlight(['s'], null);
    const camada = ms.scene.children.find((c) => c.userData.setaDirecaoLaje === true)!;
    expect(camada).toBeDefined();
    const antes = posicoes(camada);
    expect(antes[3]).toBeGreaterThan(antes[0]!);
    ms.highlight([], null);
    expect(posicoes(camada)).toEqual([]);
    const p90 = projeto({ modo: 'angulo', graus: 90 });
    ms.update(p90, p90.levels.map((l) => resolveLevel(p90, l.id)), { edges: false, shadows: false, dark: false });
    ms.highlight(['s'], null);
    const depois = posicoes(camada);
    expect(Math.abs(depois[3]! - depois[0]!)).toBeLessThan(1e-6);
    expect(Math.abs(depois[4]! - depois[1]!)).toBeGreaterThan(0.5);
  });
});
