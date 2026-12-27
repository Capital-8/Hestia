/** Captura de vista para o agente ver o resultado (D5). O host desenha; o contrato só transporta bytes. */

import { ActionError } from './types.ts';

export type CaptureKind = 'plan' | '3d' | 'section' | 'sheet' | 'movel';

/** Lados de onde a captura `movel` (móvel isolado) pode ser tirada. */
export const VISTAS_MOVEL = ['perspectiva', 'frente', 'lado', 'costas', 'baixo'] as const;
export type VistaMovel = (typeof VISTAS_MOVEL)[number];

/** Ponto 3D em metros (mundo do host). */
export interface CaptureVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Câmera explícita da captura 3D (posição, alvo, eixo para cima e campo de visão). Sem ela, a captura usa a câmera viva
 * da vista 3D, como antes. `up` ausente mantém o eixo da câmera viva (no Hestia, +z); `fov` ausente mantém o da viva.
 */
export interface CaptureCamera {
  readonly eye: CaptureVec3;
  readonly target: CaptureVec3;
  readonly up?: CaptureVec3;
  readonly fov?: number;
}

/** Região da planta a enquadrar (metros, mundo): o canto `min` e o canto `max`, ambos exclusivos na borda. */
export interface CaptureBBox {
  readonly min: { readonly x: number; readonly y: number };
  readonly max: { readonly x: number; readonly y: number };
}

export interface CaptureRequest {
  readonly kind: CaptureKind;
  readonly levelId?: string;
  readonly sectionId?: string;
  readonly sheetId?: string;
  readonly width?: number;
  readonly height?: number;
  /** Só a captura `3d` desenha com ela; a planta usa `bbox`. */
  readonly camera?: CaptureCamera;
  /** Só a captura `plan` (planta/área) enquadra a região; outros tipos recusam. */
  readonly bbox?: CaptureBBox;
  /** Só a captura `movel`: a família do projeto e o lado de onde olhar. */
  readonly familiaId?: string;
  readonly vista?: VistaMovel;
}

export interface CaptureResult {
  readonly kind: CaptureKind;
  readonly mime: 'image/png';
  /** PNG em base64 (sem prefixo `data:`). */
  readonly base64: string;
  readonly width: number;
  readonly height: number;
}

export interface CapturePort {
  capture(request: CaptureRequest): Promise<CaptureResult>;
}

export const CAPTURE_LIMITS = {
  minLado: 64,
  maxLado: 4096,
  minFov: 10,
  maxFov: 120,
  /** Extensão máxima de um lado do `bbox`, em metros. */
  maxBBox: 1_000_000,
  padraoPlanta: { width: 1600, height: 1200 },
  padrao3d: { width: 1600, height: 1200 },
  padraoCorte: { width: 1600, height: 1200 },
  padraoPrancha: { width: 2400, height: 1697 },
  padraoMovel: { width: 900, height: 700 },
} as const;

export interface NormalizedCapture {
  readonly kind: CaptureKind;
  readonly width: number;
  readonly height: number;
  readonly levelId?: string;
  readonly sectionId?: string;
  readonly sheetId?: string;
  readonly camera?: CaptureCamera;
  readonly bbox?: CaptureBBox;
  readonly familiaId?: string;
  readonly vista?: VistaMovel;
}

function lado(valor: number | undefined, padrao: number, rotulo: string): number {
  const n = valor ?? padrao;
  if (!Number.isInteger(n) || n < CAPTURE_LIMITS.minLado || n > CAPTURE_LIMITS.maxLado) {
    throw new ActionError('invalid_params', `${rotulo} deve ser inteiro entre ${CAPTURE_LIMITS.minLado} e ${CAPTURE_LIMITS.maxLado}`);
  }
  return n;
}

function numeroFinito(valor: unknown, rotulo: string): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ActionError('invalid_params', `${rotulo} deve ser número finito`);
  }
  return valor;
}

function vetor3(valor: unknown, rotulo: string): CaptureVec3 {
  if (typeof valor !== 'object' || valor === null) {
    throw new ActionError('invalid_params', `${rotulo} deve ser um ponto {x,y,z}`);
  }
  const ponto = valor as { x?: unknown; y?: unknown; z?: unknown };
  return {
    x: numeroFinito(ponto.x, `${rotulo}.x`),
    y: numeroFinito(ponto.y, `${rotulo}.y`),
    z: numeroFinito(ponto.z, `${rotulo}.z`),
  };
}

function normalizarCamera(camera: CaptureCamera): CaptureCamera {
  if (typeof camera !== 'object' || camera === null) {
    throw new ActionError('invalid_params', 'camera deve ser um objeto');
  }
  const eye = vetor3(camera.eye, 'camera.eye');
  const target = vetor3(camera.target, 'camera.target');
  if (eye.x === target.x && eye.y === target.y && eye.z === target.z) {
    throw new ActionError('invalid_params', 'camera.eye e camera.target não podem coincidir');
  }
  const up = camera.up === undefined ? undefined : vetor3(camera.up, 'camera.up');
  const fov =
    camera.fov === undefined
      ? undefined
      : numeroFinito(camera.fov, 'camera.fov');
  if (fov !== undefined && (fov < CAPTURE_LIMITS.minFov || fov > CAPTURE_LIMITS.maxFov)) {
    throw new ActionError('invalid_params', `camera.fov deve estar entre ${CAPTURE_LIMITS.minFov} e ${CAPTURE_LIMITS.maxFov}`);
  }
  return {
    eye,
    target,
    ...(up ? { up } : {}),
    ...(fov !== undefined ? { fov } : {}),
  };
}

function normalizarBBox(bbox: CaptureBBox): CaptureBBox {
  if (typeof bbox !== 'object' || bbox === null) {
    throw new ActionError('invalid_params', 'bbox deve ser um objeto');
  }
  const min = bbox.min;
  const max = bbox.max;
  if (typeof min !== 'object' || min === null || typeof max !== 'object' || max === null) {
    throw new ActionError('invalid_params', 'bbox exige os cantos min e max');
  }
  const minX = numeroFinito(min.x, 'bbox.min.x');
  const minY = numeroFinito(min.y, 'bbox.min.y');
  const maxX = numeroFinito(max.x, 'bbox.max.x');
  const maxY = numeroFinito(max.y, 'bbox.max.y');
  if (!(maxX > minX) || !(maxY > minY)) {
    throw new ActionError('invalid_params', 'bbox exige min < max nos dois eixos');
  }
  if (maxX - minX > CAPTURE_LIMITS.maxBBox || maxY - minY > CAPTURE_LIMITS.maxBBox) {
    throw new ActionError('invalid_params', `bbox não pode passar de ${CAPTURE_LIMITS.maxBBox} m por lado`);
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

/** Normaliza e confere a fonte da vista. O host usa isto antes de desenhar. */
export function normalizeCapture(request: CaptureRequest): NormalizedCapture {
  const padrao =
    request.kind === 'movel'
      ? CAPTURE_LIMITS.padraoMovel
      : request.kind === 'sheet'
      ? CAPTURE_LIMITS.padraoPrancha
      : request.kind === 'section'
        ? CAPTURE_LIMITS.padraoCorte
        : request.kind === '3d'
          ? CAPTURE_LIMITS.padrao3d
          : CAPTURE_LIMITS.padraoPlanta;
  const width = lado(request.width, padrao.width, 'width');
  const height = lado(request.height, padrao.height, 'height');
  if (request.kind === 'plan' && !request.levelId) {
    throw new ActionError('invalid_params', 'captura de planta exige levelId');
  }
  if (request.kind === 'section' && !request.sectionId) {
    throw new ActionError('invalid_params', 'captura de corte exige sectionId');
  }
  if (request.kind === 'sheet' && !request.sheetId) {
    throw new ActionError('invalid_params', 'captura de prancha exige sheetId');
  }
  if (request.kind === 'movel' && !request.familiaId) {
    throw new ActionError('invalid_params', 'captura de móvel exige familiaId');
  }
  if (request.vista !== undefined && !VISTAS_MOVEL.includes(request.vista)) {
    throw new ActionError('invalid_params', `vista inválida: use ${VISTAS_MOVEL.join(', ')}`);
  }
  if (request.bbox !== undefined && request.kind !== 'plan') {
    throw new ActionError('invalid_params', 'bbox só vale para captura de planta (plan)');
  }
  return {
    kind: request.kind,
    width,
    height,
    ...(request.levelId ? { levelId: request.levelId } : {}),
    ...(request.sectionId ? { sectionId: request.sectionId } : {}),
    ...(request.sheetId ? { sheetId: request.sheetId } : {}),
    ...(request.camera ? { camera: normalizarCamera(request.camera) } : {}),
    ...(request.bbox ? { bbox: normalizarBBox(request.bbox) } : {}),
    ...(request.familiaId ? { familiaId: request.familiaId } : {}),
    ...(request.vista ? { vista: request.vista } : {}),
  };
}
