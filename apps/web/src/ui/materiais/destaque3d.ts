import * as THREE from 'three';
import { baseMaterialIdDe } from '@hestia/model';

/**
 * Destaque de material no 3D normal (mesma aparência do overlay do motor de render): verde translúcido pulsando por
 * ~1 s e depois contorno verde enquanto o painel estiver aberto. Não mexe nos materiais nem na geometria: acrescenta
 * malhas-irmãs que compartilham a geometria da malha destacada, então ligar e desligar é instantâneo.
 */

export const DESTAQUE_PULSO_MS = 1000;
const COR = 0x2edc57;
const MARCA = 'destaqueMaterial3d';

export interface AcertoMaterial3d {
  materialId: string;
  elementId: string | null;
  point: { x: number; y: number; z: number };
}

const rc = new THREE.Raycaster();

/** Malha sob o cursor que tem `userData.materialId` (lote por material); devolve material e elemento atingido. */
export function acharMaterialSob(root: THREE.Object3D, camera: THREE.Camera, ndc: { x: number; y: number }): AcertoMaterial3d | null {
  const alvos: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.userData.materialId && m.userData.semPick !== true && m.userData[MARCA] !== true && m.visible) alvos.push(m);
  });
  rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const [hit] = rc.intersectObjects(alvos, false);
  if (!hit) return null;
  const mesh = hit.object as THREE.Mesh;
  const ranges = mesh.userData.ranges as Array<{ id: string; start: number; count: number }> | undefined;
  const at = (hit.faceIndex ?? 0) * 3;
  const range = ranges?.find((r) => at >= r.start && at < r.start + r.count);
  return {
    materialId: baseMaterialIdDe(String(mesh.userData.materialId)),
    elementId: range?.id ?? null,
    point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
  };
}

interface Estado {
  grupo: THREE.Group;
  preenchimento: THREE.MeshBasicMaterial;
  inicio: number;
  raf: number;
}
const estados = new WeakMap<THREE.Object3D, Estado>();

/** Tinta que fica depois do pulso (com a casa inteira na tela, só o contorno some). */
export const DESTAQUE_TINTA_FIXA = 0.2;
const PICO = 0.6;

/** Opacidade do preenchimento no instante `ms` do pulso; depois do pulso fica a tinta fixa. */
export function opacidadeDoPulso(ms: number): number {
  if (ms >= DESTAQUE_PULSO_MS || ms < 0) return DESTAQUE_TINTA_FIXA;
  const t = ms / DESTAQUE_PULSO_MS;
  return DESTAQUE_TINTA_FIXA + (PICO - DESTAQUE_TINTA_FIXA) * (0.5 - 0.5 * Math.cos(Math.PI * 4 * t)) * (1 - t * t * 0.5);
}

export function desligarDestaque3d(root: THREE.Object3D): void {
  const e = estados.get(root);
  if (!e) return;
  cancelAnimationFrame(e.raf);
  root.remove(e.grupo);
  e.grupo.traverse((o) => {
    const m = o as THREE.Mesh | THREE.LineSegments;
    if ((m as THREE.Mesh).isMesh || (m as THREE.LineSegments).isLineSegments) (m.material as THREE.Material).dispose();
    if ((m as THREE.LineSegments).isLineSegments) m.geometry.dispose();
  });
  e.preenchimento.dispose();
  estados.delete(root);
}

/**
 * Liga o destaque em todas as malhas do material `materialId`. `redesenhar` pede quadro novo ao visualizador (o pulso
 * anima por `requestAnimationFrame`). Devolve quantas malhas foram destacadas.
 */
export function ligarDestaque3d(root: THREE.Object3D, materialId: string, redesenhar: () => void): number {
  desligarDestaque3d(root);
  const base = baseMaterialIdDe(materialId);
  const grupo = new THREE.Group();
  grupo.userData[MARCA] = true;
  grupo.userData.semPick = true;
  const preenchimento = new THREE.MeshBasicMaterial({
    color: COR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  const contorno = new THREE.LineBasicMaterial({ color: COR, depthWrite: false, transparent: true, opacity: 0.95 });
  let n = 0;
  root.updateMatrixWorld(true);
  const fontes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.userData.materialId && m.userData[MARCA] !== true && baseMaterialIdDe(String(m.userData.materialId)) === base) fontes.push(m);
  });
  for (const m of fontes) {
    const fill = new THREE.Mesh(m.geometry, preenchimento);
    fill.matrixAutoUpdate = false;
    fill.matrix.copy(m.matrixWorld);
    fill.userData.semPick = true;
    fill.renderOrder = 998;
    grupo.add(fill);
    const linhas = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 35), contorno);
    linhas.matrixAutoUpdate = false;
    linhas.matrix.copy(m.matrixWorld);
    linhas.userData.semPick = true;
    linhas.renderOrder = 999;
    grupo.add(linhas);
    n += 1;
  }
  grupo.matrixAutoUpdate = false;
  root.add(grupo);
  const estado: Estado = { grupo, preenchimento, inicio: performance.now(), raf: 0 };
  estados.set(root, estado);
  const passo = (): void => {
    const ms = performance.now() - estado.inicio;
    preenchimento.opacity = opacidadeDoPulso(ms);
    redesenhar();
    if (ms < DESTAQUE_PULSO_MS) estado.raf = requestAnimationFrame(passo);
  };
  estado.raf = requestAnimationFrame(passo);
  return n;
}
