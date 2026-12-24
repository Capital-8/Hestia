import * as THREE from 'three';
import { type Project, type SheetViewport } from '@hestia/model';
import { linhasOcultasVista3dWasm } from '@hestia/geom';
import { raycastTriBvh } from '../../model3d/triBvh.ts';
import type { VetoresDaCena } from '../../model3d/scene3d.ts';
import { emptyParts, type ViewportParts } from '../types.ts';
import {
  liberarCenaVetorial,
  prepararCenaVetorial,
  segmentosParaParts,
  PASSO_MM,
  type CenaVetorial,
} from './cena.ts';
import { cameraDe, enquadrarNoQuadro, paraPapel, parametrosDaCameraVista3d, recortaSegmento } from './quadro.ts';

export function segmentosDeCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): Float32Array {
  if (cena.wasmHandle !== 0) {
    const res = linhasOcultasVista3dWasm(cena.wasmHandle, parametrosDaCameraVista3d(p, vp, cena.box));
    if (res !== null) return res;
  }
  if (!cena.bvh) return new Float32Array(0);
  const bvh = cena.bvh;
  const orb = cameraDe(p, vp, cena.box);
  enquadrarNoQuadro(orb, cena.box);
  const camera = orb.camera;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

  const perspectiva = camera instanceof THREE.PerspectiveCamera;
  const epsPerto = camera.near * 1.02;
  const view = camera.matrixWorldInverse;
  const diag = cena.box.getSize(new THREE.Vector3()).length();
  const bias = Math.max(0.002, diag * 1e-5);
  const raioMax = diag * 3 + 10;

  const dirCamera = new THREE.Vector3();
  camera.getWorldDirection(dirCamera);
  const dirParaCamera = dirCamera.clone().negate();
  const camPos = camera.position.clone();
  const raio = new THREE.Ray();
  const dir = new THREE.Vector3();

  const visivel3D = (pt: THREE.Vector3): boolean => {
    if (perspectiva) {
      dir.copy(camPos).sub(pt);
      const dist = dir.length();
      if (dist <= bias * 2) return false;
      dir.multiplyScalar(1 / dist);
      raio.origin.copy(pt).addScaledVector(dir, bias);
      raio.direction.copy(dir);
      return raycastTriBvh(bvh, raio, Math.max(0, dist - 2 * bias), THREE.DoubleSide) === null;
    }
    raio.origin.copy(pt).addScaledVector(dirParaCamera, bias);
    raio.direction.copy(dirParaCamera);
    return raycastTriBvh(bvh, raio, raioMax, THREE.DoubleSide) === null;
  };

  const out: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const q = new THREE.Vector3();
  const clip4 = new THREE.Vector4();
  const pa = { x: 0, y: 0 };
  const pb = { x: 0, y: 0 };
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 0, y: 0 };
  const vv = new THREE.Vector3();

  const edges = cena.edges;
  for (let i = 0; i + 5 < edges.length; i += 6) {
    a.set(edges[i]!, edges[i + 1]!, edges[i + 2]!);
    b.set(edges[i + 3]!, edges[i + 4]!, edges[i + 5]!);
    vv.copy(a).applyMatrix4(view);
    const da = -vv.z;
    vv.copy(b).applyMatrix4(view);
    const db = -vv.z;
    if (da < epsPerto && db < epsPerto) continue;
    if (da < epsPerto) a.lerp(b, (epsPerto - da) / (db - da));
    else if (db < epsPerto) b.lerp(a, 1 - (epsPerto - da) / (db - da));
    paraPapel(a, viewProj, vp, clip4, pa);
    paraPapel(b, viewProj, vp, clip4, pb);
    if (!Number.isFinite(pa.x) || !Number.isFinite(pb.x)) continue;
    const clip = recortaSegmento(pa, pb, vp);
    if (!clip) continue;

    const comprimentoMm = Math.hypot(clip.b.x - clip.a.x, clip.b.y - clip.a.y);
    if (comprimentoMm < 0.05) continue;
    const visivelEm = (t: number): boolean => {
      q.lerpVectors(a, b, t);
      return visivel3D(q);
    };
    const emitir = (r0: { x: number; y: number }, r1: { x: number; y: number }): void => {
      if (Math.hypot(r1.x - r0.x, r1.y - r0.y) > 0.01) out.push(r0.x, r0.y, r1.x, r1.y);
    };

    const passos = comprimentoMm > 15 ? 4 : 2;
    let todas = true;
    let nenhuma = true;
    for (let k = 0; k <= passos; k++) {
      const v = visivelEm(k / passos);
      if (v) nenhuma = false;
      else todas = false;
    }
    if (nenhuma) continue;
    if (todas) {
      emitir(clip.a, clip.b);
      continue;
    }

    const n = Math.max(1, Math.min(2048, Math.ceil(comprimentoMm / PASSO_MM)));
    const vis: boolean[] = [];
    for (let k = 0; k <= n; k++) vis.push(visivelEm(k / n));
    let k = 0;
    while (k <= n) {
      if (!vis[k]) {
        k++;
        continue;
      }
      let fim = k;
      while (fim + 1 <= n) {
        if (vis[fim + 1]) fim++;
        else if (fim + 2 <= n && vis[fim + 2]) fim += 2;
        else break;
      }
      q.lerpVectors(a, b, k / n);
      paraPapel(q, viewProj, vp, clip4, p0);
      q.lerpVectors(a, b, fim / n);
      paraPapel(q, viewProj, vp, clip4, p1);
      const rc = recortaSegmento(p0, p1, vp);
      if (rc) emitir(rc.a, rc.b);
      k = fim + 1;
    }
  }
  return Float32Array.from(out);
}

/** Calcula os segmentos a partir de vetores brutos (útil no worker e nos testes de paridade). */
export function vista3dPartsDeVetores(vetores: VetoresDaCena, p: Project, vp: SheetViewport, forcarTs = false): ViewportParts {
  const cena = prepararCenaVetorial(vetores, forcarTs);
  if (!cena) return emptyParts();
  try {
    return segmentosParaParts(segmentosDeCenaVista3d(cena, p, vp));
  } finally {
    liberarCenaVetorial(cena);
  }
}

