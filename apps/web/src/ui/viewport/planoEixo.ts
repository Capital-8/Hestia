import * as THREE from 'three';

const RAIO_GIZMO = new THREE.Raycaster();
const PLANO_GIZMO = new THREE.Plane();
const NORMAL_GIZMO = new THREE.Vector3();
const EIXO_GIZMO = new THREE.Vector3();
const CAM_GIZMO = new THREE.Vector3();
const LATERAL_GIZMO = new THREE.Vector3();
const REF_GIZMO = new THREE.Vector3();
const HIT_GIZMO = new THREE.Vector3();

/** Plano ótimo que contém `eixo` e encara a câmera: funciona em qualquer ângulo de visão sem disparar ao horizonte. */
export function pontoNoMelhorPlanoDoEixo(
  camera: THREE.Camera,
  ndc: { x: number; y: number },
  referencia: { x: number; y: number; z: number },
  eixo: { x: number; y: number; z: number },
): { x: number; y: number; z: number } | null {
  EIXO_GIZMO.set(eixo.x, eixo.y, eixo.z).normalize();
  CAM_GIZMO.set(camera.position.x - referencia.x, camera.position.y - referencia.y, camera.position.z - referencia.z);
  LATERAL_GIZMO.crossVectors(CAM_GIZMO, EIXO_GIZMO);
  if (LATERAL_GIZMO.lengthSq() < 1e-9) return null;
  NORMAL_GIZMO.crossVectors(EIXO_GIZMO, LATERAL_GIZMO).normalize();
  REF_GIZMO.set(referencia.x, referencia.y, referencia.z);
  PLANO_GIZMO.setFromNormalAndCoplanarPoint(NORMAL_GIZMO, REF_GIZMO);
  RAIO_GIZMO.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  if (!RAIO_GIZMO.ray.intersectPlane(PLANO_GIZMO, HIT_GIZMO)) return null;
  return { x: HIT_GIZMO.x, y: HIT_GIZMO.y, z: HIT_GIZMO.z };
}
