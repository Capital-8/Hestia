import { dot3, mul3, pt3, sub3, type IfcFile, type Pt3 } from './ifc.ts';
import { listOf, numOf, type StepEntity, type StepValue } from './step.ts';

/** Erro máximo (m) da amostragem de arcos na diretriz de tubos. */
const ARC_TOL = 0.0004;
/** Passo angular máximo (rad) na amostragem de arcos: corda curta sem inflar as faces. */
const ARC_MAX_STEP = Math.PI / 18;

const dedupe = (pts: Pt3[]): Pt3[] => {
  const out: Pt3[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y, last.z - p.z) < 1e-7) continue;
    out.push(p);
  }
  return out;
};

export const pathLength = (pts: readonly Pt3[]): number => {
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
};

const lerp3 = (a: Pt3, b: Pt3, t: number): Pt3 => pt3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);

/** Trecho de uma curva aberta entre os parâmetros de comprimento `start` e `end` (em metros). */
export function trimByLength(pts: Pt3[], start: number, end: number): Pt3[] {
  const a = Math.max(0, Math.min(start, end));
  const b = Math.min(pathLength(pts), Math.max(start, end));
  if (b - a < 1e-9) return [];
  if (a <= 1e-9 && b >= pathLength(pts) - 1e-9) return pts;
  const out: Pt3[] = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1]!;
    const q = pts[i]!;
    const seg = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    if (seg < 1e-12) continue;
    const lo = acc;
    const hi = acc + seg;
    if (hi >= a && lo <= b) {
      if (out.length === 0 && a > lo) out.push(lerp3(p, q, (a - lo) / seg));
      else if (out.length === 0) out.push(p);
      if (b < hi) {
        out.push(lerp3(p, q, (b - lo) / seg));
        return dedupe(out);
      }
      out.push(q);
    }
    acc = hi;
  }
  return dedupe(out);
}

/** Arco 2D entre `a` e `c` passando por `b`, com corda a no máximo ARC_TOL e passo angular limitado. */
function arc2D(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): { x: number; y: number }[] {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return [a, c];
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const r = Math.hypot(a.x - cx, a.y - cy);
  if (r < 1e-9) return [a, c];
  const TAU = Math.PI * 2;
  const ccw = (from: number, to: number): number => (((to - from) % TAU) + TAU) % TAU;
  const angA = Math.atan2(a.y - cy, a.x - cx);
  const angB = Math.atan2(b.y - cy, b.x - cx);
  const angC = Math.atan2(c.y - cy, c.x - cx);
  const forward = ccw(angA, angB) < ccw(angA, angC);
  const sweep = forward ? ccw(angA, angC) : ccw(angC, angA);
  const dir = forward ? 1 : -1;
  const byTol = r > ARC_TOL ? 2 * Math.acos(1 - ARC_TOL / r) : Math.PI;
  const step = Math.min(byTol, ARC_MAX_STEP);
  const n = Math.min(720, Math.max(2, Math.ceil(sweep / Math.max(step, 1e-3))));
  const out: { x: number; y: number }[] = [a];
  for (let i = 1; i < n; i++) {
    const t = angA + (dir * sweep * i) / n;
    out.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
  }
  out.push(c);
  return out;
}

/** Arco 3D pelos três pontos (círculo no plano dos três); pontos colineares viram reta. */
export function arc3D(a: Pt3, b: Pt3, c: Pt3): Pt3[] {
  const n = sub3(b, a);
  const m = sub3(c, a);
  const nx = n.y * m.z - n.z * m.y;
  const ny = n.z * m.x - n.x * m.z;
  const nz = n.x * m.y - n.y * m.x;
  const nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-12) return [a, c];
  const u = unitVec(n);
  const normal = pt3(nx / nl, ny / nl, nz / nl);
  const v = pt3(normal.y * u.z - normal.z * u.y, normal.z * u.x - normal.x * u.z, normal.x * u.y - normal.y * u.x);
  const bx = dot3(sub3(b, a), u);
  const cx = dot3(sub3(c, a), u);
  const cy = dot3(sub3(c, a), v);
  const local = arc2D({ x: 0, y: 0 }, { x: bx, y: 0 }, { x: cx, y: cy });
  return local.map((p) => pt3(a.x + u.x * p.x + v.x * p.y, a.y + u.y * p.x + v.y * p.y, a.z + u.z * p.x + v.z * p.y));
}

function unitVec(v: Pt3): Pt3 {
  const l = Math.hypot(v.x, v.y, v.z);
  return l < 1e-12 ? pt3(1, 0, 0) : pt3(v.x / l, v.y / l, v.z / l);
}

function isTrue(v: string): boolean {
  return v !== 'F' && v !== 'FALSE' && v !== '0';
}

/** Direção da IfcLine: IfcVector (orientação * magnitude em m) ou IfcDirection (passo 1 m). */
export function lineStep(f: IfcFile, line: StepEntity): { pnt: Pt3; step: Pt3 } | null {
  const pnt = f.point(line.args[0]);
  if (!pnt) return null;
  const dir = f.ent(line, 1);
  if (!dir) return null;
  if (dir.type === 'IFCVECTOR') {
    const o = f.direction(dir.args[0], pt3(1, 0, 0));
    const mag = (f.num(dir, 1) ?? 1) * f.units.length;
    return { pnt, step: mul3(o, mag) };
  }
  return { pnt, step: mul3(f.direction(line.args[1], pt3(1, 0, 0)), f.units.length) };
}

/** Fator do ângulo da diretriz circular: unidade declarada no projeto; sem unidade, radianos para valores típicos. */
function circleAngleFactor(f: IfcFile, raw: number | null): number {
  const project = f.byType('IFCPROJECT')[0];
  let explicit = false;
  for (const unit of f.list(f.ent(project, 8), 0)) {
    if (unit.type === 'IFCSIUNIT' && f.enum(unit, 1) === 'PLANEANGLEUNIT') explicit = true;
    if (unit.type === 'IFCCONVERSIONBASEDUNIT' && f.enum(unit, 1) === 'PLANEANGLEUNIT') explicit = true;
  }
  if (explicit) return f.units.angle;
  return raw != null && Math.abs(raw) > Math.PI * 2 + 1e-6 ? Math.PI / 180 : 1;
}

/** Pontos de um IfcCircle (arco opcional em parâmetros angulares crus; padrão: volta completa). */
export function circle3DPoints(f: IfcFile, circle: StepEntity, startRaw: number | null, endRaw: number | null): Pt3[] | null {
  const m = f.axisPlacement(circle.args[0]);
  const r = (f.num(circle, 1) ?? 0) * f.units.length;
  if (r <= 1e-12) return null;
  const factor = circleAngleFactor(f, endRaw ?? startRaw);
  const full = Math.PI * 2;
  const a0 = startRaw == null ? 0 : startRaw * factor;
  const a1 = endRaw == null ? a0 + full : endRaw * factor;
  const sweep = endRaw == null && startRaw != null ? full : a1 - a0;
  const total = Math.abs(sweep);
  const byTol = r > ARC_TOL ? 2 * Math.acos(1 - ARC_TOL / r) : Math.PI;
  const n = Math.min(720, Math.max(2, Math.ceil(total / Math.min(byTol, ARC_MAX_STEP))));
  const out: Pt3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push(pt3(m.o.x + m.x.x * r * Math.cos(a) + m.y.x * r * Math.sin(a), m.o.y + m.x.y * r * Math.cos(a) + m.y.y * r * Math.sin(a), m.o.z + m.x.z * r * Math.cos(a) + m.y.z * r * Math.sin(a)));
  }
  return out;
}

/** Pontos de uma curva 3D do IFC (polilinha, linha, índice com arcos, composta ou recortada). */
export function curve3D(f: IfcFile, curve: StepEntity | undefined, depth = 0): Pt3[] | null {
  if (!curve || depth > 8) return null;
  switch (curve.type) {
    case 'IFCPOLYLINE': {
      const pts = f
        .list(curve, 0)
        .map((p) => f.point(p ? { k: 'ref', id: p.id } : undefined))
        .filter((p): p is Pt3 => !!p);
      const clean = dedupe(pts);
      return clean.length >= 2 ? clean : null;
    }
    case 'IFCCIRCLE':
      return circle3DPoints(f, curve, null, null);
    case 'IFCLINE': {
      const line = lineStep(f, curve);
      if (!line) return null;
      return [line.pnt, pt3(line.pnt.x + line.step.x, line.pnt.y + line.step.y, line.pnt.z + line.step.z)];
    }
    case 'IFCINDEXEDPOLYCURVE':
      return indexed3D(f, curve);
    case 'IFCCOMPOSITECURVE':
      return composite3D(f, curve, depth);
    case 'IFCTRIMMEDCURVE':
      return trimmed3D(f, curve, depth);
    default:
      return null;
  }
}

function indexed3D(f: IfcFile, curve: StepEntity): Pt3[] | null {
  const coords = f.ent(curve, 0);
  if (!coords) return null;
  const L = f.units.length;
  const pts: Pt3[] = listOf(coords.args[0]).map((item) => {
    const nums = listOf(item).map((x) => numOf(x) ?? 0);
    return pt3((nums[0] ?? 0) * L, (nums[1] ?? 0) * L, (nums[2] ?? 0) * L);
  });
  const at = (i: number): Pt3 | undefined => pts[i - 1];
  const out: Pt3[] = [];
  const add = (p: Pt3 | undefined): void => {
    if (p) out.push(p);
  };
  const segments = listOf(curve.args[1]);
  if (!segments.length) pts.forEach(add);
  for (const seg of segments) {
    if (seg.k !== 'type') continue;
    const idx = listOf(seg.arg).map((v) => numOf(v) ?? 0);
    if (seg.name.toUpperCase() === 'IFCARCINDEX' && idx.length === 3) {
      const a = at(idx[0] ?? 0);
      const b = at(idx[1] ?? 0);
      const c = at(idx[2] ?? 0);
      if (a && b && c) arc3D(a, b, c).forEach(add);
    } else {
      for (const i of idx) add(at(i));
    }
  }
  const clean = dedupe(out);
  return clean.length >= 2 ? clean : null;
}

function composite3D(f: IfcFile, curve: StepEntity, depth: number): Pt3[] | null {
  const out: Pt3[] = [];
  for (const seg of f.list(curve, 0)) {
    const parent = f.ent(seg, 2);
    const pts = curve3D(f, parent, depth + 1);
    if (!pts) return null;
    const ordered = seg.type.startsWith('IFC') && !isTrue(f.enum(seg, 1)) ? [...pts].reverse() : pts;
    out.push(...ordered);
  }
  const clean = dedupe(out);
  return clean.length >= 2 ? clean : null;
}

function trimValue(f: IfcFile, v: StepValue): { p?: Pt3; n?: number } {
  const p = f.point(v);
  if (p) return { p };
  const n = numOf(v);
  return n != null ? { n } : {};
}

function trimmed3D(f: IfcFile, curve: StepEntity, depth: number): Pt3[] | null {
  const basis = f.ent(curve, 0);
  if (!basis) return null;
  const firstTrim = (v: StepValue | undefined): { p?: Pt3; n?: number } => (v == null ? {} : trimValue(f, v));
  const a = firstTrim(listOf(curve.args[1])[0]);
  const b = firstTrim(listOf(curve.args[2])[0]);
  const sense = isTrue(f.enum(curve, 3));
  if (basis.type === 'IFCLINE') {
    const line = lineStep(f, basis);
    if (!line) return null;
    const pointOf = (t: { p?: Pt3; n?: number } | undefined, k: number): Pt3 | undefined => {
      if (t?.p) return t.p;
      if (t?.n != null) return pt3(line.pnt.x + line.step.x * t.n, line.pnt.y + line.step.y * t.n, line.pnt.z + line.step.z * t.n);
      return k === 0 ? line.pnt : pt3(line.pnt.x + line.step.x, line.pnt.y + line.step.y, line.pnt.z + line.step.z);
    };
    const p0 = pointOf(a, 0);
    const p1 = pointOf(b, 1);
    if (!p0 || !p1) return null;
    return sense ? [p0, p1] : [p1, p0];
  }
  if (basis.type === 'IFCCIRCLE') {
    const m = f.axisPlacement(basis.args[0]);
    const r = (f.num(basis, 1) ?? 0) * f.units.length;
    if (r <= 1e-12) return null;
    const angleOf = (t: { p?: Pt3; n?: number } | undefined, fallback: number): number => {
      if (t?.p) {
        const d = sub3(t.p, m.o);
        return Math.atan2(dot3(d, m.y), dot3(d, m.x));
      }
      if (t?.n != null) return t.n * f.units.angle;
      return fallback;
    };
    const a0 = angleOf(a, 0);
    const a1 = angleOf(b, Math.PI * 2);
    let delta: number;
    if (sense) {
      delta = ((a1 - a0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    } else {
      delta = -(((a0 - a1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
    }
    if (Math.abs(delta) < 1e-9) delta = sense ? Math.PI * 2 : -Math.PI * 2;
    const byTol = r > ARC_TOL ? 2 * Math.acos(1 - ARC_TOL / r) : Math.PI;
    const n = Math.min(720, Math.max(2, Math.ceil(Math.abs(delta) / Math.min(byTol, ARC_MAX_STEP))));
    const out: Pt3[] = [];
    for (let i = 0; i <= n; i++) {
      const ang = a0 + (delta * i) / n;
      const cs = Math.cos(ang) * r;
      const sn = Math.sin(ang) * r;
      out.push(pt3(m.o.x + m.x.x * cs + m.y.x * sn, m.o.y + m.x.y * cs + m.y.y * sn, m.o.z + m.x.z * cs + m.y.z * sn));
    }
    return out;
  }
  return curve3D(f, basis, depth + 1);
}
