/* eslint-disable max-lines -- regras, índices e geometria da armadura de apoio/balanço da laje no mesmo módulo puro. */
import { afastarDasBordas, bordasDaLaje, bordasParalelas } from './lajeBordasCobrimento.ts';
import type { Vec2 } from '@hestia/geom';
import type { ArmaduraDef } from './armadura.ts';
import { beamElevationSpan, findBeamType } from './beam.ts';
import { cosSenDirecao, grausDirecaoLaje } from './direcaoLaje.ts';
import { barraSoSobreViga, lajeComVaosEfetivos, vigasDeApoioDaLaje } from './lajeSobreViga.ts';
import { levelElevation } from './queries.ts';
import { slabRiseAt, slabsOnLevel } from './slab.ts';
import { faixaEstrutural } from './wallType.ts';
import {
  isBeam,
  type ApoioBordaLaje,
  type ArmaduraApoioLaje,
  type ArmaduraBalancoLaje,
  type Id,
  type Project,
  type Slab,
  type SlabType,
} from './types.ts';

export type LadoApoioLaje = 'eixo' | 'face';

/** Comprimento padrão da perna dentro da viga quando o campo opcional não é informado (m). */
export const PERNA_APOIO_LAJE_M = 0.1;

/** Ponto de partida editável da armadura superior sobre uma borda de laje apoiada em viga. */
export const ARMADURA_APOIO_LAJE_INICIAL = {
  bitolaMm: 8,
  espacamentoCm: 15,
  esquerdaM: 0.5,
  direitaM: 0.5,
} as const;

/** Ponto de partida editável do balanço: principal superior + distribuição. */
export const ARMADURA_BALANCO_LAJE_INICIAL = {
  bitolaMm: 8,
  espacamentoCm: 15,
  dentroPainelM: 0.5,
  dobraPontaM: 0.05,
  distBitolaMm: 6.3,
  distEspacamentoCm: 20,
} as const;

export function valoresIniciaisArmaduraApoioLaje(tipo: LadoApoioLaje): { bitolaMm: number; espacamentoCm: number; esquerdaM: number; direitaM: number } {
  return {
    ...ARMADURA_APOIO_LAJE_INICIAL,
    ...(tipo === 'face' ? { direitaM: 0 } : {}),
  };
}

export function valoresIniciaisArmaduraBalancoLaje(): ArmaduraBalancoLaje {
  return { ...ARMADURA_BALANCO_LAJE_INICIAL };
}

const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Valida a lista opcional `armadurasApoio` da laje. Nunca lança. */
export function validarArmadurasApoioLaje(v: unknown): string | null {
  if (v === undefined) return null;
  if (!Array.isArray(v)) return 'armadurasApoio deve ser uma lista.';
  for (const item of v as Array<Partial<ArmaduraApoioLaje>>) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return 'armadurasApoio: item inválido.';
    if (![item.bitolaMm, item.espacamentoCm, item.esquerdaM, item.direitaM].every(finito)) {
      return 'armadurasApoio: valores numéricos inválidos.';
    }
    if (!(item.bitolaMm! > 0 && item.bitolaMm! <= 40) || !(item.espacamentoCm! >= 5 && item.espacamentoCm! <= 50)) {
      return 'armadurasApoio: bitola e espaçamento fora da faixa.';
    }
    if (item.esquerdaM! < 0 || item.direitaM! < 0) return 'armadurasApoio: comprimentos não podem ser negativos.';
    if (item.pernaM !== undefined && (!finito(item.pernaM) || item.pernaM < 0)) return 'armadurasApoio: perna inválida.';
    if (item.camada !== undefined && (!Number.isInteger(item.camada) || item.camada < 0)) return 'armadurasApoio: camada inválida.';
    if (item.borda !== undefined && (!Number.isInteger(item.borda) || item.borda < 0)) return 'armadurasApoio: borda inválida.';
    if (item.vigaId !== undefined && typeof item.vigaId !== 'string') return 'armadurasApoio: viga inválida.';
    if (item.vizinhoId !== undefined && typeof item.vizinhoId !== 'string') return 'armadurasApoio: vizinho inválido.';
  }
  return null;
}

/** Valida o campo opcional `armaduraBalanco` da laje. Nunca lança. */
export function validarArmaduraBalancoLaje(v: unknown): string | null {
  if (v === undefined) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'armaduraBalanco deve ser um objeto.';
  const b = v as Partial<Slab['armaduraBalanco']> & Record<string, unknown>;
  if (![b.bitolaMm, b.espacamentoCm, b.dentroPainelM, b.dobraPontaM, b.distBitolaMm, b.distEspacamentoCm].every(finito)) {
    return 'armaduraBalanco: valores numéricos inválidos.';
  }
  if (!(b.bitolaMm! > 0 && b.bitolaMm! <= 40) || !(b.distBitolaMm! > 0 && b.distBitolaMm! <= 40)) {
    return 'armaduraBalanco: bitola fora da faixa.';
  }
  if (!(b.espacamentoCm! >= 5 && b.espacamentoCm! <= 50) || !(b.distEspacamentoCm! >= 5 && b.distEspacamentoCm! <= 50)) {
    return 'armaduraBalanco: espaçamento fora da faixa.';
  }
  if (b.dentroPainelM! < 0 || b.dobraPontaM! < 0) return 'armaduraBalanco: comprimentos não podem ser negativos.';
  if (b.pernaM !== undefined && (!finito(b.pernaM) || b.pernaM < 0)) return 'armaduraBalanco: perna inválida.';
  return null;
}

/** Troca, inclui ou remove (`null`) a armadura do apoio; devolve lista nova. */
export function comArmaduraNoApoioLaje(
  lista: readonly NonNullable<Slab['armadurasApoio']>[number][] | undefined,
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'> & { vizinhoId?: Id },
  nova: NonNullable<Slab['armadurasApoio']>[number] | null,
): NonNullable<Slab['armadurasApoio']> {
  const vizinho = nova ? nova.vizinhoId : apoio.vizinhoId;
  const mesmo = (n: { borda?: number; vigaId?: Id; vizinhoId?: Id }): boolean => {
    if (n.vizinhoId !== vizinho) return false;
    return apoio.vigaId !== undefined && n.vigaId === apoio.vigaId ? true : n.borda === apoio.borda && (n.vigaId === undefined || apoio.vigaId === undefined);
  };
  const resto = [...(lista ?? [])].filter((n) => !mesmo(n));
  if (!nova) return resto;
  return [
    ...resto,
    {
      ...nova,
      borda: apoio.borda,
      ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
      ...(vizinho !== undefined ? { vizinhoId: vizinho } : {}),
    },
  ].sort(
    (a, b) =>
      (a.borda ?? 0) - (b.borda ?? 0) ||
      (a.vizinhoId === undefined ? 1 : 0) - (b.vizinhoId === undefined ? 1 : 0),
  );
}

/** Remove todos os itens de um apoio (geral e por vizinho) da lista; devolve lista nova. */
export function semArmaduraNoApoioLaje(
  lista: readonly NonNullable<Slab['armadurasApoio']>[number][] | undefined,
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>,
): NonNullable<Slab['armadurasApoio']> {
  const mesmoBase = (n: { borda?: number; vigaId?: Id }): boolean =>
    apoio.vigaId !== undefined && n.vigaId === apoio.vigaId ? true : n.borda === apoio.borda && (n.vigaId === undefined || apoio.vigaId === undefined);
  return [...(lista ?? [])].filter((n) => !mesmoBase(n));
}

export interface ApoioArmaduraLaje {
  apoio: ApoioBordaLaje;
  item: NonNullable<Slab['armadurasApoio']>[number];
  explicito: boolean;
}

export interface ItemApoioLajeEfetivo {
  item: NonNullable<Slab['armadurasApoio']>[number];
  explicito: boolean;
}

function combinaApoio(item: { borda?: number; vigaId?: Id }, apoio: ApoioBordaLaje): boolean {
  if (item.vigaId !== undefined && apoio.vigaId !== undefined) return item.vigaId === apoio.vigaId;
  return item.borda === apoio.borda;
}

function itemInicialDeApoio(apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>): ArmaduraApoioLaje {
  return {
    ...valoresIniciaisArmaduraApoioLaje(apoio.tipo === 'face' ? 'face' : 'eixo'),
    borda: apoio.borda,
    ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
  };
}

/**
 * Valor de um trecho: primeiro o item do par (com `vizinhoId`), depois o item geral da viga, depois o ponto de partida.
 * `explicito` indica item próprio gravado na laje (par ou geral); o ponto de partida não é explícito.
 */
export function itemArmaduraApoioLaje(
  slab: Slab,
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>,
  vizinhoId?: Id,
): ItemApoioLajeEfetivo {
  if (slab.armadurasApoio !== undefined) {
    const itens = slab.armadurasApoio.filter((x) => combinaApoio(x, apoio));
    if (vizinhoId !== undefined) {
      const par = itens.find((x) => x.vizinhoId === vizinhoId);
      if (par) return { item: par, explicito: true };
    }
    const geral = itens.find((x) => x.vizinhoId === undefined);
    if (geral) return { item: geral, explicito: true };
  }
  return { item: itemInicialDeApoio(apoio), explicito: false };
}

/** Itens efetivos de armadura de apoio: os explícitos quando o campo existe, senão o ponto de partida de cada borda apoiada. */
export function armadurasEfetivasApoioLaje(slab: Slab): ApoioArmaduraLaje[] {
  const apoios = slab.apoiosBorda ?? [];
  if (slab.armadurasApoio !== undefined) {
    const out: ApoioArmaduraLaje[] = [];
    for (const apoio of apoios) {
      if (apoio.tipo === 'livre') continue;
      const itens = slab.armadurasApoio.filter((x) => combinaApoio(x, apoio));
      if (itens.length === 0) continue;
      const item = itens.find((x) => x.vizinhoId === undefined) ?? itens[0]!;
      out.push({ apoio, item, explicito: true });
    }
    return out;
  }
  return apoios
    .filter((a) => a.tipo !== 'livre')
    .map((apoio) => ({
      apoio,
      item: itemInicialDeApoio(apoio),
      explicito: false,
    }));
}

export function lajeTemArmaduraApoio(slab: {
  kind: string;
  apoiosBorda?: readonly ApoioBordaLaje[];
  armadurasApoio?: readonly ArmaduraApoioLaje[];
  balanco?: boolean;
}): boolean {
  if (slab.balanco === true) return true;
  if (slab.armadurasApoio !== undefined) return slab.armadurasApoio.length > 0;
  return (slab.apoiosBorda ?? []).some((a) => a.tipo !== 'livre');
}

/** Envoltório de armadura da laje para validação de comandos (mesmo nome usado no plugin). */
export function validarCamposArmaduraApoioLaje(patch: { armadurasApoio?: unknown; armaduraBalanco?: unknown }): string | null {
  if ('armadurasApoio' in patch) {
    const erro = validarArmadurasApoioLaje(patch.armadurasApoio);
    if (erro) return erro;
  }
  if ('armaduraBalanco' in patch) {
    const erro = validarArmaduraBalancoLaje(patch.armaduraBalanco);
    if (erro) return erro;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Índice e geometria (compartilhados pela geração e pelo cache)
// ---------------------------------------------------------------------------------------------------------------------

export interface ApoioIndexadoLaje {
  slab: Slab;
  apoio: ApoioBordaLaje;
}

interface IndiceApoiosCache {
  indice: Map<Id, ApoioIndexadoLaje[]>;
  total: number;
  slabs: Array<{ id: Id; slab: Slab }>;
}

const INDICE_APOIOS = new WeakMap<object, IndiceApoiosCache>();

function indiceDeApoios(project: Project): Map<Id, ApoioIndexadoLaje[]> {
  const chave = project.elements as object;
  const salvo = INDICE_APOIOS.get(chave);
  const total = Object.keys(project.elements).length;
  if (
    salvo &&
    salvo.total === total &&
    salvo.slabs.every(({ id, slab }) => project.elements[id] === slab)
  ) {
    return salvo.indice;
  }
  const indice = new Map<Id, ApoioIndexadoLaje[]>();
  const slabs: Array<{ id: Id; slab: Slab }> = [];
  for (const e of Object.values(project.elements)) {
    if (!e || e.kind !== 'slab') continue;
    slabs.push({ id: e.id, slab: e });
    for (const apoio of e.apoiosBorda ?? []) {
      if (apoio.tipo === 'livre' || !apoio.vigaId) continue;
      const l = indice.get(apoio.vigaId) ?? [];
      l.push({ slab: e, apoio });
      indice.set(apoio.vigaId, l);
    }
  }
  INDICE_APOIOS.set(chave, { indice, total, slabs });
  return indice;
}

export interface GeometriaApoioLaje {
  a: Vec2;
  b: Vec2;
  u: Vec2;
  nInt: Vec2;
  comprimento: number;
  areaSinal: number;
}

export function geometriaDaBorda(slab: Slab, borda: number): GeometriaApoioLaje | null {
  const n = slab.boundary.length;
  if (!Number.isInteger(borda) || borda < 0 || borda >= n) return null;
  const a = slab.boundary[borda]!;
  const b = slab.boundary[(borda + 1) % n]!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const comprimento = Math.hypot(dx, dy);
  if (!(comprimento > 1e-9)) return null;
  const u = { x: dx / comprimento, y: dy / comprimento };
  let areaSinal = 0;
  for (let i = 0; i < n; i++) {
    const p = slab.boundary[i]!;
    const q = slab.boundary[(i + 1) % n]!;
    areaSinal += p.x * q.y - q.x * p.y;
  }
  const esquerda = { x: -u.y, y: u.x };
  const nInt = areaSinal >= 0 ? esquerda : { x: -esquerda.x, y: -esquerda.y };
  return { a, b, u, nInt, comprimento, areaSinal };
}

function projecao(q: Vec2, origem: Vec2, dir: Vec2): number {
  return (q.x - origem.x) * dir.x + (q.y - origem.y) * dir.y;
}

/** Borda de apoio mais longa do painel em balanço (a viga do apoio do painel), ou `null`. */
export function bordaBalancoLaje(slab: Pick<Slab, 'balanco' | 'apoiosBorda' | 'boundary'>): number | null {
  if (slab.balanco !== true) return null;
  let melhor: { borda: number; comprimento: number } | null = null;
  for (const a of slab.apoiosBorda ?? []) {
    if (a.tipo === 'livre') continue;
    const g = geometriaDaBorda(slab as Slab, a.borda);
    if (!g) continue;
    if (!melhor || g.comprimento > melhor.comprimento) melhor = { borda: a.borda, comprimento: g.comprimento };
  }
  return melhor?.borda ?? null;
}

export interface VizinhoApoioLaje {
  slab: Slab;
  apoio: ApoioBordaLaje;
  /** Intervalo ao longo da borda do dono (m, medido do ponto `a`). */
  de: number;
  ate: number;
  sobreposicao: number;
}

/** Lajes do lado oposto da mesma viga, com a borda sobreposta à borda do dono. */
export function vizinhosDoApoioLaje(project: Project, slab: Slab, apoio: ApoioBordaLaje): VizinhoApoioLaje[] {
  if (!apoio.vigaId) return [];
  const geo = geometriaDaBorda(slab, apoio.borda);
  if (!geo) return [];
  const candidatos = indiceDeApoios(project).get(apoio.vigaId) ?? [];
  const out: VizinhoApoioLaje[] = [];
  for (const c of candidatos) {
    if (c.slab.id === slab.id) continue;
    const g = geometriaDaBorda(c.slab, c.apoio.borda);
    if (!g) continue;
    const da0 = projecao(g.a, geo.a, geo.u);
    const da1 = projecao(g.b, geo.a, geo.u);
    const lo = Math.max(0, Math.min(da0, da1));
    const hi = Math.min(geo.comprimento, Math.max(da0, da1));
    const sobreposicao = hi - lo;
    if (!(sobreposicao > 0.02)) continue;
    // A borda vizinha precisa estar na mesma reta (a mesma viga) e a laje do lado oposto.
    const nDistA = Math.abs(projecao(g.a, geo.a, geo.nInt));
    const nDistB = Math.abs(projecao(g.b, geo.a, geo.nInt));
    if (Math.max(nDistA, nDistB) > 0.06) continue;
    if (g.nInt.x * geo.nInt.x + g.nInt.y * geo.nInt.y > -0.5) continue;
    out.push({ slab: c.slab, apoio: c.apoio, de: lo, ate: hi, sobreposicao });
  }
  return out;
}

export function topoDaLajeEm(project: Project, slab: Slab, pt: Vec2): number {
  // Topo do concreto: o que fica acima da estrutura (contrapiso, revestimento) não recebe barra.
  const tipo = project.slabTypes[slab.typeId] as SlabType | undefined;
  const recuo = tipo ? faixaEstrutural(tipo).recuo : 0;
  return levelElevation(project, slab.levelId) + slab.heightOffset - recuo + slabRiseAt(slab.slope, pt);
}

/**
 * Faixa (m, medida do topo do concreto) ocupada pelas barras superiores de apoio e balanço. Elas ficam por cima, no
 * cobrimento; a malha superior do tipo passa logo abaixo delas. Sem barra de apoio, 0.
 */
export function faixaDasNegativasLaje(project: Project, slab: Slab): number {
  const bitolas = armadurasEfetivasApoioLaje(slab).map((a) => a.item.bitolaMm);
  if (slab.balanco === true) bitolas.push((slab.armaduraBalanco ?? ARMADURA_BALANCO_LAJE_INICIAL).bitolaMm);
  if (bitolas.length === 0) return 0;
  return coberturaDaLaje(slab, project.slabTypes[slab.typeId] as SlabType | undefined) + Math.max(...bitolas) / 1000;
}

function copiaSlabTopo(project: Project, slab: Slab, pt: Vec2): number {
  return topoDaLajeEm(project, slab, pt);
}

/**
 * Rebaixo entre os dois painéis no ponto: degrau no concreto que a barra contínua não absorve. Só o contrapiso de
 * espessura diferente, com o piso acabado no mesmo nível, até 2 cm, não interrompe a barra.
 */
function haRebaixo(project: Project, a: Slab, b: Slab, pt: Vec2): boolean {
  const degrau = Math.abs(topoDaLajeEm(project, a, pt) - topoDaLajeEm(project, b, pt));
  const acabado = Math.abs(a.heightOffset + slabRiseAt(a.slope, pt) - b.heightOffset - slabRiseAt(b.slope, pt));
  return degrau > 0.02 || (degrau > 0.005 && acabado > 0.005);
}

/** Faixas da linha `origem + u * t` (0..comprimento) fora das vigas paralelas à direção das barras, com a margem aplicada nas pontas. */
export function faixasDeDistribuicaoLaje(
  project: Project,
  slab: Slab,
  origem: Vec2,
  u: Vec2,
  comprimento: number,
  dirBarras: Vec2,
  margem: number,
): Array<[number, number]> {
  let faixas: Array<[number, number]> = [[0, comprimento]];
  const vistas = new Set<Id>();
  for (const apoio of slab.apoiosBorda ?? []) {
    if (apoio.tipo === 'livre' || !apoio.vigaId || vistas.has(apoio.vigaId)) continue;
    vistas.add(apoio.vigaId);
    const viga = project.elements[apoio.vigaId];
    if (!viga || !isBeam(viga) || viga.levelId !== slab.levelId) continue;
    const tipo = findBeamType(project, viga.typeId);
    if (!(tipo.width > 0)) continue;
    const dx = viga.b.x - viga.a.x;
    const dy = viga.b.y - viga.a.y;
    const l = Math.hypot(dx, dy);
    if (!(l > 1e-9)) continue;
    const vx = dx / l;
    const vy = dy / l;
    if (Math.abs(vx * dirBarras.x + vy * dirBarras.y) < 0.995) continue;
    const nx = -vy * (tipo.width / 2);
    const ny = vx * (tipo.width / 2);
    const poly = [
      { x: viga.a.x + nx, y: viga.a.y + ny },
      { x: viga.b.x + nx, y: viga.b.y + ny },
      { x: viga.b.x - nx, y: viga.b.y - ny },
      { x: viga.a.x - nx, y: viga.a.y - ny },
    ];
    const ts = poly.map((q) => (q.x - origem.x) * u.x + (q.y - origem.y) * u.y);
    const lo = Math.min(...ts);
    const hi = Math.max(...ts);
    if (!(hi > 1e-9 && lo < comprimento - 1e-9)) continue;
    const corta: Array<[number, number]> = [];
    for (const [a, b] of faixas) {
      if (hi <= a + 1e-9 || lo >= b - 1e-9) {
        corta.push([a, b]);
        continue;
      }
      if (lo > a + 1e-7) corta.push([a, Math.min(b, lo)]);
      if (hi < b - 1e-7) corta.push([Math.max(a, hi), b]);
    }
    faixas = corta;
  }
  const out: Array<[number, number]> = [];
  for (const [a, b] of faixas) {
    if (!(b - a > 1e-6)) continue;
    if (b - a > 2 * margem + 1e-6) out.push([a + margem, b - margem]);
    else if (b - a > 1e-6) out.push([(a + b) / 2, (a + b) / 2]);
  }
  return out;
}

export interface DepsArmaduraApoioLaje {
  itens: unknown[];
}

function depDaBorda(project: Project, slab: Slab, apoio: ApoioBordaLaje): unknown[] {
  const deps: unknown[] = [slab.id, slab.levelId, slab.heightOffset, slab.boundary, slab.slope, slab.typeId, slab.apoiosBorda];
  if (apoio.vigaId) {
    const viga = project.elements[apoio.vigaId];
    if (isBeam(viga)) {
      const tipo = findBeamType(project, viga.typeId);
      deps.push(viga.id, viga.a, viga.b, viga.typeId, viga.zOffset, viga.levelId, viga.justify, viga.sag ?? 0, tipo);
    }
  }
  return deps;
}

/** Dependências externas da armadura de apoio/balanço (para o cache por elemento). */
export function dependenciasArmaduraApoioLaje(project: Project, slab: Slab): unknown[] {
  const deps: unknown[] = [slab.armadurasApoio, slab.armaduraBalanco, slab.balanco];
  const bordasComItem = new Set<number>();
  for (const { apoio } of armadurasEfetivasApoioLaje(slab)) {
    bordasComItem.add(apoio.borda);
    deps.push(...depDaBorda(project, slab, apoio));
    for (const v of vizinhosDoApoioLaje(project, slab, apoio)) {
      deps.push(
        v.slab.id,
        v.slab.levelId,
        v.slab.heightOffset,
        v.slab.slope,
        v.slab.boundary,
        v.slab.typeId,
        v.apoio.borda,
        v.slab.armadurasApoio,
      );
    }
  }
  for (const apoio of slab.apoiosBorda ?? []) {
    if (apoio.tipo === 'livre' || bordasComItem.has(apoio.borda)) continue;
    deps.push(...depDaBorda(project, slab, apoio));
  }
  return deps;
}

export interface BarraAdicionalLaje {
  regra: ArmaduraDef;
  face: 'superior';
  pontos: [number, number, number][];
  camada?: number;
}

type P3 = [number, number, number];

function coalescePush(lista: P3[], p: P3): void {
  const ult = lista[lista.length - 1];
  if (ult && Math.hypot(ult[0] - p[0], ult[1] - p[1], ult[2] - p[2]) < 1e-9) return;
  lista.push(p);
}

function estacoesPorEspacamento(inicio: number, fim: number, espacamentoM: number): number[] {
  const span = fim - inicio;
  if (!(span > 1e-9)) return [];
  const sp = Math.max(1e-4, espacamentoM);
  const n = Math.max(1, Math.ceil(span / sp));
  return Array.from({ length: n + 1 }, (_, i) => inicio + (span * i) / n);
}

function pontoDentroAnel(pt: Vec2, ring: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

function pontoNaLaje(slab: Slab, pt: Vec2): boolean {
  if (!pontoDentroAnel(pt, slab.boundary)) return false;
  return !(slab.holes ?? []).some((h) => pontoDentroAnel(pt, h));
}

function distPontoSegmentoXY(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function pontoNaLajeComMargem(slab: Slab, pt: Vec2, margem: number): boolean {
  if (!pontoNaLaje(slab, pt)) return false;
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      if (distPontoSegmentoXY(pt, ring[i]!, ring[(i + 1) % ring.length]!) < margem - 1e-6) return false;
    }
  }
  return true;
}

/** Maior extensão de uma barra entrando no painel (sentido `dir`) que termina dentro do concreto menos `margem`. */
function extensaoNoPainel(
  slab: Slab,
  origem: Vec2,
  dir: Vec2,
  desejado: number,
  margem: number,
  viga: DadosViga | null,
): number {
  const des = Math.max(0, desejado);
  if (!(des > 1e-6)) return 0;
  const saida = sairDaLaje(slab, origem, dir);
  const max = saida === null ? des : Math.max(0, saida - margem);
  const cand = Math.min(des, max);
  if (!(cand > 1e-6)) return 0;
  const pt = { x: origem.x + dir.x * cand, y: origem.y + dir.y * cand };
  if (pontoNaLajeComMargem(slab, pt, margem)) return cand;
  if (viga && cand <= viga.largura / 2 - margem + 1e-9) return cand;
  // Estação a menos de um cobrimento ao lado de um vão: a ponta recua como a das barras que dão no vão.
  let recuada = cand;
  for (const lado of [margem, -margem]) {
    const q = { x: origem.x - dir.y * lado, y: origem.y + dir.x * lado };
    if (!pontoNaLaje(slab, { x: q.x + dir.x * 1e-3, y: q.y + dir.y * 1e-3 })) continue;
    const borda = sairDaLaje(slab, q, dir);
    if (borda !== null && borda - margem > 1e-6) recuada = Math.min(recuada, borda - margem);
  }
  if (recuada < cand && pontoNaLajeComMargem(slab, { x: origem.x + dir.x * recuada, y: origem.y + dir.y * recuada }, margem)) return recuada;
  return 0;
}

/** Ponto sobre o anel (contorno ou furo) do painel, com tolerância. */
function pontoNaBordaDoAnel(slab: Slab, pt: Vec2, tol = 1e-6): boolean {
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      if (distPontoSegmentoXY(pt, ring[i]!, ring[(i + 1) % ring.length]!) <= tol) return true;
    }
  }
  return false;
}

/**
 * Extensão da barra no painel vizinho. Quando a estação cai na divisa entre dois painéis, o caminho fica sobre a
 * aresta do vizinho; vale o painel que tem concreto de um dos lados da divisa.
 */
function extensaoVizinho(
  project: Project,
  slab: Slab,
  origem: Vec2,
  dir: Vec2,
  desejado: number,
  margem: number,
  viga: DadosViga | null,
): number {
  // A beirada ao lado de um vão é da viga: a barra do vizinho não entra nela.
  const efetiva = lajeComVaosEfetivos(project, slab);
  if (efetiva !== slab) return extensaoVizinho(project, efetiva, origem, dir, desejado, margem, viga);
  const direto = extensaoNoPainel(slab, origem, dir, desejado, margem, viga);
  // A estação pode cair a menos de um cobrimento da divisa (emenda de dois painéis sobre a viga do outro lado).
  if (!(desejado > 1e-6) || !pontoNaBordaDoAnel(slab, origem, margem)) return direto;
  const ahead = { x: origem.x + dir.x * 3 * margem, y: origem.y + dir.y * 3 * margem };
  if (!pontoNaBordaDoAnel(slab, ahead, margem)) return direto;
  // Divisão entre dois painéis: precisa de concreto dos dois lados da linha (não é a borda externa de um só painel).
  const perp = { x: -dir.y, y: dir.x };
  const delta = margem + 1e-3;
  const base = { x: origem.x + dir.x * 1e-3, y: origem.y + dir.y * 1e-3 };
  const qPos = { x: base.x + perp.x * delta, y: base.y + perp.y * delta };
  const qNeg = { x: base.x - perp.x * delta, y: base.y - perp.y * delta };
  const paineis = slabsOnLevel(project, slab.levelId);
  const temConcreto = (q: Vec2): boolean =>
    paineis.some((outro) => (outro.id === slab.id ? pontoNaLaje(slab, q) : pontoNaLaje(outro, q)));
  if (!temConcreto(qPos) || !temConcreto(qNeg)) return direto;
  const qAlvo = pontoNaLaje(slab, qPos) ? qPos : pontoNaLaje(slab, qNeg) ? qNeg : null;
  if (!qAlvo) return direto;
  const ext = extensaoNoPainel(slab, qAlvo, dir, desejado, margem, viga);
  return ext > 1e-6 ? ext : direto;
}

/** A estação está dentro da largura de uma viga paralela à barra (a barra de laje não é gerada ali). */
function estacaoEmVigaParalela(project: Project, slab: Slab, ponto: Vec2, dirBarra: Vec2): boolean {
  const vistas = new Set<string>();
  for (const apoio of slab.apoiosBorda ?? []) {
    if (apoio.tipo === 'livre' || !apoio.vigaId || vistas.has(apoio.vigaId)) continue;
    vistas.add(apoio.vigaId);
    const viga = project.elements[apoio.vigaId];
    if (!viga || !isBeam(viga) || viga.levelId !== slab.levelId) continue;
    const tipo = findBeamType(project, viga.typeId);
    if (!(tipo.width > 0)) continue;
    const dx = viga.b.x - viga.a.x;
    const dy = viga.b.y - viga.a.y;
    const comp = Math.hypot(dx, dy);
    if (!(comp > 1e-9)) continue;
    const ux = dx / comp;
    const uy = dy / comp;
    if (Math.abs(ux * dirBarra.x + uy * dirBarra.y) < 0.999) continue;
    const ex = ponto.x - viga.a.x;
    const ey = ponto.y - viga.a.y;
    if (Math.abs(ex * -uy + ey * ux) > tipo.width / 2 + 1e-6) continue;
    const ao = ex * ux + ey * uy;
    if (ao < -tipo.width / 2 - 1e-6 || ao > comp + tipo.width / 2 + 1e-6) continue;
    return true;
  }
  return false;
}

function intersecaoRaioSegmento(o: Vec2, dir: Vec2, a: Vec2, b: Vec2): { t: number; u: number } | null {
  const rx = dir.x;
  const ry = dir.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const qx = a.x - o.x;
  const qy = a.y - o.y;
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  if (u < -1e-7 || u > 1 + 1e-7) return null;
  return { t, u };
}

function sairDaLaje(slab: Slab, origem: Vec2, dir: Vec2): number | null {
  let best = Infinity;
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      const hit = intersecaoRaioSegmento(origem, dir, ring[i]!, ring[(i + 1) % ring.length]!);
      if (hit && hit.t > 1e-6 && hit.t < best) best = hit.t;
    }
  }
  return Number.isFinite(best) ? best : null;
}

function intervalosNaLinha(slab: Slab, origem: Vec2, dir: Vec2): Array<{ de: number; ate: number }> {
  const vals: number[] = [];
  for (const ring of [slab.boundary, ...(slab.holes ?? [])]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const hit = intersecaoRaioSegmento(origem, dir, a, b);
      if (hit) vals.push(hit.t);
    }
  }
  vals.sort((a, b) => a - b);
  const out: Array<{ de: number; ate: number }> = [];
  for (let i = 0; i + 1 < vals.length; i++) {
    const de = vals[i]!;
    const ate = vals[i + 1]!;
    if (!(ate - de > 1e-6)) continue;
    const mid = { x: origem.x + dir.x * ((de + ate) / 2), y: origem.y + dir.y * ((de + ate) / 2) };
    if (pontoNaLaje(slab, mid)) out.push({ de, ate });
  }
  return out;
}

function coberturaDaLaje(slab: Slab, tipo: SlabType | undefined): number {
  const mm = slab.recobrimentoMm ?? tipo?.recobrimentoMm ?? 25;
  return (typeof mm === 'number' && Number.isFinite(mm) && mm > 0 ? mm : 25) / 1000;
}

function espessuraEstruturalDaLaje(tipo: SlabType | undefined): number {
  if (!tipo) return 0.12;
  const faixa = faixaEstrutural(tipo);
  return faixa.espessura > 0 ? faixa.espessura : 0.12;
}

/** Distância máxima ao longo de `dir` a partir de `origem` que ainda fica no concreto do painel menos `margem`. */
function limiteNoConcreto(slab: Slab, origem: Vec2, dir: Vec2, margem: number): number {
  const saida = sairDaLaje(slab, origem, dir);
  if (saida === null) return Number.POSITIVE_INFINITY;
  return Math.max(0, saida - margem);
}

/** Mantém o Z da barra dentro do concreto do painel com o cobrimento e o raio informados. */
function limitarZNoPainel(
  project: Project,
  slab: Slab,
  pt: Vec2,
  cover: number,
  rad: number,
  zAlvo: number,
): number {
  const tipo = project.slabTypes[slab.typeId] as SlabType | undefined;
  const topo = topoDaLajeEm(project, slab, pt);
  const espessura = espessuraEstruturalDaLaje(tipo);
  const zMin = topo - espessura + cover + rad;
  const zMax = topo - cover - rad;
  if (zMin > zMax) return zAlvo;
  return Math.min(Math.max(zAlvo, zMin), zMax);
}

/** Encaixa o Z alvo na interseção dos cobrimentos dos painéis que a barra ocupa. */
function ajustarZEntrePaineis(
  project: Project,
  pt: Vec2,
  zAlvo: number,
  paineis: ReadonlyArray<{ slab: Slab; cover: number; rad: number }>,
): number {
  let lo = Number.NEGATIVE_INFINITY;
  let hi = Number.POSITIVE_INFINITY;
  for (const { slab, cover, rad } of paineis) {
    const tipo = project.slabTypes[slab.typeId] as SlabType | undefined;
    const topo = topoDaLajeEm(project, slab, pt);
    const espessura = espessuraEstruturalDaLaje(tipo);
    lo = Math.max(lo, topo - espessura + cover + rad);
    hi = Math.min(hi, topo - cover - rad);
  }
  return lo <= hi ? Math.min(Math.max(zAlvo, lo), hi) : zAlvo;
}

/** Perna dentro da viga: pedida (ou 10 cm padrão), limitada pela altura útil da viga menos cobrimentos. */
function pernaLimitada(
  pedida: number | undefined,
  zTopo: number,
  viga: DadosViga | null,
  cover: number,
  rad: number,
  fallbackFundo: number,
): number {
  const fundo = viga ? viga.z0 + cover + rad : fallbackFundo;
  const max = Math.max(0, zTopo - fundo);
  const desejada = pedida === undefined ? PERNA_APOIO_LAJE_M : Math.max(0, pedida);
  return Math.min(desejada, max);
}

function regraMalha(bitolaMm: number, espacamentoCm: number, recobrimentoMm: number, observacao: string): ArmaduraDef {
  return {
    papel: 'malha',
    face: 'superior',
    bitolaMm,
    espacamentoCm,
    recobrimentoMm,
    material: 'CA-50',
    observacao,
  };
}

interface DadosViga {
  largura: number;
  profundidade: number;
  z0: number;
  z1: number;
}

function dadosDaViga(project: Project, vigaId: Id | undefined): DadosViga | null {
  if (!vigaId) return null;
  const viga = project.elements[vigaId];
  if (!viga || !isBeam(viga)) return null;
  const tipo = findBeamType(project, viga.typeId);
  const span = beamElevationSpan(project, viga, tipo);
  return { largura: tipo.width, profundidade: span.depth, z0: span.z0, z1: span.z1 };
}

function chavePrioridade(slab: Slab, explicito: boolean): [number, number, string] {
  return [explicito ? 0 : 1, slab.order ?? 0, slab.id];
}

function menorChave(a: [number, number, string], b: [number, number, string]): boolean {
  if (a[0] !== b[0]) return a[0] < b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  return a[2] < b[2];
}

/** Barra reta na laje a partir da borda `p` (cobrimento e raio para dentro), com uma perna descendo para a viga. */
function barraAteAFace(
  project: Project,
  slab: Slab,
  p: Vec2,
  geo: GeometriaApoioLaje,
  item: ArmaduraApoioLaje,
  viga: DadosViga | null,
  cover: number,
  rad: number,
  espessura: number,
): P3[] | null {
  if (item.esquerdaM <= 1e-6) return null;
  const margem = cover + rad;
  const bend = { x: p.x + geo.nInt.x * margem, y: p.y + geo.nInt.y * margem };
  const comprimento = Math.min(item.esquerdaM, limiteNoConcreto(slab, bend, geo.nInt, margem));
  if (!(comprimento > 1e-6)) return null;
  const fim = { x: bend.x + geo.nInt.x * comprimento, y: bend.y + geo.nInt.y * comprimento };
  const zBend = copiaSlabTopo(project, slab, bend) - cover - rad;
  const pontos: P3[] = [
    [fim.x, fim.y, copiaSlabTopo(project, slab, fim) - cover - rad],
    [bend.x, bend.y, zBend],
  ];
  const fundo = copiaSlabTopo(project, slab, bend) - espessura + cover + rad;
  const perna = pernaLimitada(item.pernaM, zBend, viga, cover, rad, fundo);
  if (perna > 1e-6) coalescePush(pontos, [bend.x, bend.y, zBend - perna]);
  return pontos;
}

/**
 * Gera as barras adicionais da laje (armadura sobre vigas e balanço) já em coordenadas de mundo.
 * Nunca lança; devolve as barras e os avisos (mudança de nível/rebaixo, etc.).
 */
function barrasDeApoioBrutas(
  project: Project,
  original: Slab,
  avisos: string[] = [],
): BarraAdicionalLaje[] {
  const slab = lajeComVaosEfetivos(project, original);
  const tipo = project.slabTypes[slab.typeId] as SlabType | undefined;
  const cover = coberturaDaLaje(slab, tipo);
  const espessura = espessuraEstruturalDaLaje(tipo);
  const coverMm = Math.round(cover * 1000);
  const barras: BarraAdicionalLaje[] = [];

  const apoiosBase = (slab.apoiosBorda ?? []).filter((a) => a.tipo !== 'livre');
  const geoPorApoio = new Map<number, GeometriaApoioLaje>();
  for (const apoio of apoiosBase) {
    const g = geometriaDaBorda(slab, apoio.borda);
    if (g) geoPorApoio.set(apoio.borda, g);
  }

  // Balanço: escolhe a borda de apoio mais longa (normalmente a viga do apoio do painel).
  const bordaBalanco: number | null = bordaBalancoLaje(slab);

  /** Item efetivo para a geração: par (`vizinhoId`), depois geral da viga, depois ponto de partida; `null` = apoio removido. */
  const itemDeGeracao = (s: Slab, apoio: ApoioBordaLaje, vizinhoId?: Id): { item: ArmaduraApoioLaje; explicito: boolean } | null => {
    if (s.armadurasApoio === undefined) return { item: itemInicialDeApoio(apoio), explicito: false };
    const itensApoio = s.armadurasApoio.filter((x) => combinaApoio(x, apoio));
    if (itensApoio.length === 0) return null;
    if (vizinhoId !== undefined) {
      const par = itensApoio.find((x) => x.vizinhoId === vizinhoId);
      if (par) return { item: par, explicito: true };
    }
    const geral = itensApoio.find((x) => x.vizinhoId === undefined);
    if (geral) return { item: geral, explicito: true };
    return { item: itemInicialDeApoio(apoio), explicito: false };
  };

  for (const apoio of apoiosBase) {
    const geo = geoPorApoio.get(apoio.borda);
    if (!geo) continue;
    // O balanço tem a sua armadura principal própria; na borda de apoio dele não entra a negativa genérica.
    if (slab.balanco === true && bordaBalanco === apoio.borda) continue;
    const base = itemDeGeracao(slab, apoio);
    if (!base) continue;
    const vizinhos = apoio.tipo === 'eixo' ? vizinhosDoApoioLaje(project, slab, apoio) : [];
    const itensApoio = slab.armadurasApoio?.filter((x) => combinaApoio(x, apoio)) ?? [];
    const temPar = itensApoio.some((x) => x.vizinhoId !== undefined);
    const viga = dadosDaViga(project, apoio.vigaId);
    const obs = `laje:apoio:${apoio.vigaId ?? apoio.borda}`;
    let avisouRebaixo = false;
    const segmentos: Array<{
      item: ArmaduraApoioLaje;
      explicito: boolean;
      estacoes: number[];
      candidatos: VizinhoApoioLaje[];
    }> = [];
    if (!temPar) {
      const item = base.item;
      const rad = item.bitolaMm / 2000;
      const margem = cover + rad;
      let margemNaBorda = margem;
      for (const v of vizinhos) {
        const coverViz = coberturaDaLaje(v.slab, project.slabTypes[v.slab.typeId] as SlabType | undefined);
        margemNaBorda = Math.max(margemNaBorda, coverViz + rad);
      }
      const estacoes = faixasDeDistribuicaoLaje(project, slab, geo.a, geo.u, geo.comprimento, geo.nInt, margemNaBorda)
        .flatMap(([lo, hi]) => estacoesPorEspacamento(lo, hi, item.espacamentoCm / 100));
      if (estacoes.length > 0) segmentos.push({ item, explicito: base.explicito, estacoes, candidatos: vizinhos });
    } else {
      const cortes: number[] = [];
      const pontos = [0, geo.comprimento];
      for (const v of vizinhos) {
        pontos.push(Math.max(0, Math.min(geo.comprimento, v.de)), Math.max(0, Math.min(geo.comprimento, v.ate)));
      }
      pontos.sort((a, b) => a - b);
      for (const x of pontos) {
        if (cortes.length === 0 || x - cortes[cortes.length - 1]! > 1e-7) cortes.push(x);
      }
      for (let i = 0; i + 1 < cortes.length; i++) {
        const inicio = cortes[i]!;
        const fim = cortes[i + 1]!;
        if (!(fim - inicio > 1e-9)) continue;
        const meio = (inicio + fim) / 2;
        const segViz = vizinhos.find((v) => meio >= v.de - 1e-6 && meio <= v.ate + 1e-6) ?? null;
        const alvo = itemDeGeracao(slab, apoio, segViz?.slab.id);
        if (!alvo) continue;
        const item = alvo.item;
        const rad = item.bitolaMm / 2000;
        const margem = cover + rad;
        let margemNaBorda = margem;
        for (const v of vizinhos) {
          const coverViz = coberturaDaLaje(v.slab, project.slabTypes[v.slab.typeId] as SlabType | undefined);
          margemNaBorda = Math.max(margemNaBorda, coverViz + rad);
        }
        const faixas = faixasDeDistribuicaoLaje(project, slab, geo.a, geo.u, geo.comprimento, geo.nInt, margemNaBorda);
        const fechaPonta = fim >= geo.comprimento - 1e-7;
        const estacoes: number[] = [];
        for (const [lo0, hi0] of faixas) {
          const lo = Math.max(lo0, inicio);
          const hi = Math.min(hi0, fim);
          if (!(hi - lo > 1e-6)) continue;
          let lista = estacoesPorEspacamento(lo, hi, item.espacamentoCm / 100);
          if (!fechaPonta && hi >= fim - 1e-7) lista = lista.filter((t) => t < fim - 1e-7);
          estacoes.push(...lista);
        }
        if (estacoes.length > 0) segmentos.push({ item, explicito: alvo.explicito, estacoes, candidatos: segViz ? [segViz] : [] });
      }
    }
    for (const { item, explicito, estacoes: brutas, candidatos } of segmentos) {
      const rad = item.bitolaMm / 2000;
      const margem = cover + rad;
      const alcance = Math.max(item.esquerdaM, item.direitaM);
      const bordas = bordasParalelas(bordasDaLaje(project, slab), geo.a, geo.u, geo.nInt, -alcance, alcance);
      const estacoes = afastarDasBordas(brutas, bordas, margem, item.espacamentoCm / 100);
      const regra = regraMalha(item.bitolaMm, item.espacamentoCm, coverMm, obs);
      const meu = chavePrioridade(slab, explicito);
      const sondaViz = Math.max(Math.max(0, item.direitaM), 0.5);
      const meiaLarguraViga = viga ? viga.largura / 2 : 0;
      for (const t of estacoes) {
      const p = { x: geo.a.x + geo.u.x * t, y: geo.a.y + geo.u.y * t };
      const dirOutro = { x: -geo.nInt.x, y: -geo.nInt.y };
      let viz: VizinhoApoioLaje | null = null;
      for (const cand of candidatos) {
        if (!(t >= cand.de - 1e-6 && t <= cand.ate + 1e-6)) continue;
        // Se o painel vizinho é o balanço, a armadura do balanço já cobre essa ligação.
        if (cand.slab.balanco === true) {
          viz = cand;
          break;
        }
        const tipoCand = project.slabTypes[cand.slab.typeId] as SlabType | undefined;
        const coverCand = coberturaDaLaje(cand.slab, tipoCand);
        const margemCand = coverCand + rad;
        const ext = extensaoVizinho(project, cand.slab, p, dirOutro, sondaViz, margemCand, viga);
        if (ext > meiaLarguraViga + 1e-6) {
          viz = cand;
          break;
        }
      }
      if (viz?.slab.balanco === true) continue;
      if (viz) {
        const itemViz = itemDeGeracao(viz.slab, viz.apoio, slab.id);
        if (itemViz) {
          const chaveViz = chavePrioridade(viz.slab, itemViz.explicito);
          if (menorChave(chaveViz, meu)) continue;
        }
      }
      const topoDono = copiaSlabTopo(project, slab, p);
      const zDono = topoDono - cover - rad;
      const rebaixo = viz ? haRebaixo(project, slab, viz.slab, p) : false;

      if (apoio.tipo === 'face') {
        // Estação dentro da largura de uma viga paralela à barra não gera barra de laje.
        if (item.esquerdaM <= 1e-6 || estacaoEmVigaParalela(project, slab, p, geo.nInt)) continue;
        const barra = barraAteAFace(project, slab, p, geo, item, viga, cover, rad, espessura);
        if (barra) barras.push({ regra, face: 'superior', pontos: barra });
        continue;
      }

      // Borda em viga interna (eixo): atravessa para o painel vizinho ou termina dobrada dentro da viga.
      if (viz && rebaixo) {
        if (!avisouRebaixo) {
          avisouRebaixo = true;
          const nomeViga = apoio.vigaId ?? '';
          avisos.push(
            `Elemento ${slab.id}: mudança de nível (rebaixo) no apoio da viga ${nomeViga}; a armadura superior não atravessa e termina na viga em cada lado.`,
          );
        }
        const tipoViz = project.slabTypes[viz.slab.typeId] as SlabType | undefined;
        const coverViz = coberturaDaLaje(viz.slab, tipoViz);
        const radViz = item.bitolaMm / 2000;
        const margemViz = coverViz + radViz;
        const topoViz = copiaSlabTopo(project, viz.slab, p);
        const zViz = topoViz - coverViz - radViz;
        const meiaLargura = viga ? viga.largura / 2 : 0;
        if (item.esquerdaM > 1e-6) {
          const comprimento = Math.min(item.esquerdaM, limiteNoConcreto(slab, p, geo.nInt, margem));
          if (comprimento > 1e-6) {
            const fim = { x: p.x + geo.nInt.x * comprimento, y: p.y + geo.nInt.y * comprimento };
            const pontos: P3[] = [
              [fim.x, fim.y, copiaSlabTopo(project, slab, fim) - cover - rad],
              [p.x, p.y, zDono],
            ];
            const distOposta = Math.max(0, meiaLargura - margem);
            const bend = { x: p.x - geo.nInt.x * distOposta, y: p.y - geo.nInt.y * distOposta };
            if (distOposta > 1e-6) coalescePush(pontos, [bend.x, bend.y, zDono]);
            const bx = distOposta > 1e-6 ? bend.x : p.x;
            const by = distOposta > 1e-6 ? bend.y : p.y;
            const perna = pernaLimitada(
              item.pernaM,
              zDono,
              viga,
              cover,
              rad,
              topoDono - espessura + cover + rad,
            );
            if (perna > 1e-6) coalescePush(pontos, [bx, by, zDono - perna]);
            if (pontos.length >= 2) barras.push({ regra, face: 'superior', pontos });
          }
        }
        if (item.direitaM > 1e-6) {
          const comprimento = extensaoVizinho(project, viz.slab, p, dirOutro, item.direitaM, margemViz, viga);
          if (comprimento > 1e-6) {
            const fimViz = { x: p.x + dirOutro.x * comprimento, y: p.y + dirOutro.y * comprimento };
            const pontosViz: P3[] = [
              [fimViz.x, fimViz.y, copiaSlabTopo(project, viz.slab, fimViz) - coverViz - radViz],
              [p.x, p.y, zViz],
            ];
            const distOposta = Math.max(0, meiaLargura - margemViz);
            const bendViz = { x: p.x + geo.nInt.x * distOposta, y: p.y + geo.nInt.y * distOposta };
            if (distOposta > 1e-6) coalescePush(pontosViz, [bendViz.x, bendViz.y, zViz]);
            const bx = distOposta > 1e-6 ? bendViz.x : p.x;
            const by = distOposta > 1e-6 ? bendViz.y : p.y;
            const pernaViz = pernaLimitada(
              item.pernaM,
              zViz,
              viga,
              coverViz,
              radViz,
              topoViz - espessuraEstruturalDaLaje(tipoViz) + coverViz + radViz,
            );
            if (pernaViz > 1e-6) coalescePush(pontosViz, [bx, by, zViz - pernaViz]);
            if (pontosViz.length >= 2) {
              const regraViz = regraMalha(item.bitolaMm, item.espacamentoCm, Math.round(coverViz * 1000), obs);
              barras.push({ regra: regraViz, face: 'superior', pontos: pontosViz });
            }
          }
        }
        continue;
      }

      if (viz) {
        // Mesmo nível: conjunto compartilhado pelos dois painéis, limitado ao concreto de cada um menos o cobrimento.
        const tipoViz = project.slabTypes[viz.slab.typeId] as SlabType | undefined;
        const coverViz = coberturaDaLaje(viz.slab, tipoViz);
        const radViz = item.bitolaMm / 2000;
        const margemViz = coverViz + radViz;
        const comprimentoDono = Math.min(Math.max(0, item.esquerdaM), limiteNoConcreto(slab, p, geo.nInt, margem));
        const comprimentoViz = extensaoVizinho(project, viz.slab, p, dirOutro, item.direitaM, margemViz, viga);
        if (comprimentoDono <= 1e-6 && comprimentoViz <= 1e-6) continue;
        const z = ajustarZEntrePaineis(project, p, zDono, [
          { slab, cover, rad },
          { slab: viz.slab, cover: coverViz, rad: radViz },
        ]);
        const pontos: P3[] = [];
        if (comprimentoDono > 1e-6) {
          const fim = { x: p.x + geo.nInt.x * comprimentoDono, y: p.y + geo.nInt.y * comprimentoDono };
          coalescePush(pontos, [fim.x, fim.y, z]);
        }
        coalescePush(pontos, [p.x, p.y, z]);
        if (comprimentoViz > 1e-6) {
          const outro = { x: p.x + dirOutro.x * comprimentoViz, y: p.y + dirOutro.y * comprimentoViz };
          coalescePush(pontos, [outro.x, outro.y, z]);
        }
        if (pontos.length >= 2) barras.push({ regra, face: 'superior', pontos });
        continue;
      }

      // Sem painel do outro lado e com a viga abaixo do topo da laje: a barra não desce em degraus atrás dela; segue reta
      // até a borda do concreto da laje e dobra uma vez só para dentro da viga, como na borda apoiada pela face.
      if (viga && viga.z1 - cover - rad < zDono - 1e-6) {
        const barra = barraAteAFace(project, slab, p, geo, item, viga, cover, rad, espessura);
        if (barra) barras.push({ regra, face: 'superior', pontos: barra });
        continue;
      }
      // Sem painel do outro lado: a barra do painel entra na viga e dobra junto à face oposta, como na viga externa.
      if (item.esquerdaM > 1e-6) {
        const comprimento = Math.min(item.esquerdaM, limiteNoConcreto(slab, p, geo.nInt, margem));
        if (!(comprimento > 1e-6)) continue;
        const fim = { x: p.x + geo.nInt.x * comprimento, y: p.y + geo.nInt.y * comprimento };
        const pontos: P3[] = [
          [fim.x, fim.y, copiaSlabTopo(project, slab, fim) - cover - rad],
          [p.x, p.y, zDono],
        ];
        const distOposta = viga ? Math.max(0, viga.largura / 2 - margem) : 0;
        const bend = { x: p.x - geo.nInt.x * distOposta, y: p.y - geo.nInt.y * distOposta };
        let zBend = zDono;
        if (viga) {
          const zMin = viga.z0 + cover + rad;
          const zMax = viga.z1 - cover - rad;
          if (zMin <= zMax) zBend = Math.min(Math.max(zDono, zMin), zMax);
        }
        if (Math.abs(zBend - zDono) > 1e-6) coalescePush(pontos, [p.x, p.y, zBend]);
        if (distOposta > 1e-6) coalescePush(pontos, [bend.x, bend.y, zBend]);
        const bx = distOposta > 1e-6 ? bend.x : p.x;
        const by = distOposta > 1e-6 ? bend.y : p.y;
        const perna = pernaLimitada(
          item.pernaM,
          zBend,
          viga,
          cover,
          rad,
          topoDono - espessura + cover + rad,
        );
        if (perna > 1e-6) coalescePush(pontos, [bx, by, zBend - perna]);
        if (pontos.length >= 2) barras.push({ regra, face: 'superior', pontos });
      }
      }
    }
  }

  if (slab.balanco === true && bordaBalanco !== null) {
    const geo = geometriaDaBorda(slab, bordaBalanco);
    const apoio = (slab.apoiosBorda ?? []).find((a) => a.borda === bordaBalanco);
    if (geo && apoio) {
      const b = slab.armaduraBalanco ?? { ...valoresIniciaisArmaduraBalancoLaje() };
      const radMain = b.bitolaMm / 2000;
      const marginMain = cover + radMain;
      const bordasPrincipal = bordasParalelas(bordasDaLaje(project, slab), geo.a, geo.u, geo.nInt, -b.dentroPainelM, geo.comprimento + 100);
      const estacoes = afastarDasBordas(
        faixasDeDistribuicaoLaje(project, slab, geo.a, geo.u, geo.comprimento, geo.nInt, marginMain)
          .flatMap(([lo, hi]) => estacoesPorEspacamento(lo, hi, b.espacamentoCm / 100)),
        bordasPrincipal,
        marginMain,
        b.espacamentoCm / 100,
      );
      const profundidades: Array<{ t: number; base: Vec2; profundidade: number; ponta: number }> = [];
      for (const t of estacoes) {
        const base = { x: geo.a.x + geo.u.x * t, y: geo.a.y + geo.u.y * t };
        const prof = sairDaLaje(slab, base, geo.nInt);
        if (prof === null || !(prof > 1e-6)) continue;
        const ponta = extensaoNoPainel(slab, base, geo.nInt, prof, marginMain, null);
        if (ponta > 1e-6) profundidades.push({ t, base, profundidade: prof, ponta });
      }
      const maxDepth = profundidades.reduce((m, x) => Math.max(m, x.profundidade), 0);
      const vizinhos = vizinhosDoApoioLaje(project, slab, apoio);
      let avisouRebaixoBalanco = false;
      const regraMain = regraMalha(b.bitolaMm, b.espacamentoCm, coverMm, `laje:balanco:${apoio.vigaId ?? bordaBalanco}`);
      const viga = dadosDaViga(project, apoio.vigaId);
      const meiaLarguraViga = viga ? viga.largura / 2 : 0;
      const sondaBalanco = Math.max(Math.max(0, b.dentroPainelM), 0.5);
      const maxDobra = Math.max(0, espessura - 2 * marginMain);
      const dobra = Math.min(Math.max(0, b.dobraPontaM), maxDobra);
      const dirFora = { x: -geo.nInt.x, y: -geo.nInt.y };
      for (const { t, base, ponta } of profundidades) {
        const tip = { x: base.x + geo.nInt.x * ponta, y: base.y + geo.nInt.y * ponta };
        const zTip = copiaSlabTopo(project, slab, tip) - cover - radMain;
        const topoBase = copiaSlabTopo(project, slab, base);
        let viz: VizinhoApoioLaje | null = null;
        let coverViz = cover;
        let margemViz = marginMain;
        for (const cand of vizinhos) {
          if (!(t >= cand.de - 1e-6 && t <= cand.ate + 1e-6)) continue;
          const tipoCand = project.slabTypes[cand.slab.typeId] as SlabType | undefined;
          const coverCand = coberturaDaLaje(cand.slab, tipoCand);
          const margemCand = coverCand + radMain;
          const ext = extensaoVizinho(project, cand.slab, base, dirFora, sondaBalanco, margemCand, viga);
          if (ext > meiaLarguraViga + 1e-6) {
            viz = cand;
            coverViz = coverCand;
            margemViz = margemCand;
            break;
          }
        }
        const rebaixoBalanco = viz ? haRebaixo(project, slab, viz.slab, base) : false;
        const pontos: P3[] = [];
        if (dobra > 1e-6) coalescePush(pontos, [tip.x, tip.y, zTip - dobra]);
        coalescePush(pontos, [tip.x, tip.y, zTip]);
        const zBase = topoBase - cover - radMain;
        if (rebaixoBalanco && viz) {
          if (!avisouRebaixoBalanco) {
            avisouRebaixoBalanco = true;
            avisos.push(
              `Elemento ${slab.id}: mudança de nível (rebaixo) no apoio do balanço; a armadura superior termina na viga.`,
            );
          }
          coalescePush(pontos, [base.x, base.y, zBase]);
          const distOposta = viga ? Math.max(0, viga.largura / 2 - marginMain) : 0;
          const bend = { x: base.x + dirFora.x * distOposta, y: base.y + dirFora.y * distOposta };
          if (distOposta > 1e-6) coalescePush(pontos, [bend.x, bend.y, zBase]);
          const bx = distOposta > 1e-6 ? bend.x : base.x;
          const by = distOposta > 1e-6 ? bend.y : base.y;
          const perna = pernaLimitada(
            b.pernaM,
            zBase,
            viga,
            cover,
            radMain,
            topoBase - espessura + cover + radMain,
          );
          if (perna > 1e-6) coalescePush(pontos, [bx, by, zBase - perna]);
        } else {
          const dentro = Math.max(0, b.dentroPainelM);
          let colocado = false;
          if (viz && dentro > 1e-6) {
            const comprimento = extensaoVizinho(project, viz.slab, base, dirFora, dentro, margemViz, viga);
            if (comprimento > 1e-6) {
              const fim = { x: base.x + dirFora.x * comprimento, y: base.y + dirFora.y * comprimento };
              const zFimDono = copiaSlabTopo(project, slab, fim) - cover - radMain;
              const zBaseSeguro = limitarZNoPainel(project, viz.slab, base, coverViz, radMain, zBase);
              const zFimSeguro = limitarZNoPainel(project, viz.slab, fim, coverViz, radMain, zFimDono);
              if (Math.abs(zBaseSeguro - zBase) <= 1e-6 && Math.abs(zFimSeguro - zFimDono) <= 1e-6) {
                coalescePush(pontos, [fim.x, fim.y, zFimSeguro]);
              } else {
                coalescePush(pontos, [base.x, base.y, zBase]);
                if (Math.abs(zBaseSeguro - zBase) > 1e-6) coalescePush(pontos, [base.x, base.y, zBaseSeguro]);
                coalescePush(pontos, [fim.x, fim.y, zFimSeguro]);
              }
              colocado = true;
            }
          }
          if (!colocado) {
            if (dentro > 1e-6) {
              // Sem painel (ou sem concreto) do outro lado: dobra dentro da viga como na viga externa.
              coalescePush(pontos, [base.x, base.y, zBase]);
              const distOposta = viga ? Math.max(0, viga.largura / 2 - marginMain) : 0;
              const bend = { x: base.x + dirFora.x * distOposta, y: base.y + dirFora.y * distOposta };
              let zBend = zBase;
              if (viga) {
                const zMin = viga.z0 + cover + radMain;
                const zMax = viga.z1 - cover - radMain;
                if (zMin <= zMax) zBend = Math.min(Math.max(zBase, zMin), zMax);
              }
              if (Math.abs(zBend - zBase) > 1e-6) coalescePush(pontos, [base.x, base.y, zBend]);
              if (distOposta > 1e-6) coalescePush(pontos, [bend.x, bend.y, zBend]);
              const bx = distOposta > 1e-6 ? bend.x : base.x;
              const by = distOposta > 1e-6 ? bend.y : base.y;
              const perna = pernaLimitada(
                b.pernaM,
                zBend,
                viga,
                cover,
                radMain,
                topoBase - espessura + cover + radMain,
              );
              if (perna > 1e-6) coalescePush(pontos, [bx, by, zBend - perna]);
            } else {
              coalescePush(pontos, [base.x, base.y, zBase]);
            }
          }
        }
        if (pontos.length >= 2) barras.push({ regra: regraMain, face: 'superior', pontos });
      }

      // Distribuição: barras paralelas à viga de apoio, entre a borda de apoio e a ponta livre.
      const radDist = b.distBitolaMm / 2000;
      const marginDist = cover + radDist;
      // Distribuição padrão que a malha superior do tipo já cobre (mesma direção, aço por metro igual ou maior) não se repete.
      const coberta = !slab.armaduraBalanco && malhaSuperiorCobre(project, slab, geo.u, b.distBitolaMm, b.distEspacamentoCm);
      if (!coberta && maxDepth > 2 * marginDist && b.distEspacamentoCm > 0) {
        const regraDist = regraMalha(b.distBitolaMm, b.distEspacamentoCm, coverMm, `laje:balanco-dist:${apoio.vigaId ?? bordaBalanco}`);
        const dEst = afastarDasBordas(
          faixasDeDistribuicaoLaje(project, slab, geo.a, geo.nInt, maxDepth, geo.u, marginDist)
            .flatMap(([lo, hi]) => estacoesPorEspacamento(lo, hi, b.distEspacamentoCm / 100)),
          bordasParalelas(bordasDaLaje(project, slab), geo.a, geo.nInt, geo.u, 0, geo.comprimento),
          marginDist,
          b.distEspacamentoCm / 100,
        );
        const zDistBase = cover + 2 * radMain + radDist;
        for (const d of dEst) {
          const origem = { x: geo.a.x + geo.nInt.x * d, y: geo.a.y + geo.nInt.y * d };
          for (const iv of intervalosNaLinha(slab, origem, geo.u)) {
            const de = iv.de + marginDist;
            const ate = iv.ate - marginDist;
            if (!(ate - de > 1e-6)) continue;
            const p0 = { x: origem.x + geo.u.x * de, y: origem.y + geo.u.y * de };
            const p1 = { x: origem.x + geo.u.x * ate, y: origem.y + geo.u.y * ate };
            const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
            const topo = copiaSlabTopo(project, slab, mid);
            const z = topo - zDistBase;
            const pontos: P3[] = [
              [p0.x, p0.y, copiaSlabTopo(project, slab, p0) - zDistBase],
              [p1.x, p1.y, copiaSlabTopo(project, slab, p1) - zDistBase],
            ];
            if (z < topo - espessura + cover + radDist - 1e-6) continue;
            barras.push({ regra: regraDist, face: 'superior', pontos });
          }
        }
      }
    }
  }

  return barras;
}

function malhaSuperiorCobre(project: Project, slab: Slab, dirBarra: Vec2, bitolaMm: number, espacamentoCm: number): boolean {
  const { cos, sen } = cosSenDirecao(grausDirecaoLaje(project, slab));
  const direcao = Math.abs(dirBarra.x * cos + dirBarra.y * sen) >= Math.abs(dirBarra.y * cos - dirBarra.x * sen) ? 'x' : 'y';
  return (project.slabTypes[slab.typeId]?.armadura ?? []).some((r) => r.papel === 'malha' && (r.face === 'superior' || r.face === 'ambas' || r.face === 'faces' || r.face === 'B')
    && (r.direcao === 'y' || r.direcao === 'vertical' ? 'y' : 'x') === direcao
    && r.bitolaMm ** 2 / (r.espacamentoCm ?? 20) >= bitolaMm ** 2 / espacamentoCm - 1e-9);
}

/** Barras de apoio e de balanço da laje, sem as que só teriam a tira em cima da viga onde ficar. */
export function gerarBarrasDeApoioLaje(project: Project, slab: Slab, avisos: string[] = []): BarraAdicionalLaje[] {
  const vigas = vigasDeApoioDaLaje(project, slab);
  return barrasDeApoioBrutas(project, slab, avisos).filter(({ pontos }) => {
    // Extremos em planta: as pernas descem na vertical e não contam.
    const a = { x: pontos[0]![0], y: pontos[0]![1] };
    let b = a;
    for (const [x, y] of pontos) if (Math.hypot(x - a.x, y - a.y) > Math.hypot(b.x - a.x, b.y - a.y)) b = { x, y };
    return !barraSoSobreViga(slab, vigas, a, b);
  });
}
