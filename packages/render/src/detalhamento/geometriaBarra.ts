import type { Vec2 } from '@hestia/geom';

/** Substitui cada vértice interno de uma polilinha por um arco de concordância de raio `r` (limitado pelos trechos vizinhos). */
export function arredondar(pts: readonly Vec2[], r: number, passos = 8): Vec2[] {
  if (pts.length < 3 || r <= 0) return pts.map((p) => ({ ...p }));
  const out: Vec2[] = [{ ...pts[0]! }];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const d0 = { x: a.x - b.x, y: a.y - b.y };
    const d1 = { x: c.x - b.x, y: c.y - b.y };
    const l0 = Math.hypot(d0.x, d0.y);
    const l1 = Math.hypot(d1.x, d1.y);
    if (l0 < 1e-12 || l1 < 1e-12) {
      out.push({ ...b });
      continue;
    }
    const u0 = { x: d0.x / l0, y: d0.y / l0 };
    const u1 = { x: d1.x / l1, y: d1.y / l1 };
    const cos = Math.max(-1, Math.min(1, u0.x * u1.x + u0.y * u1.y));
    const ang = Math.acos(cos);
    if (ang < 1e-3 || Math.abs(Math.PI - ang) < 1e-3) {
      out.push({ ...b });
      continue;
    }
    const t = Math.min(r / Math.tan(ang / 2), l0 * 0.5, l1 * 0.5);
    const rr = t * Math.tan(ang / 2);
    const p0 = { x: b.x + u0.x * t, y: b.y + u0.y * t };
    const p1 = { x: b.x + u1.x * t, y: b.y + u1.y * t };
    const bis = { x: u0.x + u1.x, y: u0.y + u1.y };
    const lb = Math.hypot(bis.x, bis.y) || 1;
    const cen = { x: b.x + (bis.x / lb) * (rr / Math.sin(ang / 2)), y: b.y + (bis.y / lb) * (rr / Math.sin(ang / 2)) };
    const a0 = Math.atan2(p0.y - cen.y, p0.x - cen.x);
    let a1 = Math.atan2(p1.y - cen.y, p1.x - cen.x);
    while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
    while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
    for (let k = 0; k <= passos; k++) {
      const q = a0 + ((a1 - a0) * k) / passos;
      out.push({ x: cen.x + rr * Math.cos(q), y: cen.y + rr * Math.sin(q) });
    }
  }
  out.push({ ...pts[pts.length - 1]! });
  return out;
}

/** Contorno fechado de uma barra de espessura `t` (linha dupla): os dois lados deslocados do eixo e as tampas das pontas. */
export function contornoDaBarra(eixo: readonly Vec2[], t: number): Vec2[] {
  const n = eixo.length;
  if (n < 2) return [];
  const normal = (i: number): Vec2 => {
    const a = eixo[Math.max(0, i - 1)]!;
    const b = eixo[Math.min(n - 1, i + 1)]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: -dy / l, y: dx / l };
  };
  const esq: Vec2[] = [];
  const dir: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const nv = normal(i);
    esq.push({ x: eixo[i]!.x + (nv.x * t) / 2, y: eixo[i]!.y + (nv.y * t) / 2 });
    dir.push({ x: eixo[i]!.x - (nv.x * t) / 2, y: eixo[i]!.y - (nv.y * t) / 2 });
  }
  return [...esq, ...dir.reverse()];
}
