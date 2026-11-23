/**
 * Contrato entre a cena 3D e o exportador de cena do render nativo (`apps/web/src/plugins/sceneExport.ts`, W9): o que as
 * malhas levam em `userData` para o render receber o material por grupo e a geometria real da cortina.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveLevel, type MalhaCortinaProjeto } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeFloor, makeWall, view3dOf, type Opening } from '@hestia/model';
import { montarGrupoCortina } from './cortinaGrupo3d.ts';
import { Materiais3D } from './materiais3d.ts';
import { ModelScene } from './scene3d.ts';

function caixa(): { vertices: Float32Array; indices: Uint32Array } {
  const g = new THREE.BoxGeometry(1, 1, 1);
  return { vertices: Float32Array.from(g.getAttribute('position').array), indices: Uint32Array.from(g.index!.array) };
}

const m12 = (sx: number, sy: number, sz: number, tx: number, ty: number, tz: number): number[] => [sx, 0, 0, tx, 0, sy, 0, ty, 0, 0, sz, tz];

describe('exportação de cena: o que a cena 3D marca nas malhas', () => {
  it('cortina: InstancedMesh leva donos (cortina de cada instância) e materialId; avulsa leva donoCortina e materialId', () => {
    const c = caixa();
    const malha: MalhaCortinaProjeto = {
      protos: new Map([[1, { proto: 1, papel: 0, tipoId: null, ...c }]]),
      instancias: [{ wallId: 'a', proto: 1, papel: 0, materialId: 'mat_aluminio', transparente: false, matrizes: Float32Array.from([...m12(0.05, 0.1, 3, 0, 0, 0), ...m12(0.05, 0.1, 3, 2, 0, 0)]), n: 2 }],
      grupos: [{ wallId: 'b', papel: 0, materialId: 'mat_vidro', transparente: true, vertices: c.vertices, indices: c.indices }],
    };
    const g = montarGrupoCortina(createEmptyProject(), malha, new Set(['a', 'b']), {
      view: view3dOf({}),
      edges: false,
      shadows: false,
      anguloAresta: 30,
      mats: new Materiais3D(),
      material: () => undefined,
      visivel: () => true,
      revelado: () => false,
      materialReveal: () => new THREE.MeshBasicMaterial(),
    })!;
    const malhas: THREE.Mesh[] = [];
    g.grupo.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) malhas.push(o as THREE.Mesh);
    });
    const inst = malhas.find((m) => (m as THREE.InstancedMesh).isInstancedMesh)!;
    expect(inst.userData.donos).toEqual(['a', 'a']);
    expect(inst.userData.materialId).toBe('mat_aluminio');
    const avulsa = malhas.find((m) => m.userData.avulsa)!;
    expect(avulsa.userData.donoCortina).toBe('b');
    expect(avulsa.userData.materialId).toBe('mat_vidro');
    // a caixa de picking continua marcada `semRealce` (o exportador a ignora e usa a geometria acima)
    expect(g.picks).toHaveLength(1);
    expect(g.picks[0]!.semRealce).toBe(true);
  });

  it('caminho de geometria (instanciar: false): toda malha de parede/piso/esquadria leva o materialId do grupo', () => {
    const s = new ProjectStore(createEmptyProject());
    const pts = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
    for (const [id, i, j] of [['a', 0, 1], ['b', 1, 2], ['c', 2, 3], ['d', 3, 0]] as const) s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[j]! }) });
    const porta: Opening = { id: 'd1', kind: 'door', typeId: 'ot_p80', hostId: 'a', offset: 1, flipHand: false, flipFacing: false, sillOverride: null, mark: '' };
    s.exec({ type: 'addOpening', opening: porta });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_ceram', levelId: 'lv_0', boundary: pts }) });
    const ms = new ModelScene({ instanciar: false });
    const p = s.project;
    ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
    const marcas: string[] = [];
    ms.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.ranges && !m.userData.semRealce) marcas.push(`${m.userData.kind}:${String(m.userData.materialId)}`);
    });
    // paredes (3 camadas), piso (3 camadas) e porta (madeira, aço): todas com o id do material do grupo
    expect(marcas.sort()).toEqual(['door:mat_aco', 'door:mat_madeira', 'floor:mat_argamassa', 'floor:mat_ceramica', 'floor:mat_concreto', 'wall:mat_bloco14', 'wall:mat_reboco', 'wall:mat_tinta']);
  });
});
