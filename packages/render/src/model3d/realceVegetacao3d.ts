import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { HighlightStyle } from './highlight3d.ts';
import { donosDasInstancias } from './pickVegetacao3d.ts';

/**
 * Realce de seleção e do cursor na vegetação 3D: repete, na camada de realce, só as instâncias dos donos escolhidos, com
 * o material da espécie aceso na cor de seleção (o recorte das folhas continua). A geometria é a mesma da malha original.
 */
export class RealceDaVegetacao {
  private slots = new Map<string, THREE.InstancedMesh[]>();

  definir(raiz: THREE.Object3D, camada: THREE.Object3D, slot: string, ids: readonly Id[], style: HighlightStyle): void {
    this.soltar(slot);
    if (!ids.length) return;
    const escolhidos = new Set(ids);
    const origens: Array<{ mesh: THREE.InstancedMesh; indices: number[] }> = [];
    raiz.updateMatrixWorld(true);
    raiz.traverse((o) => {
      const donos = donosDasInstancias(o);
      if (!donos) return;
      const indices: number[] = [];
      donos.forEach((id, i) => {
        if (escolhidos.has(id)) indices.push(i);
      });
      if (indices.length) origens.push({ mesh: o as THREE.InstancedMesh, indices });
    });
    const m4 = new THREE.Matrix4();
    const copias = origens.map(({ mesh, indices }) => {
      const acender = (m: THREE.Material): THREE.Material => {
        const c = m.clone() as THREE.MeshLambertMaterial;
        c.color.set('#ffffff');
        c.emissive.set(style.color);
        c.emissiveIntensity = Math.min(1, 0.25 + style.fill * 1.5);
        c.polygonOffset = true;
        c.polygonOffsetFactor = -2;
        c.polygonOffsetUnits = -2;
        return c;
      };
      const material = Array.isArray(mesh.material) ? mesh.material.map(acender) : acender(mesh.material);
      const copia = new THREE.InstancedMesh(mesh.geometry, material, indices.length);
      indices.forEach((i, n) => {
        mesh.getMatrixAt(i, m4);
        copia.setMatrixAt(n, m4);
      });
      copia.applyMatrix4(mesh.matrixWorld);
      copia.name = `realce:${mesh.name}`;
      copia.frustumCulled = false;
      copia.userData = { naoRender: true, semPick: true };
      camada.add(copia);
      return copia;
    });
    this.slots.set(slot, copias);
  }

  soltar(slot: string): void {
    for (const m of this.slots.get(slot) ?? []) {
      m.removeFromParent();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      m.dispose();
    }
    this.slots.delete(slot);
  }
}
