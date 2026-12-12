/**
 * Metadados ao lado de cada captura (W35b), no formato gravado pelo host Rust
 * (`CapturaMetadados` com `serde(rename_all = "camelCase")`).
 *
 * O JSON é o que permite "Refazer este render": pose da câmera, data/hora/local do sol, nuvens,
 * qualidade/amostras, resolução e a vista salva correspondente. Nada aqui toca no DOM nem no disco;
 * as funções puras existem para o teste conferir os valores literais e para o host validar de novo.
 */

import type { RenderCamera, RenderSettings } from '@hestia/plugin-api';
import type { ProjectRender, RenderDeepPartial, RenderSavedView } from '@hestia/model';
import { poseDeVista } from '../camera/vistas.ts';

/** Versão do arquivo (o mesmo `METADADOS_VERSAO` do host). */
export const METADADOS_VERSAO = 1;

export interface MetaVetor {
  x: number;
  y: number;
  z: number;
}

export interface MetaCamera {
  projection: string;
  position: MetaVetor;
  target: MetaVetor;
  up: MetaVetor;
  fovY: number;
  orthoHeight: number;
  near: number;
  far: number;
}

export interface MetaAtmosfera {
  date: string;
  timeOfDay: number;
  timeZone: number;
  latitude: number;
  longitude: number;
  trueNorthOffset: number;
}

export interface MetaNuvens {
  auto: boolean;
  density: number;
  variety: number;
  cirrus: number;
  contrails: number;
  baseHeight: number;
  thickness: number;
  offsetX: number;
  offsetZ: number;
  /** Céu em camadas (0.2.9); ausente = o céu de sempre. */
  style?: 'layered';
  altocumulus?: number;
  preset?: 'clear' | 'few' | 'partly' | 'overcast' | 'cirrus';
  haze?: number;
  skyBoost?: number;
}

export interface MetaQualidade {
  capture: string;
  atmosphere: string;
  shadows: string;
  denoise: boolean;
  samples: number;
  preview: string;
  temporalAA: boolean;
}

export interface MetaResolucao {
  largura: number;
  altura: number;
}

export interface MetaVista {
  slot: number;
}

/** `<imagem>.json` como o host devolve na listagem. */
export interface MetadadosCaptura {
  versao: number;
  criadoEmEpochMs: number;
  imagem: string;
  formato: string;
  resolucao: MetaResolucao;
  camera: MetaCamera;
  atmosfera: MetaAtmosfera;
  nuvens: MetaNuvens;
  qualidade: MetaQualidade;
  projetoNome: string;
  vista?: MetaVista;
}

/** Saída efetiva do still (pins do job), não o `output` do projeto. */
export interface SaidaCapturada {
  width: number;
  height: number;
  samples: number;
  formats: readonly string[];
}

export interface EntradaMetadados {
  camera: RenderCamera;
  settings: RenderSettings;
  output: SaidaCapturada;
  imagem: string;
  formato: string;
  criadoEmEpochMs: number;
  projetoNome: string;
  vistaSlot?: number | null;
}

const vetor = (v: { x: number; y: number; z: number }): MetaVetor => ({ x: v.x, y: v.y, z: v.z });

/**
 * Monta os metadados de uma captura. O `imagem`/`formato` são refeitos pelo host com o nome real do
 * arquivo; aqui eles já saem preenchidos para o JSON ficar legível e para o teste não depender do host.
 */
export function criarMetadadosCaptura(entrada: EntradaMetadados): MetadadosCaptura {
  const { camera, settings, output } = entrada;
  const atmosfera = settings.atmosphere;
  const nuvens = atmosfera.clouds;
  return {
    versao: METADADOS_VERSAO,
    criadoEmEpochMs: entrada.criadoEmEpochMs,
    imagem: entrada.imagem,
    formato: entrada.formato,
    resolucao: { largura: output.width, altura: output.height },
    camera: {
      projection: camera.projection,
      position: vetor(camera.position),
      target: vetor(camera.target),
      up: vetor(camera.up),
      fovY: camera.fovY,
      orthoHeight: camera.orthoHeight,
      near: camera.near,
      far: camera.far,
    },
    atmosfera: {
      date: atmosfera.date,
      timeOfDay: atmosfera.timeOfDay,
      timeZone: atmosfera.timeZone,
      latitude: atmosfera.latitude,
      longitude: atmosfera.longitude,
      trueNorthOffset: atmosfera.trueNorthOffset,
    },
    nuvens: {
      auto: nuvens.auto === true,
      density: nuvens.density,
      variety: nuvens.variety,
      cirrus: nuvens.cirrus,
      contrails: nuvens.contrails,
      baseHeight: nuvens.baseHeight,
      thickness: nuvens.thickness,
      offsetX: nuvens.offsetX,
      offsetZ: nuvens.offsetZ,
      ...(nuvens.style === 'layered' ? { style: 'layered' as const } : {}),
      ...(typeof nuvens.altocumulus === 'number' ? { altocumulus: nuvens.altocumulus } : {}),
      ...(nuvens.preset ? { preset: nuvens.preset } : {}),
      ...(typeof nuvens.haze === 'number' ? { haze: nuvens.haze } : {}),
      ...(typeof nuvens.skyBoost === 'number' ? { skyBoost: nuvens.skyBoost } : {}),
    },
    qualidade: {
      capture: settings.quality.capture,
      atmosphere: settings.quality.atmosphere,
      shadows: settings.quality.shadows,
      denoise: settings.quality.denoise,
      samples: output.samples,
      preview: settings.quality.preview,
      temporalAA: settings.quality.temporalAA === true,
    },
    projetoNome: entrada.projetoNome,
    ...(entrada.vistaSlot && entrada.vistaSlot >= 1 && entrada.vistaSlot <= 9 ? { vista: { slot: entrada.vistaSlot } } : {}),
  };
}

const numero = (valor: unknown): number | null => (typeof valor === 'number' && Number.isFinite(valor) ? valor : null);
const texto = (valor: unknown): string | null => (typeof valor === 'string' ? valor : null);
const vetorValido = (valor: unknown): MetaVetor | null => {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const x = numero(v.x);
  const y = numero(v.y);
  const z = numero(v.z);
  return x === null || y === null || z === null ? null : { x, y, z };
};

function cameraValida(valor: unknown): MetaCamera | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const projection = texto(v.projection);
  const position = vetorValido(v.position);
  const target = vetorValido(v.target);
  const up = vetorValido(v.up);
  const fovY = numero(v.fovY);
  const orthoHeight = numero(v.orthoHeight);
  const near = numero(v.near);
  const far = numero(v.far);
  if (!projection || !position || !target || !up || fovY === null || orthoHeight === null || near === null || far === null) return null;
  return { projection, position, target, up, fovY, orthoHeight, near, far };
}

/** Normaliza a resposta do host; qualquer campo essencial ausente devolve `null` (não inventa). */
export function normalizarMetadados(valor: unknown): MetadadosCaptura | null {
  if (valor === null || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const versao = numero(v.versao);
  const criadoEmEpochMs = numero(v.criadoEmEpochMs);
  const imagem = texto(v.imagem);
  const formato = texto(v.formato);
  const camera = cameraValida(v.camera);
  const resolucao = v.resolucao !== null && typeof v.resolucao === 'object' ? (v.resolucao as Record<string, unknown>) : null;
  const largura = numero(resolucao?.largura);
  const altura = numero(resolucao?.altura);
  const atmosfera = v.atmosfera !== null && typeof v.atmosfera === 'object' ? (v.atmosfera as Record<string, unknown>) : null;
  const date = texto(atmosfera?.date);
  const timeOfDay = numero(atmosfera?.timeOfDay);
  const timeZone = numero(atmosfera?.timeZone);
  const latitude = numero(atmosfera?.latitude);
  const longitude = numero(atmosfera?.longitude);
  const trueNorthOffset = numero(atmosfera?.trueNorthOffset);
  const nuvens = v.nuvens !== null && typeof v.nuvens === 'object' ? (v.nuvens as Record<string, unknown>) : null;
  const densidade = numero(nuvens?.density);
  const variedade = numero(nuvens?.variety);
  const cirrus = numero(nuvens?.cirrus);
  const contrails = numero(nuvens?.contrails);
  const baseHeight = numero(nuvens?.baseHeight);
  const thickness = numero(nuvens?.thickness);
  const offsetX = numero(nuvens?.offsetX);
  const offsetZ = numero(nuvens?.offsetZ);
  const qualidade = v.qualidade !== null && typeof v.qualidade === 'object' ? (v.qualidade as Record<string, unknown>) : null;
  const capture = texto(qualidade?.capture);
  const atmosphereQ = texto(qualidade?.atmosphere);
  const shadows = texto(qualidade?.shadows);
  const samples = numero(qualidade?.samples);
  const preview = texto(qualidade?.preview);
  if (
    versao === null || criadoEmEpochMs === null || !imagem || !formato || !camera ||
    largura === null || altura === null || !date || timeOfDay === null || timeZone === null ||
    latitude === null || longitude === null || trueNorthOffset === null || !nuvens ||
    densidade === null || variedade === null || cirrus === null || contrails === null ||
    baseHeight === null || thickness === null || offsetX === null || offsetZ === null ||
    !qualidade || !capture || !atmosphereQ || !shadows || samples === null || !preview
  ) {
    return null;
  }
  const vista = v.vista !== null && typeof v.vista === 'object' ? numero((v.vista as Record<string, unknown>).slot) : null;
  return {
    versao,
    criadoEmEpochMs,
    imagem,
    formato,
    resolucao: { largura, altura },
    camera,
    atmosfera: { date, timeOfDay, timeZone, latitude, longitude, trueNorthOffset },
    nuvens: {
      auto: nuvens.auto === true,
      density: densidade,
      variety: variedade,
      cirrus,
      contrails,
      baseHeight,
      thickness,
      offsetX,
      offsetZ,
    },
    qualidade: {
      capture,
      atmosphere: atmosphereQ,
      shadows,
      denoise: qualidade?.denoise === true,
      samples,
      preview,
      temporalAA: qualidade?.temporalAA === true,
    },
    projetoNome: texto(v.projetoNome) ?? '',
    ...(vista !== null && Number.isInteger(vista) && vista >= 1 && vista <= 9 ? { vista: { slot: vista } } : {}),
  };
}

const iguais = (a: number, b: number, tolerancia = 1e-6): boolean => Math.abs(a - b) <= tolerancia;

function mesmaPose(a: RenderCamera, b: RenderCamera): boolean {
  return (
    a.projection === b.projection &&
    iguais(a.position.x, b.position.x) && iguais(a.position.y, b.position.y) && iguais(a.position.z, b.position.z) &&
    iguais(a.target.x, b.target.x) && iguais(a.target.y, b.target.y) && iguais(a.target.z, b.target.z) &&
    iguais(a.up.x, b.up.x) && iguais(a.up.y, b.up.y) && iguais(a.up.z, b.up.z) &&
    iguais(a.fovY, b.fovY) && iguais(a.orthoHeight, b.orthoHeight) &&
    iguais(a.near, b.near) && iguais(a.far, b.far)
  );
}

/** Slot da vista salva cuja pose é a da câmera (para o filtro da galeria); `null` se nenhuma. */
export function slotDeVistaDaCamera(views: readonly RenderSavedView[] | undefined, camera: RenderCamera): number | null {
  if (!views || views.length === 0) return null;
  for (const vista of views) {
    const pose = poseDeVista(vista.camera);
    if (pose && mesmaPose(pose, camera)) return vista.slot;
  }
  return null;
}

/** Câmera do fio reconstruída do metadado; `null` se a pose não é válida. */
export function cameraDeMetadados(meta: MetadadosCaptura | null | undefined): RenderCamera | null {
  if (!meta) return null;
  const camera = meta.camera;
  return {
    projection: camera.projection === 'orthographic' ? 'orthographic' : 'perspective',
    position: { ...camera.position },
    target: { ...camera.target },
    up: { ...camera.up },
    fovY: camera.fovY,
    orthoHeight: camera.orthoHeight,
    near: camera.near,
    far: camera.far,
  };
}

const ATMOSFERA: ReadonlySet<string> = new Set(['draft', 'medium', 'high', 'ultra']);
const CAPTURA: ReadonlySet<string> = new Set(['draft', 'medium', 'high', 'ultra', 'capture']);
const AMOSTRAS: ReadonlySet<number> = new Set([0, 32, 64, 128, 256]);

/**
 * Patch de `render` que devolve o projeto ao estado do "Refazer": atmosfera/nuvens, qualidade e
 * resolução/amostras. Valores fora do schema ficam de fora (o comando normaliza de novo).
 */
export function patchDeRefazer(meta: MetadadosCaptura): RenderDeepPartial<ProjectRender> {
  const atmosfera = meta.atmosfera;
  const nuvens = meta.nuvens;
  return {
    atmosphere: {
      date: atmosfera.date,
      timeOfDay: atmosfera.timeOfDay,
      timeZone: atmosfera.timeZone,
      latitude: atmosfera.latitude,
      longitude: atmosfera.longitude,
      trueNorthOffset: atmosfera.trueNorthOffset,
      clouds: { ...nuvens },
    },
    quality: {
      ...(ATMOSFERA.has(meta.qualidade.atmosphere) ? { atmosphere: meta.qualidade.atmosphere as 'draft' | 'medium' | 'high' | 'ultra' } : {}),
      ...(ATMOSFERA.has(meta.qualidade.shadows) ? { shadows: meta.qualidade.shadows as 'draft' | 'medium' | 'high' | 'ultra' } : {}),
      ...(CAPTURA.has(meta.qualidade.capture) ? { capture: meta.qualidade.capture as 'draft' | 'medium' | 'high' | 'ultra' | 'capture' } : {}),
      denoise: meta.qualidade.denoise,
    },
    output: {
      width: meta.resolucao.largura,
      height: meta.resolucao.altura,
      ...(AMOSTRAS.has(meta.qualidade.samples) ? { samples: meta.qualidade.samples as 0 | 32 | 64 | 128 | 256 } : {}),
      ...(meta.formato === 'png' || meta.formato === 'exr' ? { formats: [meta.formato] } : {}),
    },
  };
}

/** `slot` da captura, ou `null` quando não veio de uma vista salva. */
export function slotDaCaptura(captura: { metadados?: MetadadosCaptura | null }): number | null {
  return captura.metadados?.vista?.slot ?? null;
}

/** Slots de vista presentes na lista (ordenados), para o `<select>` do filtro. */
export function vistasDisponiveis(capturas: readonly { metadados?: MetadadosCaptura | null }[]): number[] {
  const slots = new Set<number>();
  for (const captura of capturas) {
    const slot = slotDaCaptura(captura);
    if (slot !== null) slots.add(slot);
  }
  return [...slots].sort((a, b) => a - b);
}

/** Filtro da galeria: `'todas'`, `'sem'` (capturas fora de vista salva) ou o slot. */
export function filtrarPorVista<T extends { metadados?: MetadadosCaptura | null }>(
  capturas: readonly T[],
  filtro: 'todas' | 'sem' | number,
): T[] {
  if (filtro === 'todas') return [...capturas];
  return capturas.filter((captura) => (filtro === 'sem' ? slotDaCaptura(captura) === null : slotDaCaptura(captura) === filtro));
}
