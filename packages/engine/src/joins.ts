import { cross, dist, dot, arcTangentAt as arcTan, GradeDeCaixas, type Box } from '@hestia/geom';
import { endTangent, pointAt, toLocal, type WallFrame } from './frame.ts';
import type { EndRef, WallEnds } from './joinTypes.ts';
import { flatEnd, setEnd, both, buttAgainst } from './joinSides.ts';
import { joinPair, toCenterline } from './joinPair.ts';
import { nodeOfWalls } from './joinNode.ts';

export type { EndSpec, MiterSide, SideSpec, WallEnds } from './joinTypes.ts';
export { miterBreaks, miterPoint } from './joinSides.ts';

/** Tolerância padrão de junção (m); o projeto pode sobrescrever (Project.settings.joinTolerance). */
export const DEFAULT_JOIN_TOL = 0.02;
/** ~2° — abaixo disso as paredes são consideradas colineares. */
const COLLINEAR_SIN = 0.035;

/** Duas paredes se encontram em altura (faixas verticais se sobrepõem). Sem faixa conhecida, assume que sim. */
function zOverlap(a: WallFrame, b: WallFrame): boolean {
  if (!a.z || !b.z) return true;
  return a.z.z0 < b.z.top - 1e-6 && b.z.z0 < a.z.top - 1e-6;
}

function groupEnds(refs: EndRef[], tol: number): EndRef[][] {
  const parent = refs.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r]!;
    return r;
  };
  // Pontas a até `tol` uma da outra: grade de pontos (consulta local) no lugar do laço de todas contra todas.
  const pontos: Box[] = refs.map((r) => ({ minX: r.o.x, minY: r.o.y, maxX: r.o.x, maxY: r.o.y }));
  const grade = new GradeDeCaixas(pontos, Math.max(tol * 4, 1e-6));
  for (let i = 0; i < refs.length; i++) {
    for (const j of grade.consulta(pontos[i]!, tol)) {
      if (j <= i) continue;
      if (refs[i]!.f === refs[j]!.f) continue;
      if (!zOverlap(refs[i]!.f, refs[j]!.f)) continue;
      if (dist(refs[i]!.o, refs[j]!.o) <= tol) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, EndRef[]>();
  refs.forEach((r, i) => {
    const k = find(i);
    const g = groups.get(k) ?? [];
    g.push(r);
    groups.set(k, g);
  });
  return [...groups.values()];
}

/**
 * Índice de vizinhança dos quadros de um nível (guardado por lista de quadros e tolerância): caixa de cada parede
 * engordada pelo alcance de qualquer teste de junção (espessura, linha de localização e tolerância), numa grade.
 * `findTee`, `cornerHostOf` e `endPartners` só olham as paredes cuja caixa contém a ponta, não todas.
 */
interface IndiceDeQuadros {
  tol: number;
  grade: GradeDeCaixas;
  posicao: Map<WallFrame, number>;
  porId: Map<string, WallFrame>;
  refs: EndRef[];
  refsDe: EndRef[][];
}
const indices = new WeakMap<WallFrame[], IndiceDeQuadros>();

function caixaDoQuadro(f: WallFrame, tol: number): Box {
  const ps = f.arc ? [{ x: f.arc.center.x - f.arc.radius, y: f.arc.center.y - f.arc.radius }, { x: f.arc.center.x + f.arc.radius, y: f.arc.center.y + f.arc.radius }] : [f.a, f.b];
  const k = f.thickness + Math.abs(f.sHi) + Math.abs(f.sLo) + Math.abs(f.sMid) + 2 * tol + 1e-6;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of [...ps, f.a, f.b]) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX: minX - k, minY: minY - k, maxX: maxX + k, maxY: maxY + k };
}

function indiceDe(frames: WallFrame[], tol: number): IndiceDeQuadros {
  const antes = indices.get(frames);
  if (antes && antes.tol === tol) return antes;
  const refs = refsOf(frames);
  const refsDe: EndRef[][] = frames.map(() => []);
  const posicao = new Map<WallFrame, number>();
  const porId = new Map<string, WallFrame>();
  frames.forEach((f, i) => {
    posicao.set(f, i);
    if (!porId.has(f.wall.id)) porId.set(f.wall.id, f);
  });
  for (const r of refs) refsDe[posicao.get(r.f)!]!.push(r);
  const v: IndiceDeQuadros = { tol, grade: new GradeDeCaixas(frames.map((f) => caixaDoQuadro(f, tol))), posicao, porId, refs, refsDe };
  indices.set(frames, v);
  return v;
}

/** Quadros (em ordem da lista) cuja vizinhança contém o ponto. */
const vizinhosDe = (ix: IndiceDeQuadros, o: { x: number; y: number }): number[] => ix.grade.consulta({ minX: o.x, minY: o.y, maxX: o.x, maxY: o.y });

/** Extremidades de outras paredes no mesmo ponto: serve à interface (alterar a junção dos dois lados). */
export function endPartners(frames: WallFrame[], wallId: string, which: 'a' | 'b', tol = DEFAULT_JOIN_TOL): Array<{ wallId: string; end: 'a' | 'b' }> {
  const ix = indiceDe(frames, tol);
  const me = ix.porId.get(wallId);
  if (!me) return [];
  const o = which === 'a' ? me.a : me.b;
  const out: Array<{ wallId: string; end: 'a' | 'b' }> = [];
  for (const i of vizinhosDe(ix, o)) {
    const f = frames[i]!;
    if (f === me || !zOverlap(me, f)) continue;
    if (dist(f.a, o) <= tol) out.push({ wallId: f.wall.id, end: 'a' });
    if (dist(f.b, o) <= tol) out.push({ wallId: f.wall.id, end: 'b' });
  }
  return out;
}

/**
 * Canto com a extremidade de outra parede: a ponta cai sobre a tampa da outra (até a tolerância do plano da
 * extremidade, e até meia espessura para os lados, incluindo a face externa). Pega o caso de desenhar pela face: o eixo
 * fica a meia espessura do eixo vizinho, então a junção por eixo não encontra par, mas a geometria mostra um canto (J-01).
 * Ponta mais longe do plano da tampa não é canto: fica como T ou livre.
 */
function cornerHostOf(r: EndRef, ix: IndiceDeQuadros, tol: number, taken: Set<EndRef>): EndRef | null {
  let best: { h: EndRef; d: number } | null = null;
  for (const h of vizinhosDe(ix, r.o).flatMap((i) => ix.refsDe[i]!)) {
    if (h.f === r.f || taken.has(h) || !zOverlap(r.f, h.f)) continue;
    if (Math.abs(cross(r.dir, h.dir)) < COLLINEAR_SIN) continue;
    const loc = toLocal(h.f, r.o);
    const tEnd = h.which === 'a' ? 0 : h.f.length;
    if (Math.abs(loc.t - tEnd) > tol) continue;
    if (Math.abs(loc.s - h.f.sMid) > h.f.thickness / 2 + tol) continue;
    const d = dist(r.o, h.o);
    if (!best || d < best.d) best = { h, d };
  }
  return best ? best.h : null;
}

function resolveNode(out: Map<string, WallEnds>, g: EndRef[]): void {
  if (g.length === 2) {
    const [a, b] = g as [EndRef, EndRef];
    if (Math.abs(cross(a.dir, b.dir)) < COLLINEAR_SIN) return; // continuação ou sobreposição: corte reto
    joinPair(out, a, b);
    return;
  }
  // 3+ paredes: procura um par colinear (parede "passante" dividida no nó).
  const pares: Array<[number, number]> = [];
  for (let i = 0; i < g.length; i++) {
    for (let j = i + 1; j < g.length; j++) {
      if (Math.abs(cross(g[i]!.dir, g[j]!.dir)) < COLLINEAR_SIN && dot(g[i]!.dir, g[j]!.dir) < 0) pares.push([i, j]);
    }
  }
  const pair = pares.length === 1 ? pares[0]! : null;
  if (pair) {
    const through = g[pair[0]]!.f;
    g.forEach((r, i) => {
      if (i === pair![0] || i === pair![1]) return;
      const spec = buttAgainst(r, through) ?? toCenterline(r, through);
      if (spec) setEnd(out, r, both(spec));
    });
    return;
  }
  nodeOfWalls(out, g);
}

function findTee(r: EndRef, frames: WallFrame[], tol: number): WallFrame | null {
  let best: { g: WallFrame; sd: number } | null = null;
  const ix = indiceDe(frames, tol);
  for (const g of vizinhosDe(ix, r.o).map((i) => frames[i]!)) {
    if (g === r.f || !zOverlap(r.f, g)) continue;
    const loc = toLocal(g, r.o);
    const sd = Math.abs(loc.s - g.sMid);
    if (loc.t < -tol || loc.t > g.length + tol) continue;
    if (sd > g.thickness / 2 + tol) continue;
    const gt = g.arc ? arcTan(g.arc, loc.t) : g.u;
    if (Math.abs(cross(r.dir, gt)) < 0.1) continue;
    if (!best || sd < best.sd) best = { g, sd };
  }
  return best ? best.g : null;
}

/** Fim isolado que cai dentro de outra parede vira junção em T. */
function tryTee(out: Map<string, WallEnds>, r: EndRef, frames: WallFrame[], tol: number): void {
  const host = findTee(r, frames, tol);
  if (!host) return;
  const spec = buttAgainst(r, host) ?? toCenterline(r, host);
  if (spec) setEnd(out, r, both(spec));
}

export type JoinStatus =
  | { kind: 'free' }
  | { kind: 'disallowed' }
  /** Duas paredes no mesmo ponto: a configuração de junção se aplica. */
  | { kind: 'pair'; partners: Array<{ wallId: string; end: 'a' | 'b' }> }
  /** Três ou mais paredes no mesmo ponto. */
  | { kind: 'node'; partners: Array<{ wallId: string; end: 'a' | 'b' }> }
  /** Extremidade encostando no meio de outra parede (encosto fixo). */
  | { kind: 'tee'; hostId: string };

/** Situação de uma extremidade de parede, para a interface mostrar o que se pode configurar. */
export function joinStatus(frames: WallFrame[], wallId: string, which: 'a' | 'b', tol = DEFAULT_JOIN_TOL): JoinStatus {
  const ix = indiceDe(frames, tol);
  const f = ix.porId.get(wallId);
  if (!f) return { kind: 'free' };
  if (which === 'a' ? f.wall.noJoinStart : f.wall.noJoinEnd) return { kind: 'disallowed' };
  const partners = endPartners(frames, wallId, which, tol).filter((p) => {
    const other = ix.porId.get(p.wallId)!;
    return !(p.end === 'a' ? other.wall.noJoinStart : other.wall.noJoinEnd);
  });
  if (partners.length === 1) return { kind: 'pair', partners };
  if (partners.length > 1) return { kind: 'node', partners };
  // Sem par pelo eixo: se a ponta cai na zona de extremidade de outra parede, é canto com ela (mesma regra do motor).
  const me = ix.refsDe[ix.posicao.get(f)!]!.find((r) => r.which === which);
  const corner = me ? cornerHostOf(me, ix, tol, new Set()) : null;
  if (corner) return { kind: 'pair', partners: [{ wallId: corner.f.wall.id, end: corner.which }] };
  const o = which === 'a' ? f.a : f.b;
  const tg = endTangent(f, which);
  const host = findTee({ f, which, o, dir: which === 'a' ? tg : { x: -tg.x, y: -tg.y } }, frames, tol);
  return host ? { kind: 'tee', hostId: host.wall.id } : { kind: 'free' };
}

/** Extremidades que podem se unir (as de `noJoin` ficam de fora), com o ponto e a direção de cada uma. */
function refsOf(frames: WallFrame[]): EndRef[] {
  const refs: EndRef[] = [];
  for (const f of frames) {
    if (!f.wall.noJoinStart) refs.push({ f, which: 'a', o: pointAt(f, 0, 0), dir: endTangent(f, 'a') });
    if (!f.wall.noJoinEnd) refs.push({ f, which: 'b', o: pointAt(f, f.length, 0), dir: ((u) => ({ x: -u.x, y: -u.y }))(endTangent(f, 'b')) });
  }
  return refs;
}

/** Calcula como cada fim de parede é cortado, levando em conta as demais paredes do nível. */
export function computeEnds(frames: WallFrame[], tol = DEFAULT_JOIN_TOL): Map<string, WallEnds> {
  const out = new Map<string, WallEnds>();
  for (const f of frames) {
    out.set(f.wall.id, { a: flatEnd(0), b: flatEnd(f.length) });
  }
  const ix = indiceDe(frames, tol);
  const refs = ix.refs;
  const grouped = new Set<EndRef>();
  for (const g of groupEnds(refs, tol)) {
    if (g.length >= 2) {
      g.forEach((r) => grouped.add(r));
      resolveNode(out, g);
    }
  }
  // Canto por geometria: ponta livre na zona de extremidade de outra parede livre forma canto com ela, não T.
  for (const r of refs) {
    if (grouped.has(r)) continue;
    const h = cornerHostOf(r, ix, tol, grouped);
    if (!h) continue;
    grouped.add(r);
    grouped.add(h);
    resolveNode(out, [r, h]);
  }
  for (const r of refs) if (!grouped.has(r)) tryTee(out, r, frames, tol);
  return out;
}
