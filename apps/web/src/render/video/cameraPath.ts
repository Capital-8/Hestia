import type { SceneCamera } from '@hestia/plugin-api';
import {
  duracaoTotalKeyframes,
  interpolarCameraEmTempo,
  type KeyframeVideo,
  type Vec3,
} from './interpolacao.ts';

export interface PontoProjetado {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

export interface AmostraCaminhoCamera {
  point: Vec3;
  lookAt: Vec3;
  timeS: number;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3, fallback: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  return len > 1e-6 ? scale(v, 1 / len) : fallback;
}

function cameraBasis(camera: Pick<SceneCamera, 'position' | 'target' | 'up'>): {
  forward: Vec3;
  right: Vec3;
  trueUp: Vec3;
} {
  const forward = normalize(sub(camera.target, camera.position), { x: 0, y: 1, z: 0 });
  const right = normalize(cross(forward, camera.up), { x: 1, y: 0, z: 0 });
  const trueUp = normalize(cross(right, forward), { x: 0, y: 0, z: 1 });
  return { forward, right, trueUp };
}

/** Projeta um ponto 3D do mundo na tela do palco em coordenadas em pixels `(width × height)`. */
export function projetarPonto3D(
  point: Vec3,
  camera: Pick<SceneCamera, 'position' | 'target' | 'up' | 'fovY'>,
  width: number,
  height: number,
): PontoProjetado {
  if (width <= 0 || height <= 0 || camera.fovY <= 0) {
    return { x: 0, y: 0, depth: -1, visible: false };
  }
  const { forward, right, trueUp } = cameraBasis(camera);
  const rel = sub(point, camera.position);
  const depth = dot(rel, forward);
  if (depth <= 0.05) {
    return { x: 0, y: 0, depth, visible: false };
  }
  const fy = 1 / Math.tan(camera.fovY * 0.5);
  const aspect = width / height;
  const fx = fy / Math.max(0.1, aspect);
  const ndcX = (dot(rel, right) * fx) / depth;
  const ndcY = (dot(rel, trueUp) * fy) / depth;
  return {
    x: (ndcX * 0.5 + 0.5) * width,
    y: (0.5 - ndcY * 0.5) * height,
    depth,
    visible: Number.isFinite(ndcX) && Number.isFinite(ndcY),
  };
}

/** Amostra a trajetória real de câmera da linha do tempo para desenho no palco 3D. */
export function amostrarCurvaCamera3D(
  keyframes: readonly KeyframeVideo[],
  passosPorTrecho = 16,
): AmostraCaminhoCamera[] {
  if (keyframes.length < 2) return [];
  const total = duracaoTotalKeyframes(keyframes);
  if (total <= 0) return [];
  const steps = Math.max(2, (keyframes.length - 1) * Math.max(2, passosPorTrecho));
  const out: AmostraCaminhoCamera[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const timeS = (i / steps) * total;
    const sample = interpolarCameraEmTempo(keyframes, timeS);
    if (!sample) continue;
    out.push({
      point: sample.camera.position,
      lookAt: sample.camera.target,
      timeS,
    });
  }
  return out;
}

/** Move um ponto 3D no plano paralelo à tela da câmera atual usando delta de mouse em pixels. */
export function deslocarPontoNoPlanoDaCamera(
  ponto: Vec3,
  deltaPxX: number,
  deltaPxY: number,
  camera: Pick<SceneCamera, 'position' | 'target' | 'up' | 'fovY'>,
  width: number,
  height: number,
): Vec3 {
  if (width <= 0 || height <= 0 || camera.fovY <= 0) return { ...ponto };
  const { forward, right, trueUp } = cameraBasis(camera);
  const depth = Math.max(0.5, dot(sub(ponto, camera.position), forward));
  const frustumHeight = 2 * depth * Math.tan(camera.fovY * 0.5);
  const metersPerPixel = frustumHeight / height;
  const dx = deltaPxX * metersPerPixel;
  const dy = -deltaPxY * metersPerPixel;
  return add(ponto, add(scale(right, dx), scale(trueUp, dy)));
}
