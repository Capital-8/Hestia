/* eslint-disable max-lines -- contrato, validação estrita, limites e portão de permissões da sobreposição num módulo só. */
/**
 * Sobreposição efêmera de resultado por plugin (`view.overlay` + `model.read`, docs/plugins/11-plataforma.md).
 *
 * Contrato puro (sem React, store, three ou DOM): tipos, limites, validação estrita e o portão de permissões.
 * A porta do host vive em `apps/web/src/plugins/overlayBridge.ts`; o desenho fica em
 * `packages/render/src/model3d/pluginOverlay.ts` (camada fora do modelo, sem gravar no projeto).
 *
 * Uma sobreposição é composta por camadas (camada única com `kind` OU `{ layers: [...], legend? }`):
 *  - `elements`: colore elementos inteiros por id (`#rrggbb` ou `{ color?, opacity? }`);
 *  - `faces`: colore faces paramétricas de parede/piso/laje (`sideExt`, `sideInt`, `top`, `bottom`,
 *    `endA`, `endB`, `edge:i:j`; o render degrada em silêncio faces não suportadas);
 *  - `mesh`, `lines` e `points`: geometria solta em coordenadas de mundo (metros, Z para cima);
 *  - `legend`: legenda opcional (título + itens com cor, rótulo e valor opcional).
 */
import { PermissionDeniedError } from './modelPort.ts';
import { CAP_MODEL_READ, type CapabilityV2 } from './permissions.ts';

/** Capacidade da sobreposição (conferida a CADA chamada junto com `model.read`). */
export const CAP_VIEW_OVERLAY = 'view.overlay' satisfies CapabilityV2;

/** Limites de uma sobreposição (o host nunca amplia; acima disso a sobreposição é recusada inteira). */
export const OVERLAY_LIMITS = Object.freeze({
  /** Vértices somados de `mesh` (positions/3), `lines` (2 por segmento) e `points`. */
  maxVertices: 200_000,
  /** Índices de um `mesh` (múltiplo de 3). */
  maxIndices: 600_000,
  /** Entradas de `faces` somadas nas camadas. */
  maxFaces: 5_000,
  /** Ids de elemento somados nas camadas `elements`. */
  maxElements: 10_000,
  /** Segmentos de linha somados. */
  maxSegments: 50_000,
  /** Pontos somados. */
  maxPoints: 50_000,
  /** Camadas por sobreposição. */
  maxLayers: 32,
  /** Itens da legenda. */
  maxLegendItems: 100,
  /** Plugins com sobreposição simultânea (limite do host). */
  maxPlugins: 32,
  /** Caracteres de id de elemento/plugin/rótulo/texto. */
  maxIdChars: 200,
  /** Opacidade e cores padrão usadas quando a camada não informa (`#rrggbb`). */
} as const);

export const OVERLAY_DEFAULT_COLOR = '#f59e0b';
export const OVERLAY_DEFAULT_OPACITY = 0.55;

export type OverlayHexColor = string;

export interface OverlayElementStyle {
  color?: OverlayHexColor;
  opacity?: number;
}

/** Cor de elemento: string `#rrggbb` ou objeto com cor/opacidade (pelo menos um dos dois). */
export type OverlayElementColor = OverlayHexColor | OverlayElementStyle;

export interface OverlayLegendItem {
  color: OverlayHexColor;
  label: string;
  value?: string | number;
}

export interface OverlayLegend {
  title?: string;
  items: OverlayLegendItem[];
}

export type OverlayPoint = [number, number, number];
export type OverlaySegment = [OverlayPoint, OverlayPoint];

export interface OverlayElementsLayer {
  kind: 'elements';
  colors: Record<string, OverlayElementColor>;
  /** Aceito também na camada única; a forma canônica guarda a legenda no topo. */
  legend?: OverlayLegend;
}

export interface OverlayFace {
  elementId: string;
  /** Face paramétrica: `sideExt`/`sideInt`/`top`/`bottom`/`endA`/`endB` (parede) ou `top`/`bottom`/`edge:i:j` (piso/laje). */
  face: string;
  color: OverlayHexColor;
  opacity?: number;
}

export interface OverlayFacesLayer {
  kind: 'faces';
  faces: OverlayFace[];
  legend?: OverlayLegend;
}

export interface OverlayMeshLayer {
  kind: 'mesh';
  /** Posições x,y,z (múltiplo de 3; coordenadas de mundo em metros). */
  positions: number[];
  /** Índices opcionais (múltiplo de 3, cada um em [0, positions.length/3)). */
  indices?: number[];
  color?: OverlayHexColor;
  opacity?: number;
  legend?: OverlayLegend;
}

export interface OverlayLinesLayer {
  kind: 'lines';
  segments: OverlaySegment[];
  color?: OverlayHexColor;
  /** Largura em pixels (o backend pode limitar a 1 px). */
  width?: number;
  opacity?: number;
  legend?: OverlayLegend;
}

export interface OverlayPointsLayer {
  kind: 'points';
  points: OverlayPoint[];
  color?: OverlayHexColor;
  /** Tamanho em pixels (o backend pode arredondar). */
  size?: number;
  opacity?: number;
  legend?: OverlayLegend;
}

export type OverlayLayer =
  | OverlayElementsLayer
  | OverlayFacesLayer
  | OverlayMeshLayer
  | OverlayLinesLayer
  | OverlayPointsLayer;

export interface OverlayComposite {
  layers: OverlayLayer[];
  legend?: OverlayLegend;
}

/** Entrada aceita do script: uma camada única (`{ kind, ... }`) ou o composto `{ layers, legend? }`. */
export type PluginOverlay = OverlayLayer | OverlayComposite;

/** Forma canônica validada/copiada guardada pelo host e consumida pelo render/legenda. */
export interface NormalizedOverlay {
  layers: OverlayLayer[];
  legend?: OverlayLegend;
}

/** Erro de validação/limite da sobreposição (não é falha de permissão). */
export class OverlayValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OverlayValidationError';
  }
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const isObj = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

function fail(message: string): never {
  throw new OverlayValidationError(message);
}

function requirePlain(raw: unknown, what: string): Record<string, unknown> {
  if (!isObj(raw)) fail(`${what} precisa ser um objeto.`);
  return raw;
}

function rejectUnknown(o: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) fail(`${what}: campo desconhecido "${k.slice(0, 40)}".`);
  }
}

function finite(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${what} precisa ser um número finito.`);
  return v;
}

function color(v: unknown, what: string): OverlayHexColor {
  if (typeof v !== 'string' || !HEX_RE.test(v)) fail(`${what} precisa ser uma cor #rrggbb.`);
  return v;
}

function opacity(v: unknown, what: string): number {
  const n = finite(v, what);
  if (n < 0 || n > 1) fail(`${what} precisa estar entre 0 e 1.`);
  return n;
}

function idString(v: unknown, what: string): string {
  if (typeof v !== 'string') fail(`${what} precisa ser texto.`);
  const s = v.trim();
  if (s.length === 0 || s.length > OVERLAY_LIMITS.maxIdChars) fail(`${what} inválido (1 a ${OVERLAY_LIMITS.maxIdChars} caracteres).`);
  return s;
}

function points3(v: unknown, what: string): OverlayPoint {
  if (!Array.isArray(v) || v.length !== 3) fail(`${what} precisa ser [x, y, z].`);
  return [finite(v[0], `${what}[0]`), finite(v[1], `${what}[1]`), finite(v[2], `${what}[2]`)];
}

function legend(v: unknown): OverlayLegend {
  const o = requirePlain(v, 'legend');
  rejectUnknown(o, ['title', 'items'], 'legend');
  let title: string | undefined;
  if (o.title !== undefined) {
    if (typeof o.title !== 'string') fail('legend.title precisa ser texto.');
    const t = o.title.trim();
    if (t.length > OVERLAY_LIMITS.maxIdChars) fail(`legend.title passa de ${OVERLAY_LIMITS.maxIdChars} caracteres.`);
    if (t.length > 0) title = t;
  }
  if (!Array.isArray(o.items)) fail('legend.items precisa ser uma lista.');
  if (o.items.length > OVERLAY_LIMITS.maxLegendItems) fail(`legend.items passa de ${OVERLAY_LIMITS.maxLegendItems} itens.`);
  take('legendItems', o.items.length, OVERLAY_LIMITS.maxLegendItems, 'legend.items');
  const items: OverlayLegendItem[] = [];
  for (let i = 0; i < o.items.length; i++) {
    const it = requirePlain(o.items[i], `legend.items[${i}]`);
    rejectUnknown(it, ['color', 'label', 'value'], `legend.items[${i}]`);
    const c = color(it.color, `legend.items[${i}].color`);
    if (typeof it.label !== 'string') fail(`legend.items[${i}].label precisa ser texto.`);
    const label = it.label.trim();
    if (label.length === 0 || label.length > OVERLAY_LIMITS.maxIdChars) {
      fail(`legend.items[${i}].label inválido (1 a ${OVERLAY_LIMITS.maxIdChars} caracteres).`);
    }
    let value: string | number | undefined;
    if (it.value !== undefined) {
      if (typeof it.value === 'number') {
        if (!Number.isFinite(it.value)) fail(`legend.items[${i}].value precisa ser finito.`);
        value = it.value;
      } else if (typeof it.value === 'string') {
        if (it.value.length > OVERLAY_LIMITS.maxIdChars) fail(`legend.items[${i}].value passa de ${OVERLAY_LIMITS.maxIdChars} caracteres.`);
        value = it.value;
      } else fail(`legend.items[${i}].value precisa ser texto ou número.`);
    }
    items.push({ color: c, label, ...(value !== undefined ? { value } : {}) });
  }
  return { ...(title !== undefined ? { title } : {}), items };
}

const total = { vertices: 0, faces: 0, elements: 0, segments: 0, points: 0, legendItems: 0 };

function take(which: keyof typeof total, n: number, max: number, what: string): void {
  total[which] += n;
  if (total[which] > max) fail(`${what} passa do limite de ${max}.`);
}

function elementsColors(raw: unknown): Record<string, OverlayElementColor> {
  const o = requirePlain(raw, 'elements.colors');
  const keys = Object.keys(o);
  take('elements', keys.length, OVERLAY_LIMITS.maxElements, 'elements.colors');
  const out: Record<string, OverlayElementColor> = {};
  for (const k of keys) {
    const id = idString(k, 'elements.colors[id]');
    if (Object.prototype.hasOwnProperty.call(out, id)) fail(`elements.colors: id repetido "${id}".`);
    const v = o[k];
    if (typeof v === 'string') {
      out[id] = color(v, `elements.colors["${id}"]`);
      continue;
    }
    const st = requirePlain(v, `elements.colors["${id}"]`);
    rejectUnknown(st, ['color', 'opacity'], `elements.colors["${id}"]`);
    if (st.color === undefined && st.opacity === undefined) fail(`elements.colors["${id}"] precisa de color ou opacity.`);
    const norm: OverlayElementStyle = {};
    if (st.color !== undefined) norm.color = color(st.color, `elements.colors["${id}"].color`);
    if (st.opacity !== undefined) norm.opacity = opacity(st.opacity, `elements.colors["${id}"].opacity`);
    out[id] = norm;
  }
  return out;
}

function facesList(raw: unknown): OverlayFace[] {
  if (!Array.isArray(raw)) fail('faces precisa ser uma lista.');
  take('faces', raw.length, OVERLAY_LIMITS.maxFaces, 'faces');
  return raw.map((item, i) => {
    const o = requirePlain(item, `faces[${i}]`);
    rejectUnknown(o, ['elementId', 'face', 'color', 'opacity'], `faces[${i}]`);
    const elementId = idString(o.elementId, `faces[${i}].elementId`);
    const face = idString(o.face, `faces[${i}].face`);
    const c = color(o.color, `faces[${i}].color`);
    const op = o.opacity === undefined ? undefined : opacity(o.opacity, `faces[${i}].opacity`);
    return { elementId, face, color: c, ...(op !== undefined ? { opacity: op } : {}) };
  });
}

function numbersArray(raw: unknown, what: string): number[] {
  if (!Array.isArray(raw)) fail(`${what} precisa ser uma lista de números.`);
  const out = new Array<number>(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = finite(raw[i], `${what}[${i}]`);
  return out;
}

function normalizeLayer(raw: unknown, index: number): { layer: OverlayLayer; legend?: OverlayLegend } {
  if (!isObj(raw)) fail(`camada[${index}] precisa ser um objeto.`);
  const kind = raw.kind;
  if (lexKind(kind) === false) fail(`camada[${index}]: kind inválido (use elements, faces, mesh, lines ou points).`);
  const layerLegend = raw.legend === undefined ? undefined : legend(raw.legend);
  switch (kind) {
    case 'elements': {
      rejectUnknown(raw, ['kind', 'colors', 'legend'], `camada[${index}]`);
      const colors = elementsColors(raw.colors);
      return { layer: { kind: 'elements', colors }, ...(layerLegend ? { legend: layerLegend } : {}) };
    }
    case 'faces': {
      rejectUnknown(raw, ['kind', 'faces', 'legend'], `camada[${index}]`);
      return { layer: { kind: 'faces', faces: facesList(raw.faces) }, ...(layerLegend ? { legend: layerLegend } : {}) };
    }
    case 'mesh': {
      rejectUnknown(raw, ['kind', 'positions', 'indices', 'color', 'opacity', 'legend'], `camada[${index}]`);
      const positions = numbersArray(raw.positions, `camada[${index}].positions`);
      if (positions.length === 0 || positions.length % 3 !== 0) fail(`camada[${index}].positions precisa ter múltiplo de 3 (e não vazio).`);
      const nVert = positions.length / 3;
      take('vertices', nVert, OVERLAY_LIMITS.maxVertices, 'vértices');
      let indices: number[] | undefined;
      if (raw.indices !== undefined) {
        if (!Array.isArray(raw.indices)) fail(`camada[${index}].indices precisa ser uma lista.`);
        if (raw.indices.length > OVERLAY_LIMITS.maxIndices) fail(`camada[${index}].indices passa de ${OVERLAY_LIMITS.maxIndices}.`);
        if (raw.indices.length % 3 !== 0) fail(`camada[${index}].indices precisa ser múltiplo de 3.`);
        indices = new Array<number>(raw.indices.length);
        for (let i = 0; i < raw.indices.length; i++) {
          const ix = raw.indices[i];
          if (!Number.isInteger(ix) || (ix as number) < 0 || (ix as number) >= nVert) {
            fail(`camada[${index}].indices[${i}] fora do intervalo de vértices.`);
          }
          indices[i] = ix as number;
        }
      }
      const c = raw.color === undefined ? undefined : color(raw.color, `camada[${index}].color`);
      const op = raw.opacity === undefined ? undefined : opacity(raw.opacity, `camada[${index}].opacity`);
      return {
        layer: {
          kind: 'mesh',
          positions,
          ...(indices ? { indices } : {}),
          ...(c !== undefined ? { color: c } : {}),
          ...(op !== undefined ? { opacity: op } : {}),
        },
        ...(layerLegend ? { legend: layerLegend } : {}),
      };
    }
    case 'lines': {
      rejectUnknown(raw, ['kind', 'segments', 'color', 'width', 'opacity', 'legend'], `camada[${index}]`);
      if (!Array.isArray(raw.segments)) fail(`camada[${index}].segments precisa ser uma lista.`);
      take('segments', raw.segments.length, OVERLAY_LIMITS.maxSegments, 'segmentos');
      take('vertices', raw.segments.length * 2, OVERLAY_LIMITS.maxVertices, 'vértices');
      const segments = raw.segments.map((seg, j) => {
        if (!Array.isArray(seg) || seg.length !== 2) fail(`camada[${index}].segments[${j}] precisa ser [ponto, ponto].`);
        return [points3(seg[0], `camada[${index}].segments[${j}][0]`), points3(seg[1], `camada[${index}].segments[${j}][1]`)] as OverlaySegment;
      });
      const c = raw.color === undefined ? undefined : color(raw.color, `camada[${index}].color`);
      let width: number | undefined;
      if (raw.width !== undefined) {
        width = finite(raw.width, `camada[${index}].width`);
        if (width <= 0 || width > 32) fail(`camada[${index}].width precisa estar em (0, 32].`);
      }
      const op = raw.opacity === undefined ? undefined : opacity(raw.opacity, `camada[${index}].opacity`);
      return {
        layer: {
          kind: 'lines',
          segments,
          ...(c !== undefined ? { color: c } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(op !== undefined ? { opacity: op } : {}),
        },
        ...(layerLegend ? { legend: layerLegend } : {}),
      };
    }
    case 'points': {
      rejectUnknown(raw, ['kind', 'points', 'color', 'size', 'opacity', 'legend'], `camada[${index}]`);
      if (!Array.isArray(raw.points)) fail(`camada[${index}].points precisa ser uma lista.`);
      take('points', raw.points.length, OVERLAY_LIMITS.maxPoints, 'pontos');
      take('vertices', raw.points.length, OVERLAY_LIMITS.maxVertices, 'vértices');
      const points = raw.points.map((p, j) => points3(p, `camada[${index}].points[${j}]`));
      const c = raw.color === undefined ? undefined : color(raw.color, `camada[${index}].color`);
      let size: number | undefined;
      if (raw.size !== undefined) {
        size = finite(raw.size, `camada[${index}].size`);
        if (size <= 0 || size > 64) fail(`camada[${index}].size precisa estar em (0, 64].`);
      }
      const op = raw.opacity === undefined ? undefined : opacity(raw.opacity, `camada[${index}].opacity`);
      return {
        layer: {
          kind: 'points',
          points,
          ...(c !== undefined ? { color: c } : {}),
          ...(size !== undefined ? { size } : {}),
          ...(op !== undefined ? { opacity: op } : {}),
        },
        ...(layerLegend ? { legend: layerLegend } : {}),
      };
    }
    default:
      return fail(`camada[${index}]: kind inválido.`);
  }
}

function lexKind(v: unknown): v is OverlayLayer['kind'] {
  return v === 'elements' || v === 'faces' || v === 'mesh' || v === 'lines' || v === 'points';
}

/**
 * Valida e normaliza uma sobreposição (cópia defensiva, sem referências ao objeto de entrada). Aceita:
 *  - camada única `{ kind: 'elements' | 'faces' | 'mesh' | 'lines' | 'points', ... , legend? }`;
 *  - composto `{ layers: [...], legend? }`;
 *  - atalhos de elementos: `{ colors: {...} }`, `{ elements: {...} }` ou um mapa id → cor/estilo.
 * Qualquer campo desconhecido, valor fora de faixa ou limite estourado lança `OverlayValidationError`.
 */
export function normalizePluginOverlay(raw: unknown): NormalizedOverlay {
  total.vertices = 0;
  total.faces = 0;
  total.elements = 0;
  total.segments = 0;
  total.points = 0;
  total.legendItems = 0;
  if (!isObj(raw)) fail('sobreposição precisa ser um objeto.');

  // Atalho: mapa id → cor/estilo (sem `kind`/`layers`/`colors`/`elements`).
  const keys = Object.keys(raw);
  if (
    !('kind' in raw) &&
    !('layers' in raw) &&
    !('colors' in raw) &&
    !('elements' in raw) &&
    keys.length > 0 &&
    keys.every((k) => typeof raw[k] === 'string' || isObj(raw[k]))
  ) {
    // Só é um mapa de elementos se não parecer um composto/legenda.
    if (!keys.includes('legend')) {
      return { layers: [{ kind: 'elements', colors: elementsColors(raw) }] };
    }
  }

  if ('layers' in raw) {
    rejectUnknown(raw, ['layers', 'legend'], 'sobreposição');
    if (!Array.isArray(raw.layers)) fail('sobreposição.layers precisa ser uma lista.');
    if (raw.layers.length > OVERLAY_LIMITS.maxLayers) fail(`sobreposição.layers passa de ${OVERLAY_LIMITS.maxLayers} camadas.`);
    const layers: OverlayLayer[] = [];
    let legendTop: OverlayLegend | undefined;
    for (let i = 0; i < raw.layers.length; i++) {
      const r = normalizeLayer(raw.layers[i], i);
      layers.push(r.layer);
      if (!legendTop && r.legend) legendTop = r.legend;
    }
    let finalLegend = legendTop;
    if (raw.legend !== undefined) finalLegend = legend(raw.legend);
    return { layers, ...(finalLegend ? { legend: finalLegend } : {}) };
  }

  if ('kind' in raw) {
    const r = normalizeLayer(raw, 0);
    return { layers: [r.layer], ...(r.legend ? { legend: r.legend } : {}) };
  }

  if ('colors' in raw) {
    rejectUnknown(raw, ['colors', 'legend'], 'sobreposição');
    const c = elementsColors(raw.colors);
    const lg = raw.legend === undefined ? undefined : legend(raw.legend);
    return { layers: [{ kind: 'elements', colors: c }], ...(lg ? { legend: lg } : {}) };
  }

  if ('elements' in raw) {
    rejectUnknown(raw, ['elements', 'legend'], 'sobreposição');
    const c = elementsColors(raw.elements);
    const lg = raw.legend === undefined ? undefined : legend(raw.legend);
    return { layers: [{ kind: 'elements', colors: c }], ...(lg ? { legend: lg } : {}) };
  }

  return fail('sobreposição vazia ou sem camada reconhecida.');
}

export type OverlayValidationResult =
  | { ok: true; overlay: NormalizedOverlay }
  | { ok: false; error: string };

/** Variante sem exceção de `normalizePluginOverlay` (útil em fronteiras de mensagem). */
export function validatePluginOverlay(raw: unknown): OverlayValidationResult {
  try {
    return { ok: true, overlay: normalizePluginOverlay(raw) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Patch de `update`: troca `layers` e/ou `legend` (`legend: null` remove a legenda), mantendo o resto. */
export interface OverlayPatch {
  layers?: OverlayLayer[];
  legend?: OverlayLegend | null;
}

/** Aplica um patch validado sobre a sobreposição atual (pode ser `null` = sem sobreposição). */
export function applyOverlayPatch(current: NormalizedOverlay | null, patch: unknown): NormalizedOverlay {
  const p = requirePlain(patch, 'patch da sobreposição');
  rejectUnknown(p, ['layers', 'legend'], 'patch da sobreposição');
  const layers = p.layers !== undefined ? p.layers : (current?.layers ?? []);
  let legendValue: unknown = current?.legend;
  if (p.legend !== undefined) legendValue = p.legend === null ? undefined : p.legend;
  return normalizePluginOverlay({
    layers,
    ...(legendValue !== undefined ? { legend: legendValue } : {}),
  });
}

/** Entrada de sobreposição ativa de um plugin (o render e a legenda leem esta lista). */
export interface OverlayEntry {
  pluginId: string;
  overlay: NormalizedOverlay;
  /** Revisão do plugin dono; cresce a cada `set`/`clear` dele. */
  rev: number;
}

export interface OverlayState {
  overlay: NormalizedOverlay | null;
  version: number;
}

/** Porta do host para sobreposições efêmeras (o app implementa em `apps/web/src/plugins/overlayBridge.ts`). */
export interface OverlayPort {
  /** Substitui a sobreposição do plugin; valida, guarda cópia defensiva e devolve a revisão global. */
  set(pluginId: string, overlay: PluginOverlay): number;
  /** Remove a sobreposição do plugin (idempotente). */
  clear(pluginId: string): void;
  /** Limpa sobreposição e estado do plugin (desativar/desinstalar/falha do Worker). Idempotente. */
  clearPlugin(pluginId: string): void;
  /** Cópia defensiva da sobreposição do plugin, ou `null`. */
  get(pluginId: string): NormalizedOverlay | null;
  /** Sobreposições ativas (cópia estável até a próxima mudança). */
  entries(): readonly OverlayEntry[];
  /** Revisão global crescente (muda em todo `set`/`clear`). */
  version(): number;
  /** Assina qualquer mudança de sobreposição (o render atualiza a camada). */
  subscribe(cb: () => void): () => void;
}

/** Vista do plugin sobre a sobreposição (`ctx.overlay`). */
export interface PluginOverlayApi {
  /** Substitui a sobreposição; devolve a revisão global. */
  set(overlay: PluginOverlay): number;
  /** Atualiza partes da sobreposição atual (sem reenviar tudo). */
  update(patch: OverlayPatch): number;
  /** Remove a sobreposição do plugin. */
  clear(): void;
  /** Assina mudanças da PRÓPRIA sobreposição (chamado com o estado atual ao mudar). */
  subscribe(listener: (state: OverlayState) => void): () => void;
  /** Revisão global atual da porta. */
  version(): number;
}

/**
 * Portão de permissões da sobreposição: confere `view.overlay` + `model.read` a CADA chamada, fixa o `pluginId`
 * (o script nunca escolhe de quem é a sobreposição) e valida/copia o payload antes de entregar à porta.
 */
export function pluginOverlayApi(port: OverlayPort, pluginId: string, granted: () => readonly string[]): PluginOverlayApi {
  const has = (cap: string): boolean => granted().includes(cap);
  const need = (): void => {
    if (!has(CAP_VIEW_OVERLAY)) throw new PermissionDeniedError(CAP_VIEW_OVERLAY);
    if (!has(CAP_MODEL_READ)) throw new PermissionDeniedError(CAP_MODEL_READ);
  };
  const api: PluginOverlayApi = {
    set(overlay) {
      need();
      const normalized = normalizePluginOverlay(overlay);
      return port.set(pluginId, normalized);
    },
    update(patch) {
      need();
      const current = port.get(pluginId);
      const next = applyOverlayPatch(current, patch);
      return port.set(pluginId, next);
    },
    clear() {
      need();
      port.clear(pluginId);
    },
    subscribe(listener) {
      need();
      if (typeof listener !== 'function') throw new Error('O ouvinte da sobreposição precisa ser uma função.');
      let last = -1;
      const ownRev = (): number => port.entries().find((e) => e.pluginId === pluginId)?.rev ?? 0;
      last = ownRev();
      return port.subscribe(() => {
        if (!has(CAP_VIEW_OVERLAY) || !has(CAP_MODEL_READ)) return;
        const rev = ownRev();
        if (rev === last) return;
        last = rev;
        try {
          listener({ overlay: port.get(pluginId), version: port.version() });
        } catch {
          /* ouvinte com defeito não derruba a porta */
        }
      });
    },
    version() {
      need();
      return port.version();
    },
  };
  return api;
}
