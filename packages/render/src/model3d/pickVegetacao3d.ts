import * as THREE from 'three';
import { recortarRaio } from '../caixaCorte/pick.ts';
import type { Id } from '@hestia/model';
import type { ElementHit } from './pick3d.ts';
import { buildBlocosBvh, raycastBlocosBvh, type BlocosBvh } from './triBvhBlocos.ts';

/**
 * Clique na vegetação 3D. As malhas são instanciadas (uma geometria por espécie) e não têm faixas por elemento: o dono
 * de cada instância vem em `userData.instanciaIds`. O raio passa pela esfera de cada instância e, perto dela, pelos
 * triângulos reais (BVH da geometria da espécie, montado uma vez).
 */

export function donosDasInstancias(o: THREE.Object3D): readonly Id[] | null {
  return (o as THREE.InstancedMesh).isInstancedMesh ? ((o.userData.instanciaIds as readonly Id[] | undefined) ?? null) : null;
}

export interface AcertoVegetacao {
  id: Id;
  point: { x: number; y: number; z: number };
  distance: number;
}

const bvhs = new WeakMap<THREE.BufferGeometry, BlocosBvh>();
const instancia = new THREE.Matrix4();
const mundo = new THREE.Matrix4();
const inverso = new THREE.Matrix4();
const local = new THREE.Ray();
const esfera = new THREE.Sphere();

function visivel(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Planta, espalhamento ou trepadeira mais próximo sobre o raio (em coordenadas do mundo), ou `null`. */
export function pickVegetacao3d(root: THREE.Object3D, ray: THREE.Ray): AcertoVegetacao | null {
  let best: AcertoVegetacao | null = null;
  root.traverse((o) => {
    const donos = donosDasInstancias(o);
    const mesh = o as THREE.InstancedMesh;
    if (!donos || !mesh.geometry.index || !visivel(mesh)) return;
    const geo = mesh.geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, instancia);
      mundo.multiplyMatrices(mesh.matrixWorld, instancia);
      esfera.copy(geo.boundingSphere!).applyMatrix4(mundo);
      if (!ray.intersectsSphere(esfera)) continue;
      // A esfera inteira fica atrás do melhor acerto: não há o que procurar nela.
      if (best && ray.origin.distanceTo(esfera.center) - esfera.radius > best.distance) continue;
      let bvh = bvhs.get(geo);
      if (!bvh) {
        bvh = buildBlocosBvh(geo.getAttribute('position').array as Float32Array, geo.index!.array as Uint16Array | Uint32Array);
        bvhs.set(geo, bvh);
      }
      local.copy(ray).applyMatrix4(inverso.copy(mundo).invert());
      const hit = raycastBlocosBvh(bvh, local, Infinity, THREE.DoubleSide);
      if (!hit) continue;
      const point = hit.point.applyMatrix4(mundo);
      const distance = ray.origin.distanceTo(point);
      if (!best || distance < best.distance) best = { id: donos[i]!, point: { x: point.x, y: point.y, z: point.z }, distance };
    }
  });
  return best;
}

const raio = new THREE.Raycaster();

/** O mais próximo entre o acerto da construção e a vegetação sob o cursor. */
export function comVegetacao(hit: ElementHit | null, root: THREE.Object3D, camera: THREE.Camera, ndc: { x: number; y: number }): ElementHit | null {
  raio.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const corte = recortarRaio(root, raio.ray);
  const veg = corte ? pickVegetacao3d(root, raio.ray) : null;
  if (!corte || !veg || !corte.visivel(veg.point)) return hit;
  if (hit && raio.ray.origin.distanceTo(new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z)) <= veg.distance) return hit;
  return { id: veg.id, point: veg.point, kind: 'vegetacao' };
}
