import * as THREE from 'three';
import { cameraDaVista3D, sheetView3DCameraIssue, type Project, type SheetViewport } from '@hestia/model';
import type { ParamsVista3dWasm } from '@hestia/geom';
import { aplicarCameraNaOrbita, OrbitCamera } from '../model3d/orbit.ts';
import type { CenaVetorial } from './vista3d.ts';

/* Câmera e projeção da vista 3D na prancha: enquadramento no quadro, ponto do mundo em papel, recorte e silhuetas. */

/** Arestas de silhueta (vistas de `olho`): a louça curva não tem aresta viva no contorno, só a virada da face. */
export function silhuetas(posicoes: Float32Array, olho: THREE.Vector3, direcao: THREE.Vector3 | null): Float32Array {
  const vertices = new Map<string, number>();
  const arestas = new Map<string, { a: number; b: number; lado: number; vira: boolean }>();
  const out: number[] = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const n = new THREE.Vector3();
  const visao = new THREE.Vector3();
  const idDe = (i: number): number => {
    const chave = `${Math.round(posicoes[i]! * 1e4)},${Math.round(posicoes[i + 1]! * 1e4)},${Math.round(posicoes[i + 2]! * 1e4)}`;
    let id = vertices.get(chave);
    if (id === undefined) vertices.set(chave, (id = i));
    return id;
  };
  for (let i = 0; i + 8 < posicoes.length; i += 9) {
    va.fromArray(posicoes, i);
    vb.fromArray(posicoes, i + 3);
    vc.fromArray(posicoes, i + 6);
    n.subVectors(vb, va).cross(visao.subVectors(vc, va));
    if (n.lengthSq() < 1e-16) continue;
    visao.copy(direcao ?? olho);
    if (!direcao) visao.sub(va);
    const lado = Math.sign(n.dot(visao)) || 1;
    const ids = [idDe(i), idDe(i + 3), idDe(i + 6)];
    for (let k = 0; k < 3; k++) {
      const a = ids[k]!;
      const b = ids[(k + 1) % 3]!;
      const chave = a < b ? `${a}:${b}` : `${b}:${a}`;
      const e = arestas.get(chave);
      if (!e) arestas.set(chave, { a, b, lado, vira: false });
      else if (e.lado !== lado) e.vira = true;
    }
  }
  for (const e of arestas.values()) {
    if (!e.vira) continue;
    out.push(posicoes[e.a]!, posicoes[e.a + 1]!, posicoes[e.a + 2]!, posicoes[e.b]!, posicoes[e.b + 1]!, posicoes[e.b + 2]!);
  }
  return new Float32Array(out);
}

/** Câmera da vista: o retrato salvo (ponto de vista ou cópia embutida) ou o enquadramento padrão da edificação. */
export function cameraDe(p: Project, vp: SheetViewport, box: THREE.Box3, boxEnquadramento: THREE.Box3 = box): OrbitCamera {
  const orb = new OrbitCamera();
  orb.sceneRadius = box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() / 2;
  const salva = vp.view.kind === '3d' ? cameraDaVista3D(p, vp.view) : null;
  if (salva && sheetView3DCameraIssue(salva) === null) aplicarCameraNaOrbita(orb, salva);
  else {
    orb.fit(boxEnquadramento);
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
  const { min, max } = box;
  const cantos = [
    [min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [max.x, max.y, min.z],
    [min.x, min.y, max.z], [max.x, min.y, max.z], [min.x, max.y, max.z], [max.x, max.y, max.z],
  ] as const;
  const q = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  for (let iter = 0; iter < 8; iter++) {
    orb.apply();
    const cam = orb.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let maior = 0;
    let atras = false;
    for (const c of cantos) {
      q.set(c[0], c[1], c[2]).applyMatrix4(cam.matrixWorldInverse);
      if (q.z >= -1e-6) {
        atras = true;
        break;
      }
      ndc.set(c[0], c[1], c[2]).project(cam);
      maior = Math.max(maior, Math.abs(ndc.x), Math.abs(ndc.y));
    }
    if (!atras && maior <= folga + 1e-6) return;
    const fator = atras ? 1.5 : Math.max(1.02, maior / folga);
    orb.distance = Math.min(600, orb.distance * fator);
    if (orb.distance >= 600) {
      orb.apply();
      return;
    }
  }
}

/**
 * Câmera da vista pronta para o papel. O isométrico das instalações sem câmera salva é ortogonal e enquadra os próprios
 * pontos (tubos e peças) para o desenho ocupar o quadro; as demais vistas só se afastam até a caixa caber.
 */
export function cameraDoQuadro(p: Project, vp: SheetViewport, cena: CenaVetorial): OrbitCamera {
  const orb = cameraDe(p, vp, cena.box, cena.boxEnquadramento);
  if (!cena.eixos || (vp.view.kind === '3d' && cameraDaVista3D(p, vp.view))) {
    enquadrarNoQuadro(orb, cena.boxEnquadramento);
    return orb;
  }
  orb.setOrtho(true);
  const q = new THREE.Vector3();
  for (let passo = 0; passo < 3; passo++) {
    orb.apply();
    const cam = orb.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const incluir = (xyz: ArrayLike<number>, i: number): void => {
      q.fromArray(xyz, i).project(cam);
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      y0 = Math.min(y0, q.y);
      y1 = Math.max(y1, q.y);
    };
    for (const e of cena.eixos) {
      incluir(e.a, 0);
      incluir(e.b, 0);
    }
    for (let i = 0; i + 2 < cena.trianglePositions.length; i += 3) incluir(cena.trianglePositions, i);
    if (!(x1 > x0 || y1 > y0)) break;
    const meiaAltura = orb.distance * Math.tan(THREE.MathUtils.degToRad(orb.perspective.fov / 2));
    const direita = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const cima = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    orb.target
      .addScaledVector(direita, ((x0 + x1) / 2) * meiaAltura * (vp.size.w / vp.size.h))
      .addScaledVector(cima, ((y0 + y1) / 2) * meiaAltura);
    orb.distance *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) / 0.9;
  }
  orb.apply();
  return orb;
}

/** Calcula os parâmetros planos da câmera/viewport para o kernel Rust. */
export function parametrosDaCameraVista3d(p: Project, vp: SheetViewport, box: THREE.Box3, boxEnquadramento: THREE.Box3 = box): ParamsVista3dWasm {
  const orb = cameraDe(p, vp, box, boxEnquadramento);
  // Mesmo enquadramento do caminho TS: sem isto o kernel recortaria a vista que o TS mostra inteira.
  enquadrarNoQuadro(orb, boxEnquadramento);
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
