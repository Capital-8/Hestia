/** Malha planar de uma laje: anéis do contorno e linhas de apoio, faces com furos e união exata de faces vizinhas. */
import { boxOf, pointInRing, ringArea, type Vec2 } from '@hestia/geom';
import { add, clamp01, cross, dist, dot, mul, sub } from './lajePaineisGeometria.ts';

interface Segmento {
  a: Vec2;
  b: Vec2;
}

const TOL_VERTICE = 1e-6;
const CELULA_VERTICE = 1e-5;

function indiceDeVertices(pts: Vec2[]): (p: Vec2) => number {
  const buckets = new Map<string, number[]>();
  return (p) => {
    const cx = Math.floor(p.x / CELULA_VERTICE);
    const cy = Math.floor(p.y / CELULA_VERTICE);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of buckets.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (dist(pts[id]!, p) <= TOL_VERTICE) return id;
        }
      }
    }
    const id = pts.length;
    pts.push({ x: p.x, y: p.y });
    const k = `${cx}:${cy}`;
    const lista = buckets.get(k);
    if (lista) lista.push(id);
    else buckets.set(k, [id]);
    return id;
  };
}

/** Quebra os segmentos em todos os cruzamentos e encontros e devolve as arestas sem repetição. */
function arestasPlanas(segs: readonly Segmento[], pts: Vec2[]): Array<[number, number]> {
  const n = segs.length;
  const splits: number[][] = segs.map(() => [0, 1]);
  const boxes = segs.map((s) => {
    const b = boxOf([s.a, s.b]);
    return { minX: b.minX - 1e-6, minY: b.minY - 1e-6, maxX: b.maxX + 1e-6, maxY: b.maxY + 1e-6 };
  });
  const dirs = segs.map((s) => sub(s.b, s.a));
  const lens = dirs.map((d) => Math.hypot(d.x, d.y));
  const addSplit = (idx: number, t: number): void => {
    const c = clamp01(t);
    if (c > 1e-9 && c < 1 - 1e-9) splits[idx]!.push(c);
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
      if (Math.abs(den) > 1e-9 * Math.max(1e-18, lens[i]! * lens[j]!)) {
        const t = cross(qp, rj) / den;
        const u = cross(qp, ri) / den;
        const et = 1e-6 / lens[i]!;
        const eu = 1e-6 / lens[j]!;
        if (t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu) {
          addSplit(i, t);
          addSplit(j, u);
        }
        continue;
      }
      if (Math.abs(cross(qp, ri)) / Math.max(1e-18, lens[i]!) > 1e-6) continue;
      for (const p of [si.a, si.b]) addSplit(j, dot(sub(p, sj.a), rj) / dot(rj, rj));
      for (const p of [sj.a, sj.b]) addSplit(i, dot(sub(p, si.a), ri) / dot(ri, ri));
    }
  }
  const vertice = indiceDeVertices(pts);
  const vistas = new Set<string>();
  const arestas: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const ids: number[] = [];
    for (const t of splits[i]!.sort((a, b) => a - b)) {
      const id = vertice(add(segs[i]!.a, mul(dirs[i]!, t)));
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    for (let k = 0; k + 1 < ids.length; k++) {
      const u = ids[k]!;
      const v = ids[k + 1]!;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (vistas.has(key)) continue;
      vistas.add(key);
      arestas.push([u, v]);
    }
  }
  return arestas;
}

export interface Malha {
  pts: Vec2[];
  /** Meias-arestas: a `h ^ 1` é a gêmea de `h`. */
  de: number[];
  para: number[];
  proxima: Int32Array;
  /** Face à esquerda de cada meia-aresta (−1 = fora de tudo). */
  face: Int32Array;
  /** Anel externo (anti-horário) de cada face, em meias-arestas. */
  externos: number[][];
  /** Meias-arestas dos anéis internos de cada face. */
  internos: number[][][];
}

/** Monta a malha; pontas soltas e pontes (arestas com a mesma face dos dois lados) são retiradas. */
export function montarMalha(rings: readonly (readonly Vec2[])[], linhas: readonly (readonly Vec2[])[]): Malha {
  const segs: Segmento[] = [];
  const addSeg = (a: Vec2, b: Vec2): void => {
    if (dist(a, b) > 1e-6) segs.push({ a, b });
  };
  for (const r of rings) for (let i = 0; i < r.length; i++) addSeg(r[i]!, r[(i + 1) % r.length]!);
  for (const l of linhas) for (let i = 0; i + 1 < l.length; i++) addSeg(l[i]!, l[i + 1]!);
  const pts: Vec2[] = [];
  let arestas = arestasPlanas(segs, pts);
  for (;;) {
    const de: number[] = [];
    const para: number[] = [];
    const saem: number[][] = pts.map(() => []);
    for (const [u, v] of arestas) {
      saem[u]!.push(de.length);
      de.push(u);
      para.push(v);
      saem[v]!.push(de.length);
      de.push(v);
      para.push(u);
    }
    const angulo = de.map((u, h) => Math.atan2(pts[para[h]!]!.y - pts[u]!.y, pts[para[h]!]!.x - pts[u]!.x));
    const pos = new Int32Array(de.length);
    for (const lista of saem) {
      lista.sort((a, b) => angulo[a]! - angulo[b]!);
      lista.forEach((h, k) => (pos[h] = k));
    }
    const proxima = new Int32Array(de.length);
    for (let h = 0; h < de.length; h++) {
      const lista = saem[para[h]!]!;
      proxima[h] = lista[(pos[h ^ 1]! - 1 + lista.length) % lista.length]!;
    }
    const ciclo = new Int32Array(de.length).fill(-1);
    const ciclos: number[][] = [];
    for (let h0 = 0; h0 < de.length; h0++) {
      if (ciclo[h0] !== -1) continue;
      const lista: number[] = [];
      for (let h = h0; ciclo[h] === -1; h = proxima[h]!) {
        ciclo[h] = ciclos.length;
        lista.push(h);
      }
      ciclos.push(lista);
    }
    const semPontes = arestas.filter((_, e) => ciclo[2 * e] !== ciclo[2 * e + 1]);
    if (semPontes.length !== arestas.length) {
      arestas = semPontes;
      continue;
    }
    // Componentes conexas, para um anel nunca ser furo da própria componente.
    const pai = pts.map((_, i) => i);
    const raiz = (i: number): number => {
      while (pai[i] !== i) i = pai[i] = pai[pai[i]!]!;
      return i;
    };
    for (const [u, v] of arestas) pai[raiz(u)] = raiz(v);

    const face = new Int32Array(de.length).fill(-1);
    const externos: number[][] = [];
    const aneis: Array<{ ring: Vec2[]; area: number; comp: number }> = [];
    const negativos: number[][] = [];
    for (const c of ciclos) {
      const ring = c.map((h) => pts[de[h]!]!);
      const area = ringArea(ring);
      if (area > 1e-8) {
        for (const h of c) face[h] = externos.length;
        externos.push(c);
        aneis.push({ ring, area, comp: raiz(de[c[0]!]!) });
      } else negativos.push(c);
    }
    const internos: number[][][] = externos.map(() => []);
    for (const c of negativos) {
      const v = de[c[0]!]!;
      const comp = raiz(v);
      let melhor = -1;
      for (let f = 0; f < aneis.length; f++) {
        const a = aneis[f]!;
        if (a.comp === comp || (melhor >= 0 && a.area >= aneis[melhor]!.area)) continue;
        if (pointInRing(pts[v]!, a.ring)) melhor = f;
      }
      if (melhor < 0) continue;
      for (const h of c) face[h] = melhor;
      internos[melhor]!.push(c);
    }
    return { pts, de, para, proxima, face, externos, internos };
  }
}

/** Anéis do contorno da união das faces do grupo (externos com área positiva, furos com área negativa). */
export function aneisDoGrupo(m: Malha, faces: ReadonlySet<number>): Vec2[][] {
  const dentro = (h: number): boolean => faces.has(m.face[h]!);
  const borda = (h: number): boolean => dentro(h) && !dentro(h ^ 1);
  const visto = new Set<number>();
  const aneis: Vec2[][] = [];
  for (const f of faces) {
    for (const h0 of [m.externos[f]!, ...m.internos[f]!].flat()) {
      if (!borda(h0) || visto.has(h0)) continue;
      const ring: Vec2[] = [];
      for (let h = h0; !visto.has(h); ) {
        visto.add(h);
        ring.push(m.pts[m.de[h]!]!);
        h = m.proxima[h]!;
        while (dentro(h ^ 1)) h = m.proxima[h ^ 1]!;
      }
      aneis.push(ring);
    }
  }
  return aneis;
}
