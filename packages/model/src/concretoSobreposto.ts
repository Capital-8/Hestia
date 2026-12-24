/* eslint-disable max-lines -- índice espacial, contato lateral das vigas, dependências e geometrias de concreto sobreposto no mesmo módulo puro. */
/**
 * Concreto sobreposto entre viga, laje/piso estrutural e pilar: índice geométrico espacial, geometrias de
 * volume/fôrma e dependências de cache dos elementos. Funções puras, sem DOM.
 */
import {
  GradeDeCaixas,
  boxOf,
  intersection,
  multiArea,
  pointInPolygon,
  union,
  type Box,
  type MultiPolygon,
  type Vec2,
} from '@hestia/geom';
import { faixaEstrutural } from './wallType.ts';
import { beamElevationSpan, beamJustifyOffsets, beamLength, beamPolygon, beamSectionArea } from './beam.ts';
import { columnElevationSpan, columnPolygon } from './column.ts';
import { levelElevation } from './queries.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isSlab,
  type Beam,
  type BeamType,
  type Column,
  type ColumnType,
  type Floor,
  type FloorType,
  type Id,
  type Project,
  type Slab,
  type SlabType,
} from './types.ts';

const EPS_Z = 1e-9;
const EPS_AREA = 1e-12;
const EPS_LINHA = 1e-9;
const EPS_BORDA = 1e-7;

interface Sobreposicao {
  poly: MultiPolygon;
  z0: number;
  z1: number;
  /** A peça sobreposta chega à face inferior da laje/piso e desconta a fôrma de baixo. */
  descontaForma?: boolean;
}

interface CaixaViga {
  element: Beam;
  tipo: BeamType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

interface CaixaPilar {
  element: Column;
  tipo: ColumnType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

interface CaixaSuperficie {
  element: Slab | Floor;
  tipo: SlabType | FloorType;
  poly: MultiPolygon;
  box: Box;
  z0: number;
  z1: number;
}

export interface IndiceGeometrico {
  stamp: number;
  contagem: number;
  cotas: string;
  beams: CaixaViga[];
  columns: CaixaPilar[];
  surfaces: CaixaSuperficie[];
  gradeBeams: GradeDeCaixas;
  gradeColumns: GradeDeCaixas;
  gradeSurfaces: GradeDeCaixas;
}

/** Contexto de uma chamada pública: obtém e valida o índice no máximo uma vez, só quando alguma peça precisa. */
export interface ContextoConcreto {
  indice(): IndiceGeometrico;
}

const indicesGeometricos = new WeakMap<Project, IndiceGeometrico>();
const estatisticasIndice = { validacoes: 0, construcoes: 0 };

/** Contadores do índice geométrico: validações feitas e construções efetivas. */
export function estatisticasIndiceGeometrico(): { validacoes: number; construcoes: number } {
  return { ...estatisticasIndice };
}

export function zerarEstatisticasIndiceGeometrico(): void {
  estatisticasIndice.validacoes = 0;
  estatisticasIndice.construcoes = 0;
}

export function criarContextoConcreto(project: Project): ContextoConcreto {
  let indice: IndiceGeometrico | null = null;
  return {
    indice: () => {
      if (indice === null) indice = obterIndiceGeometrico(project);
      return indice;
    },
  };
}

export const cotasDosNiveis = (project: Project): string => project.levels.map((l) => `${l.id}:${l.elevation}`).join('|');

function ordenarCaixas<T extends { element: { order: number; id: Id } }>(lista: T[]): T[] {
  return lista.sort((a, b) => a.element.order - b.element.order || (a.element.id < b.element.id ? -1 : a.element.id > b.element.id ? 1 : 0));
}

type CaixaGeometrica = CaixaViga | CaixaPilar | CaixaSuperficie;

interface CaixaEmCache {
  tipo: object;
  nivel: number | string;
  caixa: CaixaGeometrica;
}

/** Caixas por elemento imutável: ao editar um elemento, os demais são reaproveitados sem reconstruir polígonos. */
const caixasPorElemento = new WeakMap<object, CaixaEmCache>();

function construirIndiceGeometrico(project: Project): IndiceGeometrico {
  const beams: CaixaViga[] = [];
  const columns: CaixaPilar[] = [];
  const surfaces: CaixaSuperficie[] = [];
  for (const e of Object.values(project.elements)) {
    if (isBeam(e)) {
      const tipo = project.beamTypes?.[e.typeId];
      if (!tipo) continue;
      const nivel = levelElevation(project, e.levelId);
      const emCache = caixasPorElemento.get(e);
      if (emCache && emCache.tipo === tipo && emCache.nivel === nivel && emCache.caixa.element === e && isBeam(emCache.caixa.element)) {
        beams.push(emCache.caixa as CaixaViga);
        continue;
      }
      const ring = beamPolygon(e, tipo);
      const span = beamElevationSpan(project, e, tipo);
      const caixa: CaixaViga = { element: e, tipo, poly: [[ring]], box: boxOf(ring), z0: span.z0, z1: span.z1 };
      caixasPorElemento.set(e, { tipo, nivel, caixa });
      beams.push(caixa);
    } else if (isColumn(e)) {
      const tipo = project.columnTypes?.[e.typeId];
      if (!tipo) continue;
      const nivel = `${levelElevation(project, e.levelId)}|${e.topLevelId ? levelElevation(project, e.topLevelId) : ''}`;
      const emCache = caixasPorElemento.get(e);
      if (emCache && emCache.tipo === tipo && emCache.nivel === nivel && emCache.caixa.element === e && isColumn(emCache.caixa.element)) {
        columns.push(emCache.caixa as CaixaPilar);
        continue;
      }
      const ring = columnPolygon(e, tipo);
      const span = columnElevationSpan(project, e);
      const caixa: CaixaPilar = { element: e, tipo, poly: [[ring]], box: boxOf(ring), z0: span.z0, z1: span.z1 };
      caixasPorElemento.set(e, { tipo, nivel, caixa });
      columns.push(caixa);
    } else if (isSlab(e) || isFloor(e)) {
      const tipo = e.kind === 'slab' ? project.slabTypes[e.typeId] : project.floorTypes[e.typeId];
      if (!tipo) continue;
      // Piso só entra como concreto estrutural quando o tipo é marcado como estrutural; a laje é sempre considerada.
      if (e.kind === 'floor' && tipo.estrutural !== true) continue;
      const faixa = faixaEstrutural(tipo);
      if (!(faixa.espessura > 0)) continue;
      const nivel = levelElevation(project, e.levelId);
      const emCache = caixasPorElemento.get(e);
      if (
        emCache &&
        emCache.tipo === tipo &&
        emCache.nivel === nivel &&
        emCache.caixa.element === e &&
        (isSlab(emCache.caixa.element) || isFloor(emCache.caixa.element)) &&
        emCache.caixa.element.kind === e.kind
      ) {
        surfaces.push(emCache.caixa as CaixaSuperficie);
        continue;
      }
      const z1 = nivel + e.heightOffset - faixa.recuo;
      const caixa: CaixaSuperficie = {
        element: e,
        tipo,
        poly: [[e.boundary, ...(e.holes ?? [])]],
        box: boxOf(e.boundary),
        z0: z1 - faixa.espessura,
        z1,
      };
      caixasPorElemento.set(e, { tipo, nivel, caixa });
      surfaces.push(caixa);
    }
  }
  ordenarCaixas(beams);
  ordenarCaixas(columns);
  ordenarCaixas(surfaces);
  return {
    stamp: project.nextOrder,
    contagem: Object.keys(project.elements).length,
    cotas: cotasDosNiveis(project),
    beams,
    columns,
    surfaces,
    gradeBeams: new GradeDeCaixas(beams.map((c) => c.box)),
    gradeColumns: new GradeDeCaixas(columns.map((c) => c.box)),
    gradeSurfaces: new GradeDeCaixas(surfaces.map((c) => c.box)),
  };
}

function obterIndiceGeometrico(project: Project): IndiceGeometrico {
  estatisticasIndice.validacoes += 1;
  const hit = indicesGeometricos.get(project);
  if (
    hit &&
    hit.stamp === project.nextOrder &&
    hit.contagem === Object.keys(project.elements).length &&
    hit.cotas === cotasDosNiveis(project) &&
    hit.beams.every((c) => project.elements[c.element.id] === c.element && project.beamTypes?.[c.element.typeId] === c.tipo) &&
    hit.columns.every((c) => project.elements[c.element.id] === c.element && project.columnTypes?.[c.element.typeId] === c.tipo) &&
    hit.surfaces.every((c) =>
      project.elements[c.element.id] === c.element &&
      (c.element.kind === 'slab' ? project.slabTypes[c.element.typeId] === c.tipo : project.floorTypes[c.element.typeId] === c.tipo),
    )
  ) {
    return hit;
  }
  estatisticasIndice.construcoes += 1;
  const novo = construirIndiceGeometrico(project);
  indicesGeometricos.set(project, novo);
  return novo;
}

const areaPositiva = (poly: MultiPolygon): number => {
  const a = multiArea(poly);
  return Number.isFinite(a) && a > EPS_AREA ? a : 0;
};

const unirPoligonos = (polys: readonly MultiPolygon[]): MultiPolygon =>
  polys.length === 0 ? [] : polys.length === 1 ? polys[0]! : union(...polys);

const areaDaUniao = (polys: readonly MultiPolygon[]): number => areaPositiva(unirPoligonos(polys));

/** Integra `medir(polígonos ativos)` nas fatias de altura em que ao menos uma sobreposição existe. */
function integrarPorFaixaDeAltura(itens: readonly Sobreposicao[], medir: (polys: MultiPolygon[]) => number): number {
  if (itens.length === 0) return 0;
  const cotas = new Set<number>();
  for (const it of itens) {
    cotas.add(it.z0);
    cotas.add(it.z1);
  }
  const niveis = [...cotas].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < niveis.length - 1; i++) {
    const za = niveis[i]!;
    const zb = niveis[i + 1]!;
    if (zb - za <= EPS_Z) continue;
    const meio = (za + zb) / 2;
    const ativas: MultiPolygon[] = [];
    for (const it of itens) if (it.z0 < meio && it.z1 > meio) ativas.push(it.poly);
    if (ativas.length === 0) continue;
    total += medir(ativas) * (zb - za);
  }
  return total;
}

function candidatosDaCaixa<T extends { box: Box; z0: number; z1: number }>(
  entradas: readonly T[],
  grade: GradeDeCaixas,
  box: Box,
  z0: number,
  z1: number,
): T[] {
  const out: T[] = [];
  for (const i of grade.consulta(box)) {
    const c = entradas[i]!;
    if (Math.min(z1, c.z1) - Math.max(z0, c.z0) <= EPS_Z) continue;
    out.push(c);
  }
  return out;
}

function sobreposicoesDaSuperficie(
  poly: MultiPolygon,
  box: Box,
  z0: number,
  z1: number,
  idx: IndiceGeometrico,
): Sobreposicao[] {
  const out: Sobreposicao[] = [];
  const candidatos: Array<CaixaViga | CaixaPilar> = [
    ...candidatosDaCaixa(idx.beams, idx.gradeBeams, box, z0, z1),
    ...candidatosDaCaixa(idx.columns, idx.gradeColumns, box, z0, z1),
  ];
  for (const c of candidatos) {
    const lo = Math.max(z0, c.z0);
    const hi = Math.min(z1, c.z1);
    if (hi - lo <= EPS_Z) continue;
    const recorte = intersection(poly, c.poly);
    if (areaPositiva(recorte) <= 0) continue;
    out.push({ poly: recorte, z0: lo, z1: hi, descontaForma: c.z0 <= z0 + EPS_Z });
  }
  return out;
}

/**
 * Laje/piso estrutural × viga/pilar: a viga e o pilar contam inteiros; a laje/piso desconta a união em planta
 * (recortada pelo contorno/furos) multiplicada pela altura comum em cada faixa de altura, sem descontar duas vezes
 * uma área coberta por mais de uma viga ou pilar. A fôrma de baixo desconta essa mesma área em planta, mas só das
 * peças que chegam à face inferior da laje/piso.
 */
export function geometriaDaSuperficie(
  project: Project,
  element: Slab | Floor,
  tipo: SlabType | FloorType,
  area: number,
  ctx: ContextoConcreto,
): { volume: number; forma: number } {
  const faixa = faixaEstrutural(tipo);
  const th = faixa.espessura;
  const volumeCheio = area * th;
  if (!(th > 0) || (element.kind === 'floor' && tipo.estrutural !== true)) return { volume: volumeCheio, forma: area };
  const idx = ctx.indice();
  const poly: MultiPolygon = [[element.boundary, ...(element.holes ?? [])]];
  const box = boxOf(element.boundary);
  const z1 = levelElevation(project, element.levelId) + element.heightOffset - faixa.recuo;
  const z0 = z1 - th;
  const sobreposicoes = sobreposicoesDaSuperficie(poly, box, z0, z1, idx);
  if (sobreposicoes.length === 0) return { volume: volumeCheio, forma: area };
  const volumeDescontado = integrarPorFaixaDeAltura(sobreposicoes, areaDaUniao);
  const areaDescontada = areaDaUniao(sobreposicoes.filter((s) => s.descontaForma).map((s) => s.poly));
  return {
    volume: Math.max(0, volumeCheio - volumeDescontado),
    forma: Math.max(0, area - areaDescontada),
  };
}

type Intervalo = [number, number];

function pontoNoSegmento(p: Vec2, a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS_BORDA * EPS_BORDA) return Math.hypot(p.x - a.x, p.y - a.y) <= EPS_BORDA;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  if (t < -1e-9 || t > 1 + 1e-9) return false;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= EPS_BORDA;
}

function pontoNoFechoPoligono(p: Vec2, poly: MultiPolygon): boolean {
  for (const poligono of poly) {
    for (const anel of poligono) {
      for (let i = 0; i < anel.length; i++) {
        const a = anel[i]!;
        const b = anel[(i + 1) % anel.length]!;
        if (pontoNoSegmento(p, a, b)) return true;
      }
    }
  }
  return poly.some((poligono) => pointInPolygon(p, poligono));
}

/** Uniões e subtrações de intervalos 1D (parâmetros ao longo do eixo da viga). */
function unirIntervalos(lista: readonly Intervalo[]): Intervalo[] {
  if (lista.length === 0) return [];
  const ordenados = [...lista].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Intervalo[] = [];
  for (const [a, b] of ordenados) {
    if (b - a <= EPS_LINHA) continue;
    const ultimo = out[out.length - 1];
    if (ultimo && a <= ultimo[1] + EPS_LINHA) {
      if (b > ultimo[1]) ultimo[1] = b;
    } else out.push([a, b]);
  }
  return out;
}

function subtrairIntervalos(base: readonly Intervalo[], recortes: readonly Intervalo[]): Intervalo[] {
  const rem = unirIntervalos(recortes);
  if (rem.length === 0) return [...base];
  const out: Intervalo[] = [];
  for (const [a0, b0] of base) {
    let inicio = a0;
    for (const [r0, r1] of rem) {
      if (r1 <= inicio + EPS_LINHA) continue;
      if (r0 >= b0 - EPS_LINHA) break;
      if (r0 > inicio + EPS_LINHA) out.push([inicio, Math.min(b0, r0)]);
      inicio = Math.max(inicio, r1);
      if (inicio >= b0 - EPS_LINHA) break;
    }
    if (b0 - inicio > EPS_LINHA) out.push([inicio, b0]);
  }
  return out;
}

function medidaIntervalos(lista: readonly Intervalo[]): number {
  let total = 0;
  for (const [a, b] of lista) total += b - a;
  return total;
}

/** Intervalos de `t` em que a reta origem + t·u cruza o polígono fechado (borda conta como contato). */
function intervalosNaLinha(
  poly: MultiPolygon,
  origem: Vec2,
  ux: number,
  uy: number,
  nx: number,
  ny: number,
  comprimento: number,
): Intervalo[] {
  const quebras: number[] = [0, comprimento];
  const adicionar = (t: number): void => {
    if (t < -EPS_BORDA || t > comprimento + EPS_BORDA) return;
    quebras.push(Math.max(0, Math.min(comprimento, t)));
  };
  for (const poligono of poly) {
    for (const anel of poligono) {
      for (let i = 0; i < anel.length; i++) {
        const a = anel[i]!;
        const b = anel[(i + 1) % anel.length]!;
        const ax = a.x - origem.x;
        const ay = a.y - origem.y;
        const bx = b.x - origem.x;
        const by = b.y - origem.y;
        const ta = ax * ux + ay * uy;
        const tb = bx * ux + by * uy;
        const da = ax * nx + ay * ny;
        const db = bx * nx + by * ny;
        const daZero = Math.abs(da) <= EPS_BORDA;
        const dbZero = Math.abs(db) <= EPS_BORDA;
        if (daZero && dbZero) {
          adicionar(ta);
          adicionar(tb);
        } else if (daZero) {
          adicionar(ta);
        } else if (dbZero) {
          adicionar(tb);
        } else if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
          adicionar(ta + ((tb - ta) * da) / (da - db));
        }
      }
    }
  }
  quebras.sort((a, b) => a - b);
  const unicas: number[] = [];
  for (const t of quebras) {
    if (unicas.length === 0 || t - unicas[unicas.length - 1]! > EPS_LINHA) unicas.push(t);
  }
  const bruto: Intervalo[] = [];
  for (let i = 0; i < unicas.length - 1; i++) {
    const a = unicas[i]!;
    const b = unicas[i + 1]!;
    if (b - a <= EPS_LINHA) continue;
    const tm = (a + b) / 2;
    const ponto = { x: origem.x + ux * tm, y: origem.y + uy * tm };
    if (pontoNoFechoPoligono(ponto, poly)) bruto.push([a, b]);
  }
  return unirIntervalos(bruto);
}

/**
 * Contato lateral da viga com lajes/pisos estruturais, lado por lado: cada face desconta só a altura comum com o
 * que encosta naquele lado, e trechos cobertos por pilar não contam.
 */
function contatoLateralDaViga(
  element: Beam,
  tipo: BeamType,
  idx: IndiceGeometrico,
  z0: number,
  z1: number,
  ring: Vec2[],
): number {
  const dx = element.b.x - element.a.x;
  const dy = element.b.y - element.a.y;
  const comprimento = Math.hypot(dx, dy);
  if (!(comprimento > EPS_AREA)) return 0;
  const ux = dx / comprimento;
  const uy = dy / comprimento;
  const nx = -uy;
  const ny = ux;
  const box = boxOf(ring);
  const surfaces = candidatosDaCaixa(idx.surfaces, idx.gradeSurfaces, box, z0, z1);
  if (surfaces.length === 0) return 0;
  const columns = candidatosDaCaixa(idx.columns, idx.gradeColumns, box, z0, z1);
  const { o1, o2 } = beamJustifyOffsets(element, tipo);
  let total = 0;
  for (const lado of [o1, o2]) {
    const origem: Vec2 = { x: element.a.x + nx * lado, y: element.a.y + ny * lado };
    const porLaje = new Map<CaixaSuperficie, Intervalo[]>();
    const cotas = new Set<number>([z0, z1]);
    for (const sf of surfaces) {
      const lo = Math.max(z0, sf.z0);
      const hi = Math.min(z1, sf.z1);
      if (hi - lo <= EPS_Z) continue;
      const intervalos = intervalosNaLinha(sf.poly, origem, ux, uy, nx, ny, comprimento);
      if (intervalos.length === 0) continue;
      porLaje.set(sf, intervalos);
      cotas.add(lo);
      cotas.add(hi);
    }
    if (porLaje.size === 0) continue;
    const porPilar = new Map<CaixaPilar, Intervalo[]>();
    for (const p of columns) {
      const lo = Math.max(z0, p.z0);
      const hi = Math.min(z1, p.z1);
      if (hi - lo <= EPS_Z) continue;
      const intervalos = intervalosNaLinha(p.poly, origem, ux, uy, nx, ny, comprimento);
      if (intervalos.length === 0) continue;
      porPilar.set(p, intervalos);
      cotas.add(lo);
      cotas.add(hi);
    }
    const niveis = [...cotas].sort((a, b) => a - b);
    for (let i = 0; i < niveis.length - 1; i++) {
      const za = niveis[i]!;
      const zb = niveis[i + 1]!;
      if (zb - za <= EPS_Z) continue;
      const meio = (za + zb) / 2;
      const contatos: Intervalo[] = [];
      for (const [sf, intervalos] of porLaje) if (sf.z0 < meio && sf.z1 > meio) contatos.push(...intervalos);
      if (contatos.length === 0) continue;
      let uteis = unirIntervalos(contatos);
      const cobertos: Intervalo[] = [];
      for (const [p, intervalos] of porPilar) if (p.z0 < meio && p.z1 > meio) cobertos.push(...intervalos);
      if (cobertos.length > 0) uteis = subtrairIntervalos(uteis, cobertos);
      total += medidaIntervalos(uteis) * (zb - za);
    }
  }
  return total;
}

/**
 * Viga × pilar: o pilar conta inteiro, então a viga desconta o volume comum (união em planta por faixa de altura).
 * Viga × laje: a viga também conta inteira; a laje desconta a viga. A forma da viga desconta, de cada lado em que
 * há laje/piso estrutural encostado, a altura em contato ao longo do trecho, sem contar trecho coberto por pilar.
 */
export function geometriaDaViga(
  project: Project,
  element: Beam,
  tipo: BeamType,
  ctx: ContextoConcreto,
): { volume: number; forma: number } {
  const idx = ctx.indice();
  const len = beamLength(element);
  const volumeCheio = beamSectionArea(tipo) * len;
  const formaCheia = (tipo.width + 2 * tipo.depth) * len;
  const ring = beamPolygon(element, tipo);
  const poly: MultiPolygon = [[ring]];
  const box = boxOf(ring);
  const span = beamElevationSpan(project, element, tipo);

  const sobreposicoesPilares: Sobreposicao[] = [];
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, span.z0, span.z1)) {
    const lo = Math.max(span.z0, c.z0);
    const hi = Math.min(span.z1, c.z1);
    if (hi - lo <= EPS_Z) continue;
    const recorte = intersection(poly, c.poly);
    if (areaPositiva(recorte) <= 0) continue;
    sobreposicoesPilares.push({ poly: recorte, z0: lo, z1: hi });
  }
  const volumeDescontado = integrarPorFaixaDeAltura(sobreposicoesPilares, areaDaUniao);
  const contato = contatoLateralDaViga(element, tipo, idx, span.z0, span.z1, ring);
  return {
    volume: Math.max(0, volumeCheio - volumeDescontado),
    forma: Math.max(0, formaCheia - contato),
  };
}

export function depsDaSuperficie(
  project: Project,
  element: Slab | Floor,
  tipo: SlabType | FloorType,
  ctx: ContextoConcreto,
): unknown[] {
  if (element.kind === 'floor' && tipo.estrutural !== true) return [];
  const faixa = faixaEstrutural(tipo);
  if (!(faixa.espessura > 0)) return [];
  const idx = ctx.indice();
  const box = boxOf(element.boundary);
  const z1 = levelElevation(project, element.levelId) + element.heightOffset - faixa.recuo;
  const z0 = z1 - faixa.espessura;
  const deps: unknown[] = [];
  for (const c of candidatosDaCaixa(idx.beams, idx.gradeBeams, box, z0, z1)) deps.push(c.element, c.tipo);
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, z0, z1)) deps.push(c.element, c.tipo);
  return deps;
}

export function depsDaViga(
  project: Project,
  element: Beam,
  tipo: BeamType,
  ctx: ContextoConcreto,
): unknown[] {
  const idx = ctx.indice();
  const ring = beamPolygon(element, tipo);
  const box = boxOf(ring);
  const span = beamElevationSpan(project, element, tipo);
  const deps: unknown[] = [];
  for (const c of candidatosDaCaixa(idx.columns, idx.gradeColumns, box, span.z0, span.z1)) deps.push(c.element, c.tipo);
  for (const c of candidatosDaCaixa(idx.surfaces, idx.gradeSurfaces, box, span.z0, span.z1)) deps.push(c.element, c.tipo);
  return deps;
}
