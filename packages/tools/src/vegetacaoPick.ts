import { dist, type Vec2 } from '@hestia/geom';
import { isEspalhamento, isPlanta, isTrepadeira, isWall, type Id, type Project } from '@hestia/model';
import { plantasDoEspalhamento, type PlantaGerada } from '@hestia/engine';

/** Plantas geradas de cada espalhamento, guardadas por projeto (imutável): passar o mouse não refaz o sorteio. */
const MEMO = new WeakMap<Project, Map<Id, PlantaGerada[]>>();

function geradas(p: Project, id: Id): PlantaGerada[] {
  let m = MEMO.get(p);
  if (!m) {
    m = new Map();
    MEMO.set(p, m);
  }
  let l = m.get(id);
  if (!l) {
    const e = p.elements[id];
    l = isEspalhamento(e) ? plantasDoEspalhamento(p, e) : [];
    m.set(id, l);
  }
  return l;
}

function distSeg(q: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return dist(q, { x: a.x + dx * t, y: a.y + dy * t });
}

/** Planta, espalhamento ou trepadeira sob o cursor, em planta e no nível ativo; oculto não é alvo. A mais recente ganha. */
export function pickVegetacaoAt(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>): Id | null {
  const tol = 4 * mpp;
  const els = Object.values(p.elements)
    .filter((e) => (isPlanta(e) || isEspalhamento(e) || isTrepadeira(e)) && e.levelId === levelId && !hidden?.has(e.id))
    .sort((a, b) => ('order' in b ? b.order : 0) - ('order' in a ? a.order : 0));
  for (const e of els) {
    if (isPlanta(e)) {
      if (dist(at, e.at) <= Math.max(e.copa / 2, tol)) return e.id;
    } else if (isEspalhamento(e)) {
      if (geradas(p, e.id).some((g) => dist(at, g.at) <= Math.max(g.copa / 2, tol))) return e.id;
      if (e.forma === 'cerca' && e.tracado.some((v, i) => i > 0 && distSeg(at, e.tracado[i - 1]!, v) <= Math.max(e.raio, tol))) return e.id;
    } else if (isTrepadeira(e)) {
      const w = p.elements[e.hostId];
      if (isWall(w) && distSeg(at, w.a, w.b) <= tol * 2) return e.id;
    }
  }
  return null;
}

/** Vegetação dentro da janela de seleção: plantas pelo centro; espalhamento se alguma planta dele cai na janela. */
export function vegetacaoIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, hidden?: ReadonlySet<Id>): Id[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const dentro = (q: Vec2): boolean => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
  const ids: Id[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'planta' && e.kind !== 'espalhamento' && e.kind !== 'trepadeira') continue;
    if (e.levelId !== levelId || hidden?.has(e.id)) continue;
    if (isPlanta(e)) {
      if (dentro(e.at)) ids.push(e.id);
    } else if (isEspalhamento(e)) {
      if (geradas(p, e.id).some((g) => dentro(g.at))) ids.push(e.id);
    } else {
      const w = p.elements[e.hostId];
      if (isWall(w) && dentro(w.a) && dentro(w.b)) ids.push(e.id);
    }
  }
  return ids;
}
