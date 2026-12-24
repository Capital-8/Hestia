import { boxOf, ringArea, type Vec2 } from '@hestia/geom';
import { add, clamp01, cross, dist, dot, mul, sub } from './lajePaineisGeometria.ts';

interface Segmento {
  a: Vec2;
  b: Vec2;
}

interface VerticeIndice {
  pts: Vec2[];
  buckets: Map<string, number[]>;
}

const TOL_VERTICE = 1e-6;
const CELULA_VERTICE = 1e-5;

function novoVerticeIndice(): VerticeIndice {
  return { pts: [], buckets: new Map() };
}

function obterVertice(v: VerticeIndice, p: Vec2): number {
  const cx = Math.floor(p.x / CELULA_VERTICE);
  const cy = Math.floor(p.y / CELULA_VERTICE);
  const tol2 = TOL_VERTICE * TOL_VERTICE;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const lista = v.buckets.get(`${cx + dx}:${cy + dy}`);
      if (!lista) continue;
      for (const id of lista) {
        const q = v.pts[id]!;
        const ddx = q.x - p.x;
        const ddy = q.y - p.y;
        if (ddx * ddx + ddy * ddy <= tol2) return id;
      }
    }
  }
  const id = v.pts.length;
  v.pts.push({ x: p.x, y: p.y });
  const k = `${cx}:${cy}`;
  const lista = v.buckets.get(k);
  if (lista) lista.push(id);
  else v.buckets.set(k, [id]);
  return id;
}

/** Poligoniza a malha planar formada pelos anéis e pelos eixos das vigas. */
export function facesPlanas(rings: readonly (readonly Vec2[])[], eixos: readonly (readonly Vec2[])[]): Vec2[][] {
  const segs: Segmento[] = [];
  const addSeg = (a: Vec2, b: Vec2): void => {
    if (dist(a, b) > 1e-7) segs.push({ a, b });
  };
  for (const r of rings) for (let i = 0; i < r.length; i++) addSeg(r[i]!, r[(i + 1) % r.length]!);
  for (const pl of eixos) for (let i = 0; i + 1 < pl.length; i++) addSeg(pl[i]!, pl[i + 1]!);
  const n = segs.length;
  if (n === 0) return [];
  const splits: number[][] = segs.map(() => [0, 1]);
  const boxes = segs.map((s) => {
    const b = boxOf([s.a, s.b]);
    return { minX: b.minX - 1e-7, minY: b.minY - 1e-7, maxX: b.maxX + 1e-7, maxY: b.maxY + 1e-7 };
  });
  const dirs = segs.map((s) => sub(s.b, s.a));
  const lens = dirs.map((d) => Math.hypot(d.x, d.y));
  const addSplit = (idx: number, t: number): void => {
    const c = clamp01(t);
    const arr = splits[idx]!;
    if (c > 1e-9 && c < 1 - 1e-9) arr.push(c);
  };
  for (let i = 0; i < n; i++) {
    const si = segs[i]!;
    const ri = dirs[i]!;
    const bi = boxes[i]!;
    for (let j = i + 1; j < n; j++) {
      const bj = boxes[j]!;
      if (bi.maxX < bj.minX || bi.minX > bj.maxX || bi.maxY < bj.minY || bi.minY > bj.maxY) continue;
      const sj = segs[j]!;
      const rj = dirs[j]!;
      const den = cross(ri, rj);
      const qp = sub(sj.a, si.a);
      const scale = Math.max(1e-18, lens[i]! * lens[j]!);
      if (Math.abs(den) > 1e-12 * scale) {
        const t = cross(qp, rj) / den;
        const u = cross(qp, ri) / den;
        if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) {
          addSplit(i, t);
          addSplit(j, u);
        }
        continue;
      }
      // Paralelos: só tratamos colineares (endpoints de um em cima do outro).
      const distLinha = Math.abs(cross(qp, ri)) / Math.max(1e-18, lens[i]!);
      if (distLinha > 1e-6) continue;
      for (const p of [si.a, si.b]) {
        const tt = dot(sub(p, sj.a), rj) / Math.max(1e-18, dot(rj, rj));
        if (tt >= -1e-9 && tt <= 1 + 1e-9) addSplit(j, tt);
      }
      for (const p of [sj.a, sj.b]) {
        const tt = dot(sub(p, si.a), ri) / Math.max(1e-18, dot(ri, ri));
        if (tt >= -1e-9 && tt <= 1 + 1e-9) addSplit(i, tt);
      }
    }
  }

  const verts = novoVerticeIndice();
  const edges: Array<[number, number]> = [];
  const edgeSet = new Set<string>();
  for (let i = 0; i < n; i++) {
    const s = segs[i]!;
    const arr = splits[i]!.slice().sort((a, b) => a - b);
    const ids: number[] = [];
    for (const t of arr) {
      const p = add(s.a, mul(dirs[i]!, clamp01(t)));
      const id = obterVertice(verts, p);
      if (ids.length === 0 || ids[ids.length - 1] !== id) ids.push(id);
    }
    for (let k = 0; k + 1 < ids.length; k++) {
      const u = ids[k]!;
      const v = ids[k + 1]!;
      if (u === v) continue;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edges.push([u, v]);
    }
  }
  const E = edges.length;
  if (E === 0) return [];
  const halfCount = E * 2;
  const from = new Int32Array(halfCount);
  const to = new Int32Array(halfCount);
  const out: number[][] = Array.from({ length: verts.pts.length }, () => []);
  for (let e = 0; e < E; e++) {
    const [u, v] = edges[e]!;
    from[2 * e] = u;
    to[2 * e] = v;
    from[2 * e + 1] = v;
    to[2 * e + 1] = u;
    out[u]!.push(2 * e);
    out[v]!.push(2 * e + 1);
  }
  const angle = new Float64Array(halfCount);
  for (let h = 0; h < halfCount; h++) {
    const a = verts.pts[from[h]!]!;
    const b = verts.pts[to[h]!]!;
    angle[h] = Math.atan2(b.y - a.y, b.x - a.x);
  }
  const pos = new Int32Array(halfCount);
  for (let v = 0; v < out.length; v++) {
    const list = out[v]!;
    list.sort((a, b) => angle[a]! - angle[b]!);
    for (let k = 0; k < list.length; k++) pos[list[k]!] = k;
  }
  const next = new Int32Array(halfCount);
  for (let h = 0; h < halfCount; h++) {
    const v = to[h]!;
    const rev = h ^ 1;
    const list = out[v]!;
    const deg = list.length;
    const p = pos[rev]!;
    next[h] = list[(p - 1 + deg) % deg]!;
  }
  const visit = new Uint8Array(halfCount);
  const faces: Vec2[][] = [];
  for (let h0 = 0; h0 < halfCount; h0++) {
    if (visit[h0]) continue;
    const ringIds: number[] = [];
    let h = h0;
    let guard = 0;
    while (!visit[h] && guard <= halfCount + 2) {
      visit[h] = 1;
      ringIds.push(from[h]!);
      h = next[h]!;
      guard++;
    }
    if (h !== h0 || ringIds.length < 3) continue;
    const ring = ringIds.map((id) => verts.pts[id]!);
    if (ringArea(ring) <= 1e-8) continue;
    faces.push(ring);
  }
  return faces;
}
