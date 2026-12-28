import { LIMITES_CORPO, type Laco } from '@hestia/model';
import { bracosDoTrecho, ladosDoCirculo, parametrosDaBezier, trechosDoArco } from './corposCurvas.ts';

/*
 * Contorno fechado de desenho livre (`Laco`) resolvido em METROS, sempre anti-horário. Pontos com `curva` passam por uma
 * Bézier cúbica cuja tangente em cada ponto é a corda dos vizinhos; o braço reproduz arcos e elipses (`corposCurvas.ts`). Nunca lança.
 */

export type Pt = [number, number];
type Avaliar = (expr: string) => number;
export type ResultadoLaco = { ok: true; pts: Pt[] } | { ok: false; erro: string };

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });

export function areaLaco(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

const lado = (p: Pt, q: Pt, r: Pt): number => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));

export function lacoCruza(pts: readonly Pt[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j]!;
      const d = pts[(j + 1) % n]!;
      if (lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0) return true;
    }
  }
  return false;
}

export function dentroDoLaco(p: Pt, pts: readonly Pt[]): boolean {
  let dentro = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) dentro = !dentro;
  }
  return dentro;
}

function suavizar(pts: Pt[], vivos: ReadonlySet<number>): Pt[] {
  const n = pts.length;
  const tangente = (i: number): Pt | null => {
    if (vivos.has(i)) return null;
    const a = pts[(i - 1 + n) % n]!;
    const b = pts[(i + 1) % n]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return d > 0 ? [(b[0] - a[0]) / d, (b[1] - a[1]) / d] : null;
  };
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    const c = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t0 = tangente(i);
    const t1 = tangente((i + 1) % n);
    out.push(p);
    if (t0 === null && t1 === null) continue;
    const corda: Pt = [(q[0] - p[0]) / (c || 1), (q[1] - p[1]) / (c || 1)];
    // Num canto vivo a tangente é a simétrica da outra ponta em relação à corda (arco que chega no bico).
    const refletir = (t: Pt): Pt => {
      const k = 2 * (t[0] * corda[0] + t[1] * corda[1]);
      return [k * corda[0] - t[0], k * corda[1] - t[1]];
    };
    const u0 = t0 ?? refletir(t1!);
    const u1 = t1 ?? refletir(t0!);
    const [a0, a1] = bracosDoTrecho(p, q, u0, u1);
    const bezier: Pt[] = [p, [p[0] + u0[0] * a0, p[1] + u0[1] * a0], [q[0] - u1[0] * a1, q[1] - u1[1] * a1], q];
    for (const t of parametrosDaBezier(bezier).slice(1)) {
      const u = 1 - t;
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const;
      out.push([
        w[0] * bezier[0]![0] + w[1] * bezier[1]![0] + w[2] * bezier[2]![0] + w[3] * bezier[3]![0],
        w[0] * bezier[0]![1] + w[1] * bezier[1]![1] + w[2] * bezier[2]![1] + w[3] * bezier[3]![1],
      ]);
    }
  }
  return out;
}

export function circuloDoLaco(cx: number, cy: number, r: number, n: number): Pt[] {
  return Array.from({ length: n }, (_, k): Pt => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)]);
}

function retangulo(cx: number, cy: number, l: number, a: number, r: number): Pt[] {
  const hw = l / 2;
  const hh = a / 2;
  if (!(r > 0)) return [[cx + hw, cy - hh], [cx + hw, cy + hh], [cx - hw, cy + hh], [cx - hw, cy - hh]];
  const k = Math.min(r, hw * 0.999, hh * 0.999);
  const cantos: [number, number, number][] = [[hw - k, -hh + k, -0.5], [hw - k, hh - k, 0], [-hw + k, hh - k, 0.5], [-hw + k, -hh + k, 1]];
  const out: Pt[] = [];
  for (const [x, y, ini] of cantos) {
    const n = trechosDoArco(k, Math.PI / 2);
    for (let s = 0; s <= n; s++) {
      const ang = Math.PI * (ini + s / (2 * n));
      out.push([cx + x + k * Math.cos(ang), cy + y + k * Math.sin(ang)]);
    }
  }
  return out;
}

/** Resolve um laço; `avaliar` devolve o valor em mm da fórmula. */
export function resolverLaco(laco: Laco, avaliar: Avaliar, nome = 'contorno'): ResultadoLaco {
  const mm = (e: string): number => Math.round(avaliar(e) * 1000) / 1e6;
  const centro = (c: [string, string] | undefined): Pt => (c ? [mm(c[0]), mm(c[1])] : [0, 0]);
  let pts: Pt[];
  if (laco.tipo === 'circulo') {
    const d = mm(laco.diametro);
    const n = Math.round(laco.segmentos === undefined ? ladosDoCirculo(d / 2) : avaliar(laco.segmentos));
    if (!(d > 0)) return falha(`${nome}: o diâmetro precisa ser maior que zero`);
    if (!(n >= 8 && n <= LIMITES_CORPO.segmentosCirculo)) return falha(`${nome}: segmentos deve estar entre 8 e ${LIMITES_CORPO.segmentosCirculo}`);
    const [x, y] = centro(laco.centro);
    pts = circuloDoLaco(x, y, d / 2, n);
  } else if (laco.tipo === 'retangulo') {
    const l = mm(laco.largura);
    const a = mm(laco.altura);
    const r = laco.raio === undefined ? 0 : mm(laco.raio);
    if (!(l > 0 && a > 0)) return falha(`${nome}: largura e altura precisam ser maiores que zero`);
    if (!(r >= 0 && r <= Math.min(l, a) / 2)) return falha(`${nome}: o raio de canto precisa estar entre 0 e metade do menor lado`);
    const [x, y] = centro(laco.centro);
    pts = retangulo(x, y, l, a, r);
  } else {
    if (laco.pontos.length < 3) return falha(`${nome}: precisa de pelo menos 3 pontos`);
    if (laco.pontos.length > LIMITES_CORPO.pontosPoligono) return falha(`${nome}: aceita no máximo ${LIMITES_CORPO.pontosPoligono} pontos`);
    pts = laco.pontos.map(([u, v]): Pt => [mm(u), mm(v)]);
    if (laco.curva !== false) pts = suavizar(pts, new Set(laco.cantos ?? []));
  }
  if (!pts.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return falha(`${nome}: há uma fórmula que não resolve para número`);
  pts = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-7;
  });
  if (pts.length < 3 || Math.abs(areaLaco(pts)) < 1e-9) return falha(`${nome}: contorno sem área`);
  if (lacoCruza(pts)) return falha(`${nome}: o contorno se cruza a si mesmo`);
  return { ok: true, pts: areaLaco(pts) < 0 ? pts.reverse() : pts };
}
