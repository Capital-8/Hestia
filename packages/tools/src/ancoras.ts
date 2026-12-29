import type { Vec2 } from '@hestia/geom';
import { frameOfWall, ligacoesDoComponenteNoMundo, pointAt, resolverComponente, wallZRange, type WallFrame } from '@hestia/engine';
import {
  beamPolygon, columnElevationSpan, columnPolygon, findBeamType, findColumnType, findFootingType, footingPolygon, isBeam, isColumn, isComponent,
  isFooting, isFurniture, isWall, levelElevation, type Element, type Id, type Project,
} from '@hestia/model';
import { caixaDaMalha } from './caixaDaMalha.ts';
import { cantosDeParedes, penalidadeDeLado, type LadoDeParede } from './ancorasParede.ts';
import { furnitureOutline } from './furnitureFootprint.ts';

/*
 * Pontos de ancoragem do Mover e do Copiar: cantos, meios das arestas, centro e pontos de ligação de cada peça.
 * Guardados por elemento (os elementos são imutáveis), então mexer numa peça só recalcula a dela.
 */

export type TipoAncora = 'canto' | 'meio' | 'centro' | 'ligacao' | 'face';

export interface Ancora {
  id: Id;
  tipo: TipoAncora;
  x: number;
  y: number;
  /** Cota absoluta (m). */
  z: number;
  /** Em parede: de que lado dela o ponto está (decide o encaixe conforme o lado do cursor). */
  lados?: readonly LadoDeParede[];
  /** Canto entre duas paredes: a segunda (mover qualquer uma delas tira o canto dos alvos). */
  parceiro?: Id;
}

/** Prisma da peça: anel em planta e as cotas absolutas (contorno do fantasma e das medidas). */
export interface Contorno {
  id: Id;
  ring: readonly Vec2[];
  z0: number;
  z1: number;
}

/** Altura usada quando o elemento não informa a própria. */
const ALTURA_PADRAO = 0.1;

/** Cantos, meios (de baixo e de cima), arestas verticais e centro de um prisma de contorno `ring` entre `z0` e `z1`. */
function prisma(id: Id, ring: readonly Vec2[], z0: number, z1: number, contornos: Contorno[]): Ancora[] {
  if (ring.length === 0) return [];
  contornos.push({ id, ring, z0, z1 });
  const out: Ancora[] = [];
  const zs = z1 - z0 > 1e-6 ? [z0, z1] : [z0];
  const n = ring.length;
  // Contorno muito detalhado (círculo, curva): só a caixa envolvente, para as marcas não virarem um colar.
  if (n > 16) {
    const xs = ring.map((q) => q.x);
    const ys = ring.map((q) => q.y);
    const [ax, bx, ay, by] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    contornos.pop();
    return prisma(id, [{ x: ax, y: ay }, { x: bx, y: ay }, { x: bx, y: by }, { x: ax, y: by }], z0, z1, contornos);
  }
  for (const z of zs) {
    for (let i = 0; i < n; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % n]!;
      out.push({ id, tipo: 'canto', x: a.x, y: a.y, z });
      if (n > 2 || i === 0) out.push({ id, tipo: 'meio', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z });
    }
  }
  if (zs.length === 2) for (const a of ring) out.push({ id, tipo: 'meio', x: a.x, y: a.y, z: (z0 + z1) / 2 });
  const cx = ring.reduce((s, p) => s + p.x, 0) / n;
  const cy = ring.reduce((s, p) => s + p.y, 0) / n;
  out.push({ id, tipo: 'centro', x: cx, y: cy, z: (z0 + z1) / 2 });
  return out;
}

/** Contorno da parede curva: a face de fora num sentido e a de dentro no outro. */
function anelCurvo(f: WallFrame): Vec2[] {
  const passos = 48;
  const face = (s: number): Vec2[] => Array.from({ length: passos + 1 }, (_, i) => pointAt(f, (f.length * i) / passos, s));
  return [...face(f.sHi), ...face(f.sLo).reverse()];
}

function calcular(p: Project, e: Element, c: Contorno[]): Ancora[] {
  const elev = 'levelId' in e && typeof e.levelId === 'string' ? levelElevation(p, e.levelId) : 0;
  if (isComponent(e)) {
    const caixa = caixaDaMalha(p, e);
    if (!caixa) return [{ id: e.id, tipo: 'centro', x: e.x, y: e.y, z: elev + e.z }];
    const cos = Math.cos(e.rotation);
    const sen = Math.sin(e.rotation);
    const mundo = (x: number, y: number): Vec2 => {
      const lx = e.mirrored ? -x : x;
      return { x: e.x + lx * cos - y * sen, y: e.y + lx * sen + y * cos };
    };
    const [x0, y0, z0] = caixa.min;
    const [x1, y1, z1] = caixa.max;
    const out = prisma(e.id, [mundo(x0, y0), mundo(x1, y0), mundo(x1, y1), mundo(x0, y1)], elev + e.z + z0, elev + e.z + z1, c);
    // Ponto de inserção da peça (nem sempre é o centro da caixa).
    out.push({ id: e.id, tipo: 'centro', x: e.x, y: e.y, z: elev + e.z });
    if ((p.componentFamilies?.[e.familyId]?.ligacoes?.length ?? 0) > 0) {
      for (const l of ligacoesDoComponenteNoMundo(resolverComponente(p, e), e)) {
        out.push({ id: e.id, tipo: 'ligacao', x: l.posicaoMundo[0], y: l.posicaoMundo[1], z: elev + l.posicaoMundo[2] });
      }
    }
    return out;
  }
  if (isWall(e)) {
    const f = frameOfWall(p, e.id);
    if (!f) return [];
    const { z0, height } = wallZRange(p, e);
    const out: Ancora[] = [];
    const meio = f.arc ? null : { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 };
    const t = f.thickness / 2;
    const face = (q: Vec2, d: number): Vec2 => ({ x: q.x + f.n.x * d, y: q.y + f.n.y * d });
    const d = (f.sign ?? 1) * (f.extOffset - t);
    c.push({ id: e.id, ring: f.arc ? anelCurvo(f) : [face(f.a, d + t), face(f.b, d + t), face(f.b, d - t), face(f.a, d - t)], z0, z1: z0 + height });
    const lado = (k: number): LadoDeParede => ({ ax: f.a.x, ay: f.a.y, nx: f.n.x, ny: f.n.y, meio: d, s: k });
    const eixo = f.arc ? [] : [lado(d)];
    for (const z of [z0, z0 + height]) {
      for (const q of [f.a, f.b]) {
        out.push({ id: e.id, tipo: 'canto', x: q.x, y: q.y, z, lados: eixo });
        if (f.arc) continue;
        for (const k of [d + t, d - t]) out.push({ id: e.id, tipo: 'canto', ...face(q, k), z, lados: [lado(k)] });
      }
      if (meio) out.push({ id: e.id, tipo: 'meio', ...meio, z, lados: eixo });
    }
    if (meio) out.push({ id: e.id, tipo: 'centro', ...meio, z: z0 + height / 2 });
    return out;
  }
  if (isColumn(e)) {
    const { z0, z1 } = columnElevationSpan(p, e);
    return prisma(e.id, columnPolygon(e, findColumnType(p, e.typeId)), z0, z1, c);
  }
  if (isBeam(e)) return prisma(e.id, beamPolygon(e, findBeamType(p, e.typeId)), elev, elev + ALTURA_PADRAO, c);
  if (isFooting(e)) return prisma(e.id, footingPolygon(e, findFootingType(p, e.typeId)), elev, elev + ALTURA_PADRAO, c);
  if (isFurniture(e)) {
    const asset = p.furniture?.assets[e.assetId];
    if (asset) return prisma(e.id, furnitureOutline(e, asset), elev, elev + ALTURA_PADRAO, c);
  }
  const g = e as { boundary?: Vec2[]; a?: Vec2; b?: Vec2; x?: number; y?: number; at?: Vec2 };
  if (g.boundary && g.boundary.length >= 3) return prisma(e.id, g.boundary, elev, elev, c);
  if (g.a && g.b) return prisma(e.id, [g.a, g.b], elev, elev, c);
  if (g.at) return [{ id: e.id, tipo: 'centro', x: g.at.x, y: g.at.y, z: elev }];
  if (typeof g.x === 'number' && typeof g.y === 'number') return [{ id: e.id, tipo: 'centro', x: g.x, y: g.y, z: elev }];
  return [];
}

interface Guardado {
  familias: Project['componentFamilies'];
  levels: Project['levels'];
  pontos: Ancora[];
  contornos: Contorno[];
}

const porElemento = new WeakMap<Element, Guardado>();
const porProjeto = new WeakMap<Project, Map<Id, Ancora[]>>();

function guardado(p: Project, id: Id): Guardado | null {
  const e = p.elements[id];
  if (!e) return null;
  const g = porElemento.get(e);
  if (g && g.familias === p.componentFamilies && g.levels === p.levels) return g;
  const contornos: Contorno[] = [];
  const novo = { familias: p.componentFamilies, levels: p.levels, pontos: calcular(p, e, contornos), contornos };
  porElemento.set(e, novo);
  return novo;
}

/** Âncoras de um elemento (vazio se não existe ou não tem geometria própria). */
export const ancorasDoElemento = (p: Project, id: Id): Ancora[] => guardado(p, id)?.pontos ?? [];

/** Contorno em prisma do elemento (vazio quando ele é só um ponto). */
export const contornoDoElemento = (p: Project, id: Id): Contorno[] => guardado(p, id)?.contornos ?? [];

/** Âncoras de tudo que está no nível (alvos do destino). */
export function ancorasDoNivel(p: Project, levelId: Id): Ancora[] {
  let niveis = porProjeto.get(p);
  if (!niveis) porProjeto.set(p, (niveis = new Map()));
  let lista = niveis.get(levelId);
  if (!lista) {
    lista = [];
    for (const e of Object.values(p.elements)) {
      if ((e as { levelId?: Id }).levelId !== levelId) continue;
      for (const a of ancorasDoElemento(p, e.id)) lista.push(a);
    }
    for (const a of cantosDeParedes(p, levelId)) lista.push(a);
    niveis.set(levelId, lista);
  }
  return lista;
}

// Com milhares de pontos, varrer todos a cada movimento do cursor pesa: grade por lista, montada uma vez.
const CELULA_M = 1;
const grades = new WeakMap<readonly Ancora[], Map<string, number[]>>();

/** Os pontos das células em volta de `q`, na ordem da lista (o desempate não muda). */
function vizinhas(lista: readonly Ancora[], q: Vec2, tol: number): readonly Ancora[] {
  const de = (v: number): number => Math.floor(v / CELULA_M);
  const x0 = de(q.x - tol), x1 = de(q.x + tol), y0 = de(q.y - tol), y1 = de(q.y + tol);
  if (lista.length < 200 || (x1 - x0 + 1) * (y1 - y0 + 1) > 64) return lista;
  let grade = grades.get(lista);
  if (!grade) {
    const nova = new Map<string, number[]>();
    lista.forEach((a, i) => {
      const k = `${de(a.x)},${de(a.y)}`;
      const celula = nova.get(k);
      if (celula) celula.push(i);
      else nova.set(k, [i]);
    });
    grades.set(lista, (grade = nova));
  }
  const achadas: number[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) achadas.push(...(grade.get(`${x},${y}`) ?? []));
  return achadas.sort((a, b) => a - b).map((i) => lista[i]!);
}

/**
 * Âncora mais próxima do ponto em planta, dentro de `tol` (m). Em parede vale a face do lado do cursor; no empate,
 * ligações e cantos ganham do meio.
 */
export function ancoraMaisProxima(lista: readonly Ancora[], q: Vec2, tol: number): Ancora | null {
  let melhor: Ancora | null = null;
  let d2 = tol * tol;
  let lado = Infinity;
  for (const a of vizinhas(lista, q, tol)) {
    const d = (a.x - q.x) ** 2 + (a.y - q.y) ** 2;
    if (d > tol * tol) continue;
    const n = penalidadeDeLado(a, q);
    if (n > lado) continue;
    const empate = melhor !== null && d <= d2 + 1e-9 && a.tipo !== 'meio' && melhor.tipo === 'meio';
    if (n < lado || d < d2 - 1e-9 || empate) {
      melhor = a;
      d2 = d;
      lado = n;
    }
  }
  return melhor;
}
