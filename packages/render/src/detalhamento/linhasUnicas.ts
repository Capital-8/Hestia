import type { Vec2 } from '@hestia/geom';
import type { PapelTraco } from './estilo.ts';
import type { Pincel } from './pincel.ts';

function distanciaAoTraco(q: Vec2, pts: readonly Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L)) : 0;
    d = Math.min(d, Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t));
  }
  return d;
}

/** Verdadeiro quando todo o traço `a` (vértices e meios dos segmentos) corre a menos de `tol` do traço `b`. */
export function tracoCoberto(a: readonly Vec2[], b: readonly Vec2[], tol: number): boolean {
  for (let i = 0; i < a.length; i++) {
    const q = a[i]!;
    if (distanciaAoTraco(q, b) > tol) return false;
    const n = a[i + 1];
    if (n && distanciaAoTraco({ x: (q.x + n.x) / 2, y: (q.y + n.y) / 2 }, b) > tol) return false;
  }
  return true;
}

/**
 * Barras em profundidades diferentes que caem quase na mesma linha de uma vista viravam um traço duplo ou uma faixa
 * grossa: aqui só a primeira é desenhada quando a seguinte corre a menos de 1,5 mm de papel dela (mesma família). A
 * quantidade continua na chamada, que vem da posição.
 */
export class LinhasUnicas {
  private readonly desenhadas = new Map<PapelTraco, Vec2[][]>();

  constructor(
    private readonly p: Pincel,
    private readonly tolMm = 1.5,
  ) {}

  linha(papel: PapelTraco, pts: readonly Vec2[], opts: { mm?: number; cor?: string } = {}): boolean {
    if (pts.length < 2) return false;
    const tol = this.p.m(this.tolMm);
    const lista = this.desenhadas.get(papel) ?? [];
    if (lista.some((b) => tracoCoberto(pts, b, tol))) return false;
    lista.push(pts.map((q) => ({ x: q.x, y: q.y })));
    this.desenhadas.set(papel, lista);
    this.p.linha(papel, pts, opts);
    return true;
  }
}

/** Traço interrompido (arestas escondidas): segmento dividido em tracinhos de `tracoMm` com vãos de `vaoMm`. */
export function tracejado(p: Pincel, papel: PapelTraco, a: Vec2, b: Vec2, tracoMm = 2, vaoMm = 1.2, mm?: number): void {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(L > 0)) return;
  const passo = p.m(tracoMm + vaoMm);
  for (let s = 0; s < L; s += passo) {
    const t0 = s / L;
    const t1 = Math.min(L, s + p.m(tracoMm)) / L;
    p.seg(papel, { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 }, { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 }, mm === undefined ? {} : { mm });
  }
}
