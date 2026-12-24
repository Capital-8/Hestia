import * as THREE from 'three';
import { cameraDaVista3D, sheetView3DCameraIssue, type Project, type SheetViewport } from '@hestia/model';
import type { ParamsVista3dWasm } from '@hestia/geom';
import { aplicarCameraNaOrbita, OrbitCamera } from '../../model3d/orbit.ts';

/** Câmera da vista: o retrato salvo (ponto de vista ou cópia embutida) ou o enquadramento padrão do modelo. */
export function cameraDe(p: Project, vp: SheetViewport, box: THREE.Box3): OrbitCamera {
  const orb = new OrbitCamera();
  orb.sceneRadius = box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() / 2;
  const salva = vp.view.kind === '3d' ? cameraDaVista3D(p, vp.view) : null;
  if (salva && sheetView3DCameraIssue(salva) === null) aplicarCameraNaOrbita(orb, salva);
  else {
    orb.fit(box);
    orb.setOrtho(false);
  }
  // A proporção do quadro recorta a vista: é o "crop region" da prancha. A orientação, o alvo e a distância não mudam.
  orb.setAspect(vp.size.w, vp.size.h);
  orb.apply();
  return orb;
}

/**
 * Ajusta o enquadramento 3D à caixa da vista sem mudar direção, alvo nem projeção: se a caixa do modelo não cabe no
 * quadro, afasta a câmera até as oito esquinas ficarem dentro com folga. Assim a prancha mostra o desenho inteiro em
 * vez de recortá-lo na borda (o quadro da vista continua sendo a região de recorte).
 */
export function enquadrarNoQuadro(orb: OrbitCamera, box: THREE.Box3, folga = 0.92): void {
  if (box.isEmpty()) return;
  // O enquadramento é medido em proporção canônica (1:1): a mudança de proporção do quadro recalcula a projeção
  // horizontal sem mudar o tamanho em mm do desenho, então o mesmo modelo tem sempre a mesma forma projetada.
  const aspect = orb.aspectAtual;
  const alturaPx = orb.alturaVistaPx;
  orb.setAspect(alturaPx, alturaPx);
  const { min, max } = box;
  const cantos = [
    [min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [max.x, max.y, min.z],
    [min.x, min.y, max.z], [max.x, min.y, max.z], [min.x, max.y, max.z], [max.x, max.y, max.z],
  ] as const;
  const q = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  /** Maior |NDC| das esquinas, ou Infinity se alguma fica atrás da câmera. */
  const medir = (): number => {
    orb.apply();
    const cam = orb.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let maior = 0;
    for (const c of cantos) {
      q.set(c[0], c[1], c[2]).applyMatrix4(cam.matrixWorldInverse);
      if (q.z >= -1e-6) return Infinity;
      ndc.set(c[0], c[1], c[2]).project(cam);
      maior = Math.max(maior, Math.abs(ndc.x), Math.abs(ndc.y));
    }
    return maior;
  };
  // Ajusta a distância para o desenho preencher o quadro (nem recortado, nem minúsculo): busca binária no intervalo.
  let lo = 0.5;
  let hi = 600;
  const d0 = orb.distance;
  if (medir() <= folga) {
    hi = d0;
    lo = 0.5;
  } else {
    lo = d0;
    hi = 600;
  }
  if (medir() > folga) {
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      orb.distance = mid;
      if (medir() <= folga) hi = mid;
      else lo = mid;
    }
    orb.distance = hi;
  } else {
    // Cabe com folga: aproxima até a maior distância que ainda cabe.
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      orb.distance = mid;
      if (medir() <= folga) hi = mid;
      else lo = mid;
    }
    orb.distance = hi;
  }
  orb.setAspect(aspect * alturaPx, alturaPx);
  orb.apply();
}

/** Calcula os parâmetros planos da câmera/viewport para o kernel Rust. */
export function parametrosDaCameraVista3d(p: Project, vp: SheetViewport, box: THREE.Box3): ParamsVista3dWasm {
  const orb = cameraDe(p, vp, box);
  // Mesmo enquadramento do caminho TS: sem isto o kernel recortaria a vista que o TS mostra inteira.
  enquadrarNoQuadro(orb, box);
  const camera = orb.camera;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const perspectiva = camera instanceof THREE.PerspectiveCamera;
  const diag = box.getSize(new THREE.Vector3()).length();
  const dirCamera = new THREE.Vector3();
  camera.getWorldDirection(dirCamera);
  const dirParaCamera = dirCamera.clone().negate();
  return {
    viewProj: viewProj.elements,
    view: camera.matrixWorldInverse.elements,
    camPos: [camera.position.x, camera.position.y, camera.position.z],
    dirParaCam: [dirParaCamera.x, dirParaCamera.y, dirParaCamera.z],
    perspectiva,
    epsPerto: camera.near * 1.02,
    bias: Math.max(0.002, diag * 1e-5),
    raioMax: diag * 3 + 10,
    vpX: vp.at.x,
    vpY: vp.at.y,
    vpW: vp.size.w,
    vpH: vp.size.h,
  };
}

/** Ponto do mundo em mm de papel (y para cima no papel). */
export function paraPapel(
  p: THREE.Vector3,
  viewProj: THREE.Matrix4,
  vp: SheetViewport,
  clip: THREE.Vector4,
  out: { x: number; y: number },
): void {
  clip.set(p.x, p.y, p.z, 1).applyMatrix4(viewProj);
  const inv = 1 / clip.w;
  out.x = vp.at.x + (clip.x * inv * 0.5 + 0.5) * vp.size.w;
  out.y = vp.at.y + (clip.y * inv * 0.5 + 0.5) * vp.size.h;
}

/** Recorte 2D de um segmento contra o quadro da vista (Liang–Barsky), em mm de papel. */
export function recortaSegmento(
  a: { x: number; y: number },
  b: { x: number; y: number },
  vp: SheetViewport,
): { a: { x: number; y: number }; b: { x: number; y: number } } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - vp.at.x, vp.at.x + vp.size.w - a.x, a.y - vp.at.y, vp.at.y + vp.size.h - a.y];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return null;
      continue;
    }
    const r = q[i]! / p[i]!;
    if (p[i]! < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 },
    b: { x: a.x + dx * t1, y: a.y + dy * t1 },
  };
}

/** Calcula os segmentos visíveis planos `[x0, y0, x1, y1, ...]` a partir de uma cena preparada (Wasm ou TS). */
