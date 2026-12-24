/**
 * Leitura do projeto para as consultas (frente q1). Helpers puros: nenhum React, store ou escrita; tudo recebe um
 * `Project` já copiado pelo host e devolve dado simples (JSON) para o resultado da ação.
 */

import { ActionError, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { isOpening, isWall, wallThicknessOf, type Element, type Id, type Project, type WallType } from '@hestia/model';

export interface Ponto {
  x: number;
  y: number;
}

export interface Caixa {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const LIMITE_PADRAO = 50;
export const LIMITE_MAXIMO = 500;

export const TIPOS_DE_ELEMENTO = [
  'wall', 'door', 'window', 'floor', 'slab', 'ceiling', 'roof', 'stair', 'ramp', 'railing',
  'terrain', 'terrainRegion', 'lot', 'mass', 'room', 'generic', 'cad', 'column', 'beam', 'footing',
  'component', 'furniture',
] as const;

export const CATEGORIAS_DE_TIPO = [
  'walls', 'floors', 'slabs', 'ceilings', 'roofs', 'stairs', 'ramps', 'railings', 'openings',
  'columns', 'beams', 'footings', 'materials',
] as const;

export type CategoriaDeTipo = (typeof CATEGORIAS_DE_TIPO)[number];

export const TITULOS_DE_CATEGORIA: Readonly<Record<CategoriaDeTipo, { pt: string; en: string }>> = {
  walls: { pt: 'Tipos de parede', en: 'Wall types' },
  floors: { pt: 'Tipos de piso', en: 'Floor types' },
  slabs: { pt: 'Tipos de laje', en: 'Slab types' },
  ceilings: { pt: 'Tipos de forro', en: 'Ceiling types' },
  roofs: { pt: 'Tipos de telhado', en: 'Roof types' },
  stairs: { pt: 'Tipos de escada', en: 'Stair types' },
  ramps: { pt: 'Tipos de rampa', en: 'Ramp types' },
  railings: { pt: 'Tipos de guarda-corpo', en: 'Railing types' },
  openings: { pt: 'Tipos de abertura', en: 'Opening types' },
  columns: { pt: 'Tipos de pilar', en: 'Column types' },
  beams: { pt: 'Tipos de viga', en: 'Beam types' },
  footings: { pt: 'Tipos de sapata', en: 'Footing types' },
  materials: { pt: 'Materiais', en: 'Materials' },
};

export const PARAMS_DE_LISTAGEM: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string' },
    kind: { type: 'string', enum: TIPOS_DE_ELEMENTO },
    bbox: {
      type: 'object',
      properties: {
        minX: { type: 'number' },
        minY: { type: 'number' },
        maxX: { type: 'number' },
        maxY: { type: 'number' },
      },
      required: ['minX', 'minY', 'maxX', 'maxY'],
      additionalProperties: false,
    },
    offset: { type: 'number', minimum: 0 },
    limit: { type: 'number', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO },
  },
  additionalProperties: false,
};

export const PARAMS_DE_TIPO: ParamSchema = {
  type: 'object',
  properties: { category: { type: 'string', enum: CATEGORIAS_DE_TIPO } },
  additionalProperties: false,
};

export const PARAMS_DE_ID: ParamSchema = {
  type: 'object',
  properties: { id: { type: 'string' } },
  required: ['id'],
  additionalProperties: false,
};

export const PARAMS_DE_SELECAO: ParamSchema = {
  type: 'object',
  properties: { detalhe: { type: 'boolean', default: true } },
  additionalProperties: false,
};

export interface LinhaDeElemento {
  id: Id;
  kind: Element['kind'];
  levelId?: Id;
  label?: string;
  mark?: string;
  typeId?: Id;
  x?: number;
  y?: number;
}

export interface TipoResumido {
  id: Id;
  name: string;
  code?: string;
  /** Paredes: soma das camadas, em metros. */
  espessura?: number;
  /** Aberturas: vão do tipo, em metros. */
  largura?: number;
  altura?: number;
}

export function texto(valor: JsonValue | undefined, campo: string): string {
  if (typeof valor !== 'string' || !valor.trim()) throw new ActionError('invalid_params', `"${campo}" deve ser texto não vazio`);
  return valor;
}

export function numero(valor: JsonValue | undefined, campo: string): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um número finito`);
  }
  return valor;
}

export function inteiro(valor: JsonValue | undefined, campo: string, minimo: number, maximo: number): number {
  const n = numero(valor, campo);
  if (!Number.isInteger(n) || n < minimo || n > maximo) {
    throw new ActionError('invalid_params', `"${campo}" deve ser inteiro entre ${minimo} e ${maximo}`);
  }
  return n;
}

function objeto(valor: JsonValue | undefined, campo: string): Readonly<Record<string, JsonValue>> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um objeto`);
  }
  return valor;
}

export function emLista<U extends string>(valor: string, lista: readonly U[]): valor is U {
  return (lista as readonly string[]).includes(valor);
}

export function paginacao(params: Readonly<Record<string, JsonValue>>): { offset: number; limit: number } {
  const offset = params.offset === undefined ? 0 : inteiro(params.offset, 'offset', 0, 1_000_000);
  const limit = params.limit === undefined ? LIMITE_PADRAO : inteiro(params.limit, 'limit', 1, LIMITE_MAXIMO);
  return { offset, limit };
}

export function caixa(valor: JsonValue | undefined): Caixa | null {
  if (valor === undefined) return null;
  const b = objeto(valor, 'bbox');
  const minX = numero(b.minX, 'bbox.minX');
  const minY = numero(b.minY, 'bbox.minY');
  const maxX = numero(b.maxX, 'bbox.maxX');
  const maxY = numero(b.maxY, 'bbox.maxY');
  if (minX > maxX || minY > maxY) throw new ActionError('invalid_params', '"bbox" invertida (min > max)');
  return { minX, minY, maxX, maxY };
}

function dentro(p: Ponto, b: Caixa): boolean {
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

function centroide(pontos: readonly Ponto[]): Ponto | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const p of pontos) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    x += p.x;
    y += p.y;
    n += 1;
  }
  return n > 0 ? { x: x / n, y: y / n } : null;
}

export function nivelDoElemento(e: Element, p: Project): Id | undefined {
  if (isOpening(e)) {
    const hospedeiro = p.elements[e.hostId];
    return isWall(hospedeiro) ? hospedeiro.levelId : undefined;
  }
  const talvez = e as Element & { levelId?: Id };
  return talvez.levelId;
}

/** Ponto de referência em planta. Kinds sem ponto barato ficam sem âncora (e saem do filtro por `bbox`). */
function ancora(e: Element, p: Project): Ponto | null {
  switch (e.kind) {
    case 'wall': {
      if (e.sag) {
        const dx = e.b.x - e.a.x;
        const dy = e.b.y - e.a.y;
        const len = Math.hypot(dx, dy) || 1;
        return { x: (e.a.x + e.b.x) / 2 - (dy / len) * e.sag, y: (e.a.y + e.b.y) / 2 + (dx / len) * e.sag };
      }
      return { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    }
    case 'door':
    case 'window': {
      const hospedeiro = p.elements[e.hostId];
      if (!isWall(hospedeiro)) return null;
      const dx = hospedeiro.b.x - hospedeiro.a.x;
      const dy = hospedeiro.b.y - hospedeiro.a.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: hospedeiro.a.x + (dx / len) * e.offset, y: hospedeiro.a.y + (dy / len) * e.offset };
    }
    case 'floor':
    case 'slab':
    case 'ceiling':
    case 'roof':
      return centroide(e.boundary);
    case 'terrainRegion':
      return centroide(e.contorno);
    case 'room':
      return e.point;
    case 'component':
    case 'furniture':
      return { x: e.x, y: e.y };
    case 'generic':
      return e.outline ? centroide(e.outline) : null;
    default:
      return null;
  }
}

function rotulo(e: Element): string | undefined {
  if ('mark' in e && typeof e.mark === 'string' && e.mark.trim()) return e.mark;
  if ('name' in e && typeof e.name === 'string' && e.name.trim()) return e.name;
  return undefined;
}

export function linhaDeElemento(e: Element, p: Project): LinhaDeElemento {
  const levelId = nivelDoElemento(e, p);
  const label = rotulo(e);
  const pto = ancora(e, p);
  const talvez = e as Element & { mark?: string; typeId?: Id };
  return {
    id: e.id,
    kind: e.kind,
    ...(levelId ? { levelId } : {}),
    ...(label ? { label } : {}),
    ...(talvez.mark ? { mark: talvez.mark } : {}),
    ...(talvez.typeId ? { typeId: talvez.typeId } : {}),
    ...(pto ? { x: pto.x, y: pto.y } : {}),
  };
}

export function elementosFiltrados(
  p: Project,
  filtro: { levelId?: Id; kind?: string; bbox?: Caixa | null },
): LinhaDeElemento[] {
  const linhas: LinhaDeElemento[] = [];
  for (const e of Object.values(p.elements)) {
    if (filtro.levelId !== undefined && nivelDoElemento(e, p) !== filtro.levelId) continue;
    if (filtro.kind !== undefined && e.kind !== filtro.kind) continue;
    if (filtro.bbox) {
      const pto = ancora(e, p);
      if (!pto || !dentro(pto, filtro.bbox)) continue;
    }
    linhas.push(linhaDeElemento(e, p));
  }
  linhas.sort((a, b) => a.id.localeCompare(b.id));
  return linhas;
}

export function tiposDoProjeto(
  p: Project,
  categoria: CategoriaDeTipo,
): Readonly<Record<string, TipoResumido>> {
  const mapas: Readonly<Record<CategoriaDeTipo, Readonly<Record<string, unknown>> | undefined>> = {
    walls: p.wallTypes,
    floors: p.floorTypes,
    slabs: p.slabTypes,
    ceilings: p.ceilingTypes,
    roofs: p.roofTypes,
    stairs: p.stairTypes,
    ramps: p.rampTypes,
    railings: p.tiposGuardaCorpo,
    openings: p.openingTypes,
    columns: p.columnTypes,
    beams: p.beamTypes,
    footings: p.footingTypes,
    materials: p.materials,
  };
  const fonte = mapas[categoria] ?? {};
  const saida: Record<string, TipoResumido> = {};
  for (const [id, bruto] of Object.entries(fonte)) {
    const tipo = bruto as { name?: string; code?: string; width?: number; height?: number };
    if (typeof tipo?.name !== 'string') continue;
    // A parede cortina não tem camadas: a espessura é a profundidade dela.
    const espessura = categoria === 'walls' ? wallThicknessOf(bruto as WallType) : 0;
    saida[id] = {
      id,
      name: tipo.name,
      ...(typeof tipo.code === 'string' ? { code: tipo.code } : {}),
      ...(espessura > 0 ? { espessura: Math.round(espessura * 10000) / 10000 } : {}),
      ...(categoria === 'openings' && typeof tipo.width === 'number' ? { largura: tipo.width } : {}),
      ...(categoria === 'openings' && typeof tipo.height === 'number' ? { altura: tipo.height } : {}),
    };
  }
  return saida;
}

function categoriasDoKind(kind: Element['kind']): CategoriaDeTipo[] {
  switch (kind) {
    case 'wall': return ['walls'];
    case 'floor': return ['floors'];
    case 'slab': return ['slabs'];
    case 'ceiling': return ['ceilings'];
    case 'roof': return ['roofs'];
    case 'stair': return ['stairs'];
    case 'ramp': return ['ramps'];
    case 'railing': return ['railings'];
    case 'door':
    case 'window': return ['openings'];
    case 'column': return ['columns'];
    case 'beam': return ['beams'];
    case 'footing': return ['footings'];
    default: return [];
  }
}

export function tipoDoElemento(e: Element, p: Project): TipoResumido | null {
  const typeId = (e as Element & { typeId?: Id }).typeId;
  if (!typeId) return null;
  for (const categoria of categoriasDoKind(e.kind)) {
    const tipo = tiposDoProjeto(p, categoria)[typeId];
    if (tipo) return tipo;
  }
  return null;
}

export function nivelDe(
  p: Project,
  id: Id | undefined,
): { id: Id; name: string; elevation: number } | null {
  if (!id) return null;
  const nivel = p.levels.find((l) => l.id === id);
  return nivel ? { id: nivel.id, name: nivel.name, elevation: nivel.elevation } : null;
}

export function ordenarNiveis(p: Project): Project['levels'] {
  return [...p.levels].sort((a, b) => a.elevation - b.elevation || a.name.localeCompare(b.name));
}

export function contagemPorKind(p: Project): Array<{ kind: string; count: number }> {
  const contagem = new Map<string, number>();
  for (const e of Object.values(p.elements)) contagem.set(e.kind, (contagem.get(e.kind) ?? 0) + 1);
  return [...contagem.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([kind, count]) => ({ kind, count }));
}

export function contagemPorNivel(p: Project): ReadonlyMap<Id, number> {
  const porNivel = new Map<Id, number>();
  for (const e of Object.values(p.elements)) {
    const id = nivelDoElemento(e, p);
    if (id) porNivel.set(id, (porNivel.get(id) ?? 0) + 1);
  }
  return porNivel;
}
