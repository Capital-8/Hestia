import type { Ring, Vec2 } from '@hestia/geom';
import { hatchFamilies, type HatchFamilyResolved, type HatchKind, type TamanhoPeca } from '@hestia/model';

/** Tipo do traço gerado: reta ou trecho (`line`), ponto do padrão (`point`, `a` = `b`) e traço grosso (`thick`). */
export type HatchStroke = 'line' | 'point' | 'thick';

/**
 * Gerador ÚNICO dos traços de hachura (planta em CPU, folha, miniaturas e cortes esquemáticos): a família `f` com o passo
 * base `p`, recortada aos anéis pela regra par-ímpar (furos ficam vazios). Mesma conta do fragment shader.
 */
export function familyStrokes(rings: ReadonlyArray<Ring>, f: HatchFamilyResolved, p: number, emit: (a: Vec2, b: Vec2, kind: HatchStroke) => void): void {
  const { cos, sin } = f;
  // Arestas no sistema (s = normal, u = ao longo da reta): calculadas uma vez por família, não por reta.
  const edges: number[] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const sa = -sin * a.x + cos * a.y;
      edges.push(sa, cos * a.x + sin * a.y, -sin * b.x + cos * b.y, cos * b.x + sin * b.y);
      if (sa < lo) lo = sa;
      if (sa > hi) hi = sa;
    }
  }
  const spacing = f.spacing * p;
  if (!Number.isFinite(lo) || !(spacing > 0)) return;
  const s0 = f.s0 * p;
  const period = f.period * p;
  const kindOfLine: HatchStroke = f.thick ? 'thick' : 'line';
  const cross: number[] = [];
  for (let k = Math.ceil((lo - s0) / spacing); s0 + k * spacing <= hi; k++) {
    const c = s0 + k * spacing;
    cross.length = 0;
    for (let i = 0; i < edges.length; i += 4) {
      const da = edges[i]! - c;
      const db = edges[i + 2]! - c;
      // Meia-aberto: um vértice sobre a reta conta uma vez só.
      if ((da > 0) === (db > 0)) continue;
      cross.push(edges[i + 1]! + (edges[i + 3]! - edges[i + 1]!) * (da / (da - db)));
    }
    cross.sort((x, y) => x - y);
    const at = (u: number): Vec2 => ({ x: -sin * c + cos * u, y: cos * c + sin * u });
    for (let j = 0; j + 1 < cross.length; j += 2) {
      const u0 = cross[j]!;
      const u1 = cross[j + 1]!;
      if (u1 - u0 < 1e-9) continue;
      if (period <= 0) {
        emit(at(u0), at(u1), kindOfLine);
        continue;
      }
      const phase = (f.u0 + k * f.shift) * p;
      for (let m = Math.floor((u0 - phase) / period); m * period + phase < u1; m++) {
        let t = m * period + phase;
        for (const v of f.dashes) {
          if (v > 0) {
            const a = Math.max(u0, t);
            const b = Math.min(u1, t + v * p);
            if (b - a > 1e-9) emit(at(a), at(b), kindOfLine);
          } else if (v === 0 && t >= u0 && t <= u1) {
            const q = at(t);
            emit(q, q, 'point');
          }
          t += Math.abs(v) * p;
        }
      }
    }
  }
}

/** Padrão denso (muitas famílias ou com pontos): abaixo do passo mínimo legível vale o tom médio. */
export function hatchIsDense(kind: HatchKind, tamanho?: TamanhoPeca): boolean {
  const fams = hatchFamilies(kind, tamanho);
  return fams.length > 4 || fams.some((f) => f.dashes.includes(0));
}
