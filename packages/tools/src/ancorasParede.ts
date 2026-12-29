import type { Vec2 } from '@hestia/geom';
import { frameOfWall, wallZRange } from '@hestia/engine';
import { isWall, type Id, type Project } from '@hestia/model';
import type { Ancora } from './ancoras.ts';

/*
 * Faces das paredes retas como alvo de encaixe: os cantos onde as faces de duas paredes se cruzam (o canto interno
 * e o externo), qualquer ponto ao longo de uma face e a preferência pelo lado em que o cursor está.
 */

/** Lado de uma parede em que um ponto está: origem e normal do eixo, meio da seção e coordenada do ponto. */
export interface LadoDeParede {
  ax: number;
  ay: number;
  nx: number;
  ny: number;
  meio: number;
  s: number;
}

interface Face {
  id: Id;
  a: Vec2;
  b: Vec2;
  z0: number;
  z1: number;
  lado: LadoDeParede;
}

const porProjeto = new WeakMap<Project, Map<Id, { faces: Face[]; cantos: Ancora[] }>>();

function facesDaParede(p: Project, id: Id): Face[] {
  const e = p.elements[id];
  const f = e && isWall(e) ? frameOfWall(p, id) : null;
  if (!e || !isWall(e) || !f || f.arc) return [];
  const { z0, height } = wallZRange(p, e);
  return [f.sExt, f.sInt].map((s) => ({
    id,
    a: { x: f.a.x + f.n.x * s, y: f.a.y + f.n.y * s },
    b: { x: f.b.x + f.n.x * s, y: f.b.y + f.n.y * s },
    z0,
    z1: z0 + height,
    lado: { ax: f.a.x, ay: f.a.y, nx: f.n.x, ny: f.n.y, meio: f.sMid, s },
  }));
}

/** Cruzamento de duas faces, se cair nos dois trechos (com folga, para o canto externo). */
function cruzamento(m: Face, n: Face, folga: number): Vec2 | null {
  const r = { x: m.b.x - m.a.x, y: m.b.y - m.a.y };
  const q = { x: n.b.x - n.a.x, y: n.b.y - n.a.y };
  const lr = Math.hypot(r.x, r.y);
  const lq = Math.hypot(q.x, q.y);
  const det = r.x * q.y - r.y * q.x;
  if (Math.abs(det) < 1e-6 * lr * lq) return null;
  const t = ((n.a.x - m.a.x) * q.y - (n.a.y - m.a.y) * q.x) / det;
  const u = ((n.a.x - m.a.x) * r.y - (n.a.y - m.a.y) * r.x) / det;
  const fora = (v: number, l: number): boolean => v * l < -folga || (v - 1) * l > folga;
  return fora(t, lr) || fora(u, lq) ? null : { x: m.a.x + r.x * t, y: m.a.y + r.y * t };
}

function doNivel(p: Project, levelId: Id): { faces: Face[]; cantos: Ancora[] } {
  let niveis = porProjeto.get(p);
  if (!niveis) porProjeto.set(p, (niveis = new Map()));
  let dados = niveis.get(levelId);
  if (dados) return dados;
  const faces = Object.values(p.elements).flatMap((e) => (isWall(e) && e.levelId === levelId ? facesDaParede(p, e.id) : []));
  // Só pares cujas caixas se tocam: ordenadas em x, a varredura para no primeiro que começa depois.
  const FOLGA = 0.4;
  const caixas = faces
    .map((f) => ({ f, x0: Math.min(f.a.x, f.b.x), x1: Math.max(f.a.x, f.b.x), y0: Math.min(f.a.y, f.b.y), y1: Math.max(f.a.y, f.b.y) }))
    .sort((m, n) => m.x0 - n.x0);
  const cantos: Ancora[] = [];
  caixas.forEach((m, i) => {
    for (let j = i + 1; j < caixas.length && caixas[j]!.x0 <= m.x1 + FOLGA; j++) {
      const n = caixas[j]!;
      if (n.f.id === m.f.id || n.y0 > m.y1 + FOLGA || n.y1 < m.y0 - FOLGA) continue;
      const x = cruzamento(m.f, n.f, FOLGA / 2);
      if (!x) continue;
      for (const z of new Set([m.f.z0, m.f.z1])) cantos.push({ id: m.f.id, tipo: 'canto', x: x.x, y: x.y, z, lados: [m.f.lado, n.f.lado], parceiro: n.f.id });
    }
  });
  dados = { faces, cantos };
  niveis.set(levelId, dados);
  return dados;
}

/** Cantos formados pelas faces de paredes que se encontram no nível. */
export const cantosDeParedes = (p: Project, levelId: Id): Ancora[] => doNivel(p, levelId).cantos;

/** 0 = face do lado do cursor; 1 por parede cuja face fica do outro lado; 0,5 para o eixo da parede. */
export function penalidadeDeLado(a: { lados?: readonly LadoDeParede[] | undefined }, cursor: Vec2): number {
  let n = 0;
  for (const l of a.lados ?? []) {
    const ponto = l.s - l.meio;
    if (Math.abs(ponto) < 1e-6) n += 0.5;
    else if (((cursor.x - l.ax) * l.nx + (cursor.y - l.ay) * l.ny - l.meio) * ponto < 0) n += 1;
  }
  return n;
}

/** Ponto mais próximo sobre uma face de parede, até `tol` (m); vale a face do lado do cursor. */
export function ancoraNaFace(p: Project, levelId: Id, q: Vec2, tol: number, fora: ReadonlySet<Id>): Ancora | null {
  let melhor: Ancora | null = null;
  let nota = Infinity;
  for (const f of doNivel(p, levelId).faces) {
    // Longe em x ou y já não alcança: a maioria das faces sai aqui, sem conta nem objeto.
    if ((f.a.x < q.x - tol && f.b.x < q.x - tol) || (f.a.x > q.x + tol && f.b.x > q.x + tol)) continue;
    if ((f.a.y < q.y - tol && f.b.y < q.y - tol) || (f.a.y > q.y + tol && f.b.y > q.y + tol)) continue;
    if (fora.has(f.id)) continue;
    const dx = f.b.x - f.a.x;
    const dy = f.b.y - f.a.y;
    const t = Math.max(0, Math.min(1, ((q.x - f.a.x) * dx + (q.y - f.a.y) * dy) / (dx * dx + dy * dy || 1)));
    const ponto = { x: f.a.x + dx * t, y: f.a.y + dy * t };
    const d = Math.hypot(q.x - ponto.x, q.y - ponto.y);
    if (d > tol) continue;
    const n = penalidadeDeLado({ lados: [f.lado] }, q) * 1000 + d;
    if (n < nota) {
      nota = n;
      melhor = { id: f.id, tipo: 'face', x: ponto.x, y: ponto.y, z: f.z0, lados: [f.lado] };
    }
  }
  return melhor;
}
