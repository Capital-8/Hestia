import * as THREE from 'three';
import {
  criarCenaPartesVista3dWasm,
  definirParteVista3dWasm,
  destruirCenaPartesVista3dWasm,
  linhasOcultasPartesVista3dWasm,
  removerParteVista3dWasm,
  statsVista3dPartesWasm,
  vista3dPartesWasmDisponivel,
  type StatsVista3dPartesWasm,
} from '@hestia/geom';
import { type ResolvedLevel } from '@hestia/engine';
import {
  beamPolygon,
  columnPolygon,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingPolygon,
  furnitureBounds,
  isBeam,
  isCeiling,
  isColumn,
  isFloor,
  isFooting,
  isFurniture,
  isOpening,
  isPile,
  isRoof,
  isSlab,
  isWall,
  levelElevation,
  pilePolygon,
  view3dOf,
  wallBaseElevation,
  wallMaxHeight,
  type Element,
  type Id,
  type Project,
  type SheetViewport,
  type Wall,
} from '@hestia/model';
import { parametrosDaCameraVista3d } from './vista3dCamera.ts';
import { CHAVE_PARTE_GLOBAL, ConstrutorVetoresPorParte } from './vista3dNiveis.ts';

/**
 * Motor incremental de linhas ocultas da vista 3D vetorial por pavimento + parte global.
 * Reaproveita o BVH e os segmentos de arestas intactas no Wasm apos edicoes locais.
 */

const ID_GLOBAL = 0x7fffffff;
const MAX_ELEMENTOS_LOCAL = 24;
const FOLGA_XY_M = 1.5;
const FOLGA_Z_M = 0.5;

type Box6 = [number, number, number, number, number, number];

function unirBox(a: Box6, b: Box6): Box6 {
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.min(a[2], b[2]),
    Math.max(a[3], b[3]),
    Math.max(a[4], b[4]),
    Math.max(a[5], b[5]),
  ];
}

function boxDePontos(pts: readonly { x: number; y: number }[], z0: number, z1: number): Box6 | null {
  if (pts.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const pt of pts) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (pt.x < x0) x0 = pt.x;
    if (pt.y < y0) y0 = pt.y;
    if (pt.x > x1) x1 = pt.x;
    if (pt.y > y1) y1 = pt.y;
  }
  if (!Number.isFinite(x0)) return null;
  const zm0 = Math.min(z0, z1) - FOLGA_Z_M;
  const zm1 = Math.max(z0, z1) + FOLGA_Z_M;
  return [x0 - FOLGA_XY_M, y0 - FOLGA_XY_M, zm0, x1 + FOLGA_XY_M, y1 + FOLGA_XY_M, zm1];
}

function boxDeParede(p: Project, w: Wall): Box6 | null {
  if (w.curtain) return null;
  const pts: { x: number; y: number }[] = [w.a, w.b];
  if (w.sag) {
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const len = Math.hypot(dx, dy) || 1;
    pts.push({
      x: (w.a.x + w.b.x) / 2 - (dy / len) * w.sag,
      y: (w.a.y + w.b.y) / 2 + (dx / len) * w.sag,
    });
  }
  const z0 = wallBaseElevation(p, w);
  const z1 = z0 + wallMaxHeight(p, w);
  return boxDePontos(pts, z0, z1);
}

function alturaDoNivel(p: Project, levelId: Id): number {
  const idx = p.levels.findIndex((l) => l.id === levelId);
  if (idx >= 0 && idx + 1 < p.levels.length) {
    const diff = p.levels[idx + 1]!.elevation - p.levels[idx]!.elevation;
    if (Number.isFinite(diff) && diff > 0.5) return diff;
  }
  return 3.5;
}

function boxDoElemento(p: Project, e: Element): Box6 | null {
  if (isWall(e)) return boxDeParede(p, e);
  if (isOpening(e)) {
    const host = p.elements[e.hostId];
    return isWall(host) ? boxDeParede(p, host) : null;
  }
  if (isColumn(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(columnPolygon(e, findColumnType(p, e.typeId)), z0 - 1, z0 + alturaDoNivel(p, e.levelId) + 1);
  }
  if (isBeam(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(beamPolygon(e, findBeamType(p, e.typeId)), z0 - 1.5, z0 + alturaDoNivel(p, e.levelId) + 1);
  }
  if (isFloor(e) || isSlab(e) || isCeiling(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(e.boundary, z0 - 1.5, z0 + alturaDoNivel(p, e.levelId) + 1);
  }
  if (isRoof(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(e.boundary, z0 - 1, z0 + alturaDoNivel(p, e.levelId) + 4);
  }
  if (isFooting(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(footingPolygon(e, findFootingType(p, e.typeId)), z0 - 3, z0 + 1);
  }
  if (isPile(e)) {
    const z0 = levelElevation(p, e.levelId);
    return boxDePontos(pilePolygon(e, findPileType(p, e.typeId)), z0 - 15, z0 + 1);
  }
  if (isFurniture(e)) {
    const asset = p.furniture?.assets[e.assetId];
    if (!asset) return null;
    const { min, max } = furnitureBounds(e, asset);
    const z0 = levelElevation(p, e.levelId);
    return [min[0] - FOLGA_XY_M, min[1] - FOLGA_XY_M, z0 + min[2] - FOLGA_Z_M, max[0] + FOLGA_XY_M, max[1] + FOLGA_XY_M, z0 + max[2] + FOLGA_Z_M];
  }
  return null;
}

function niveisIguais(prev: Project, next: Project): boolean {
  if (prev.levels.length !== next.levels.length) return false;
  for (let i = 0; i < prev.levels.length; i++) {
    const a = prev.levels[i]!;
    const b = next.levels[i]!;
    if (a.id !== b.id || a.elevation !== b.elevation) return false;
  }
  return true;
}

/**
 * Calcula as caixas 3D conservadoras (`6 * n` floats) dos elementos alterados entre `prev` e `next`.
 * Devolve `undefined` quando a alteracao exige recalculo completo (sem risco de linha obsoleta).
 */
export function caixasAlteradasVista3d(prev: Project | null, next: Project): Float32Array | undefined {
  if (!prev || !niveisIguais(prev, next)) return undefined;
  const ovPrev = JSON.stringify(view3dOf(prev).overrides ?? {});
  const ovNext = JSON.stringify(view3dOf(next).overrides ?? {});
  if (ovPrev !== ovNext) return undefined;
  if (prev.wallTypes !== next.wallTypes || prev.openingTypes !== next.openingTypes) return undefined;

  const alterados: string[] = [];
  for (const id of Object.keys(next.elements)) {
    if (prev.elements[id] !== next.elements[id]) {
      alterados.push(id);
      if (alterados.length > MAX_ELEMENTOS_LOCAL) return undefined;
    }
  }
  for (const id of Object.keys(prev.elements)) {
    if (!(id in next.elements)) {
      alterados.push(id);
      if (alterados.length > MAX_ELEMENTOS_LOCAL) return undefined;
    }
  }
  if (alterados.length === 0) return new Float32Array(0);

  const caixas: Box6[] = [];
  for (const id of alterados) {
    const ePrev = prev.elements[id];
    const eNext = next.elements[id];
    const bPrev = ePrev ? boxDoElemento(prev, ePrev) : null;
    const bNext = eNext ? boxDoElemento(next, eNext) : null;
    if ((ePrev && !bPrev) || (eNext && !bNext)) return undefined;
    if (bPrev && bNext) caixas.push(unirBox(bPrev, bNext));
    else if (bPrev) caixas.push(bPrev);
    else if (bNext) caixas.push(bNext);
  }
  const out = new Float32Array(caixas.length * 6);
  for (let i = 0; i < caixas.length; i++) out.set(caixas[i]!, i * 6);
  return out;
}

export class MotorPartesVista3d {
  private construtor = new ConstrutorVetoresPorParte();
  private handle = 0;
  private idsPorChave = new Map<string, number>();
  private proxId = 1;
  private projetoAnterior: Project | null = null;
  private box = new THREE.Box3();
  private boxEnquadramento = new THREE.Box3();
  private caixasPendentes: Float32Array | undefined = undefined;
  private temPendenciaCaixas = false;

  private idDaChave(chave: string): number {
    if (chave === CHAVE_PARTE_GLOBAL) return ID_GLOBAL;
    let id = this.idsPorChave.get(chave);
    if (id === undefined) {
      id = this.proxId++;
      this.idsPorChave.set(chave, id);
    }
    return id;
  }

  atualizarProjeto(
    p: Project,
    resolvidos?: ReadonlyMap<Id, ResolvedLevel>,
    caixasExternas?: Float32Array | null,
  ): boolean {
    if (!vista3dPartesWasmDisponivel()) return false;
    if (this.handle === 0) {
      this.handle = criarCenaPartesVista3dWasm();
      if (this.handle === 0) return false;
    }
    const caixas = caixasExternas === null
      ? undefined
      : (caixasExternas ?? caixasAlteradasVista3d(this.projetoAnterior, p));
    const conj = this.construtor.atualizar(p, false, resolvidos);
    for (const chaveRem of conj.removidas) {
      const id = this.idsPorChave.get(chaveRem);
      if (id !== undefined) removerParteVista3dWasm(this.handle, id);
      this.idsPorChave.delete(chaveRem);
    }
    for (const chave of conj.sujas) {
      const v = conj.partes.get(chave);
      if (!v) continue;
      definirParteVista3dWasm(
        this.handle,
        this.idDaChave(chave),
        v.trianglePositions,
        v.triangleIndices,
        v.edges,
      );
    }
    this.box.copy(conj.box);
    this.boxEnquadramento.copy(conj.boxEnquadramento);
    if (conj.removidas.length > 0 || !caixas) {
      this.caixasPendentes = undefined;
      this.temPendenciaCaixas = true;
    } else if (!this.temPendenciaCaixas || this.caixasPendentes !== undefined) {
      this.caixasPendentes = this.caixasPendentes
        ? Float32Array.of(...this.caixasPendentes, ...caixas)
        : caixas;
      this.temPendenciaCaixas = true;
    }
    this.projetoAnterior = p;
    return true;
  }

  linhasOcultas(p: Project, vp: SheetViewport): Float32Array | null {
    if (this.handle === 0 || this.box.isEmpty()) return new Float32Array(0);
    const params = parametrosDaCameraVista3d(p, vp, this.box, this.boxEnquadramento);
    const segs = linhasOcultasPartesVista3dWasm(this.handle, params, this.caixasPendentes);
    this.caixasPendentes = undefined;
    this.temPendenciaCaixas = false;
    return segs;
  }

  stats(): StatsVista3dPartesWasm | null {
    return this.handle === 0 ? null : statsVista3dPartesWasm(this.handle);
  }

  limpar(): void {
    if (this.handle !== 0) {
      destruirCenaPartesVista3dWasm(this.handle);
      this.handle = 0;
    }
    this.construtor.limpar();
    this.idsPorChave.clear();
    this.proxId = 1;
    this.projetoAnterior = null;
    this.box.makeEmpty();
    this.boxEnquadramento.makeEmpty();
    this.caixasPendentes = undefined;
    this.temPendenciaCaixas = false;
  }
}
