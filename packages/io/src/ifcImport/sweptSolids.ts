import { applyMat, composeMat, type IfcFile, type Mat, type Pt3, pt3 } from './ifc.ts';
import { circle3DPoints, curve3D, lineStep, pathLength, trimByLength } from './curves3d.ts';
import type { Body } from './geometry.ts';
import type { StepEntity } from './step.ts';

const pushLocal = (out: Body, mat: Mat, a: Pt3, b: Pt3, c: Pt3): void => {
  const pa = applyMat(mat, a);
  const pb = applyMat(mat, b);
  const pc = applyMat(mat, c);
  out.tris.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, pc.x, pc.y, pc.z);
};

interface SphereTopology {
  verts: Float64Array;
  faces: Uint32Array;
  /** Correção do raio para a malha ter o volume da esfera exata, mesmo com poucas faces. */
  scale: number;
}

const PHI = (1 + Math.sqrt(5)) / 2;
const BASE_VERTS: number[][] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map((v) => {
  const len = Math.hypot(v[0]!, v[1]!, v[2]!);
  return [v[0]! / len, v[1]! / len, v[2]! / len];
});
const BASE_FACES: number[][] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

const sphereCache = new Map<number, SphereTopology>();

/** Faces conforme o tamanho: 80 até 4 cm, 320 até 15 cm, 1.280 até 50 cm, 5.120 acima; contorno sempre a menos de 2 mm. */
const sphereLevel = (radius: number): number => (radius <= 0.04 ? 1 : radius <= 0.15 ? 2 : radius <= 0.5 ? 3 : 4);

/** Malha de esfera de raio 1 (icosaedro subdividido). */
function sphereTopology(level: number): SphereTopology {
  const hit = sphereCache.get(level);
  if (hit) return hit;
  let verts = BASE_VERTS.map((v) => [...v]);
  let faces = BASE_FACES.map((f) => [...f]);
  for (let k = 0; k < level; k++) {
    const cache = new Map<string, number>();
    const next = verts.map((v) => [...v]);
    const mid = (i: number, j: number): number => {
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      const key = `${a},${b}`;
      const found = cache.get(key);
      if (found != null) return found;
      const va = verts[i]!;
      const vb = verts[j]!;
      const x = va[0]! + vb[0]!;
      const y = va[1]! + vb[1]!;
      const z = va[2]! + vb[2]!;
      const l = Math.hypot(x, y, z) || 1;
      const id = next.push([x / l, y / l, z / l]) - 1;
      cache.set(key, id);
      return id;
    };
    const outFaces: number[][] = [];
    for (const f of faces) {
      const a = f[0]!;
      const b = f[1]!;
      const c = f[2]!;
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      outFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    verts = next;
    faces = outFaces;
  }
  const flatVerts = new Float64Array(verts.length * 3);
  verts.forEach((v, i) => {
    flatVerts[i * 3] = v[0]!;
    flatVerts[i * 3 + 1] = v[1]!;
    flatVerts[i * 3 + 2] = v[2]!;
  });
  const flatFaces = new Uint32Array(faces.length * 3);
  faces.forEach((f, i) => {
    const a = f[0]!;
    let b = f[1]!;
    let c = f[2]!;
    const ax = verts[a]!;
    const bx = verts[b]!;
    const cx = verts[c]!;
    const nx = (bx[1]! - ax[1]!) * (cx[2]! - ax[2]!) - (bx[2]! - ax[2]!) * (cx[1]! - ax[1]!);
    const ny = (bx[2]! - ax[2]!) * (cx[0]! - ax[0]!) - (bx[0]! - ax[0]!) * (cx[2]! - ax[2]!);
    const nz = (bx[0]! - ax[0]!) * (cx[1]! - ax[1]!) - (bx[1]! - ax[1]!) * (cx[0]! - ax[0]!);
    if (nx * (ax[0]! + bx[0]! + cx[0]!) + ny * (ax[1]! + bx[1]! + cx[1]!) + nz * (ax[2]! + bx[2]! + cx[2]!) < 0) [b, c] = [c, b];
    flatFaces[i * 3] = a;
    flatFaces[i * 3 + 1] = b;
    flatFaces[i * 3 + 2] = c;
  });
  let volume = 0;
  for (let i = 0; i + 2 < flatFaces.length; i += 3) {
    const a = verts[flatFaces[i]!]!;
    const b = verts[flatFaces[i + 1]!]!;
    const c = verts[flatFaces[i + 2]!]!;
    volume +=
      (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  const topo = { verts: flatVerts, faces: flatFaces, scale: Math.cbrt((4 * Math.PI) / 3 / volume) };
  sphereCache.set(level, topo);
  return topo;
}

/** `IfcSphere`: esfera tessellada com posição e raio em metros. */
export function readSphere(f: IfcFile, item: StepEntity, mat: Mat, out: Body): void {
  const position = f.axisPlacement(item.args[0]);
  const radius = (f.num(item, 1) ?? 0) * f.units.length;
  if (!(radius > 1e-9)) {
    out.unsupported.push(item.type);
    return;
  }
  const m = composeMat(mat, position);
  const topo = sphereTopology(sphereLevel(radius));
  const k = radius * topo.scale;
  const verts = topo.verts;
  const faces = topo.faces;
  for (let i = 0; i + 2 < faces.length; i += 3) {
    const a = faces[i]! * 3;
    const b = faces[i + 1]! * 3;
    const c = faces[i + 2]! * 3;
    const pa = applyMat(m, pt3(verts[a]! * k, verts[a + 1]! * k, verts[a + 2]! * k));
    const pb = applyMat(m, pt3(verts[b]! * k, verts[b + 1]! * k, verts[b + 2]! * k));
    const pc = applyMat(m, pt3(verts[c]! * k, verts[c + 1]! * k, verts[c + 2]! * k));
    out.tris.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, pc.x, pc.y, pc.z);
  }
}

const sub = (a: Pt3, b: Pt3): Pt3 => pt3(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: Pt3, b: Pt3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Pt3, b: Pt3): Pt3 => pt3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const unit = (a: Pt3): Pt3 => {
  const l = Math.hypot(a.x, a.y, a.z);
  return l < 1e-12 ? pt3(1, 0, 0) : pt3(a.x / l, a.y / l, a.z / l);
};
const add = (a: Pt3, b: Pt3): Pt3 => pt3(a.x + b.x, a.y + b.y, a.z + b.z);
const mul = (a: Pt3, k: number): Pt3 => pt3(a.x * k, a.y * k, a.z * k);

/** Pontos da diretriz já recortados por StartParam/EndParam quando presentes. */
function directrixPath(f: IfcFile, item: StepEntity): Pt3[] | null {
  const curve = f.ent(item, 0);
  if (!curve) return null;
  const start = f.num(item, 3);
  const end = f.num(item, 4);
  if (curve.type === 'IFCCIRCLE') return circle3DPoints(f, curve, start, end);
  if (curve.type === 'IFCLINE') {
    const line = lineStep(f, curve);
    if (!line) return null;
    const t0 = start ?? 0;
    const t1 = end ?? 1;
    const p0 = add(line.pnt, mul(line.step, t0));
    const p1 = add(line.pnt, mul(line.step, t1));
    return Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) > 1e-9 ? [p0, p1] : null;
  }
  let pts = curve3D(f, curve);
  if (!pts) return null;
  if (start != null || end != null) {
    const L = f.units.length;
    const s = (start ?? 0) * L;
    const e = end != null ? end * L : pathLength(pts);
    pts = trimByLength(pts, s, e);
  }
  return pts.length >= 2 && pathLength(pts) > 1e-9 ? pts : null;
}

/** Quantidade de lados do anel: de 12 a 96, com desvio de até 0,8 mm no raio externo. */
function ringSides(radius: number): number {
  const tol = 0.0008;
  const byTol = radius > tol ? 2 * Math.acos(1 - tol / radius) : Math.PI;
  return Math.round(Math.min(96, Math.max(12, Math.ceil((Math.PI * 2) / byTol))));
}

interface Frame {
  c: Pt3;
  t: Pt3;
  n: Pt3;
  b: Pt3;
}

function framesOf(run: readonly Pt3[]): Frame[] {
  const m = run.length;
  const tangents: Pt3[] = [];
  for (let i = 0; i < m; i++) {
    const prev = i > 0 ? unit(sub(run[i]!, run[i - 1]!)) : null;
    const next = i + 1 < m ? unit(sub(run[i + 1]!, run[i]!)) : null;
    if (prev && next) {
      const sum = add(prev, next);
      tangents.push(Math.hypot(sum.x, sum.y, sum.z) > 1e-9 ? unit(sum) : next);
    } else tangents.push((next ?? prev ?? pt3(0, 0, 1)) as Pt3);
  }
  const t0 = tangents[0]!;
  const axes = [pt3(1, 0, 0), pt3(0, 1, 0), pt3(0, 0, 1)];
  let ref = axes[0]!;
  let best = Math.abs(dot(t0, ref));
  for (const axis of axes.slice(1)) {
    const d = Math.abs(dot(t0, axis));
    if (d < best) {
      best = d;
      ref = axis;
    }
  }
  let normal = unit(cross(t0, ref));
  const frames: Frame[] = [];
  for (let i = 0; i < m; i++) {
    const t = tangents[i]!;
    if (i > 0) {
      const projected = sub(normal, mul(t, dot(normal, t)));
      normal = Math.hypot(projected.x, projected.y, projected.z) > 1e-6 ? unit(projected) : unit(cross(t, ref));
    }
    const b = cross(t, normal);
    frames.push({ c: run[i]!, t, n: normal, b });
  }
  return frames;
}

const ringPoint = (fr: Frame, radius: number, angle: number): Pt3 => {
  const cs = Math.cos(angle) * radius;
  const sn = Math.sin(angle) * radius;
  return pt3(fr.c.x + fr.n.x * cs + fr.b.x * sn, fr.c.y + fr.n.y * cs + fr.b.y * sn, fr.c.z + fr.n.z * cs + fr.b.z * sn);
};

/** Quebra a diretriz nos cantos vivos (> 20°): cada trecho reto/curvo vira um tubo fechado, como o motor de referência. */
function splitRuns(pts: readonly Pt3[]): Pt3[][] {
  const runs: Pt3[][] = [];
  const cosLimit = Math.cos((20 * Math.PI) / 180);
  let start = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const d1 = unit(sub(pts[i]!, pts[i - 1]!));
    const d2 = unit(sub(pts[i + 1]!, pts[i]!));
    if (dot(d1, d2) < cosLimit) {
      runs.push(pts.slice(start, i + 1));
      start = i;
    }
  }
  runs.push(pts.slice(start));
  return runs;
}

function sweepRun(frames: Frame[], outer: number, inner: number, mat: Mat, out: Body): void {
  const n = ringSides(outer);
  const hollow = inner > 1e-9 && inner < outer;
  // Raio corrigido para o polígono ter a área do círculo: poucos lados sem perder volume.
  const scale = Math.sqrt((Math.PI * 2) / n / Math.sin((Math.PI * 2) / n));
  const outerRings = frames.map((fr) => {
    const ring: Pt3[] = [];
    for (let j = 0; j < n; j++) ring.push(ringPoint(fr, outer * scale, (j * Math.PI * 2) / n));
    return ring;
  });
  const innerRings = hollow
    ? frames.map((fr) => {
        const ring: Pt3[] = [];
        for (let j = 0; j < n; j++) ring.push(ringPoint(fr, inner * scale, (j * Math.PI * 2) / n));
        return ring;
      })
    : null;
  const stations = frames.length;
  for (let i = 0; i + 1 < stations; i++) {
    const lower = outerRings[i]!;
    const upper = outerRings[i + 1]!;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      pushLocal(out, mat, lower[j]!, lower[j1]!, upper[j]!);
      pushLocal(out, mat, lower[j1]!, upper[j1]!, upper[j]!);
      if (innerRings) {
        const lo = innerRings[i]!;
        const up = innerRings[i + 1]!;
        pushLocal(out, mat, lo[j]!, up[j]!, lo[j1]!);
        pushLocal(out, mat, lo[j1]!, up[j]!, up[j1]!);
      }
    }
  }
  const cap = (at: number, positive: boolean): void => {
    const fr = frames[at]!;
    const ro = outerRings[at]!;
    if (!innerRings) {
      for (let j = 0; j < n; j++) {
        const j1 = (j + 1) % n;
        if (positive) pushLocal(out, mat, fr.c, ro[j]!, ro[j1]!);
        else pushLocal(out, mat, fr.c, ro[j1]!, ro[j]!);
      }
      return;
    }
    const ri = innerRings[at]!;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      if (positive) {
        pushLocal(out, mat, ro[j]!, ro[j1]!, ri[j1]!);
        pushLocal(out, mat, ro[j]!, ri[j1]!, ri[j]!);
      } else {
        pushLocal(out, mat, ro[j]!, ri[j1]!, ro[j1]!);
        pushLocal(out, mat, ro[j]!, ri[j]!, ri[j1]!);
      }
    }
  };
  cap(0, false);
  cap(stations - 1, true);
}

/** `IfcSweptDiskSolid`: tubo de disco (raio interno opcional) ao longo da diretriz, em coordenadas de mundo. */
export function readSweptDiskSolid(f: IfcFile, item: StepEntity, mat: Mat, out: Body): void {
  const radius = (f.num(item, 1) ?? 0) * f.units.length;
  const inner = (f.num(item, 2) ?? 0) * f.units.length;
  if (!(radius > 1e-9)) {
    out.unsupported.push(item.type);
    return;
  }
  const pts = directrixPath(f, item);
  if (!pts || pts.length < 2) {
    out.unsupported.push(`${item.type}-DIRETRIZ`);
    return;
  }
  for (const run of splitRuns(pts)) {
    if (run.length < 2) continue;
    sweepRun(framesOf(run), radius, inner, mat, out);
  }
}
