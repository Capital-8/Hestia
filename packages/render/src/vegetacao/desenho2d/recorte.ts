import type { Vec2 } from '@hestia/geom';

/** Região que esconde: contorno externo e furos (regra par-ímpar), com a caixa para descarte rápido. */
export interface Oclusor {
  aneis: ReadonlyArray<readonly Vec2[]>;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Arestas repartidas em faixas horizontais (montado no primeiro uso): só olha as que estão na altura pedida. */
  faixas?: Faixas;
}

interface Aresta {
  px: number;
  py: number;
  qx: number;
  qy: number;
  /** Passada da última varredura em que já foi vista (uma aresta mora em várias faixas). */
  vista: number;
}

interface Faixas {
  h: number;
  y0: number;
  lista: Aresta[][];
}

function faixasDe(o: Oclusor): Faixas {
  if (o.faixas) return o.faixas;
  const total = o.aneis.reduce((s, a) => s + a.length, 0);
  const n = Math.max(1, Math.min(64, Math.ceil(total / 6)));
  const h = (o.maxY - o.minY) / n || 1;
  const lista: Aresta[][] = Array.from({ length: n }, () => []);
  const faixa = (y: number): number => Math.max(0, Math.min(n - 1, Math.floor((y - o.minY) / h)));
  for (const a of o.aneis) {
    for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
      const p = a[j]!;
      const q = a[i]!;
      const e: Aresta = { px: p.x, py: p.y, qx: q.x, qy: q.y, vista: 0 };
      for (let k = faixa(Math.min(p.y, q.y)); k <= faixa(Math.max(p.y, q.y)); k++) lista[k]!.push(e);
    }
  }
  return (o.faixas = { h, y0: o.minY, lista });
}

const faixaDe = (f: Faixas, y: number): number => Math.max(0, Math.min(f.lista.length - 1, Math.floor((y - f.y0) / f.h)));
let passada = 0;

export function oclusor(aneis: ReadonlyArray<readonly Vec2[]>): Oclusor {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of aneis) {
    for (const q of a) {
      if (q.x < minX) minX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.x > maxX) maxX = q.x;
      if (q.y > maxY) maxY = q.y;
    }
  }
  return { aneis, minX, minY, maxX, maxY };
}

export const caixasSeTocam = (a: Oclusor, b: Oclusor): boolean => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

/** Ponto dentro do oclusor. `folga` > 0 conta também o que está sobre o contorno (até essa distância). */
export function cobre(o: Oclusor, x: number, y: number, folga = 0): boolean {
  if (x < o.minX - folga || x > o.maxX + folga || y < o.minY - folga || y > o.maxY + folga) return false;
  const f = faixasDe(o);
  let dentro = false;
  for (const e of f.lista[faixaDe(f, y)]!) {
    if (e.py > y !== e.qy > y && x < ((e.qx - e.px) * (y - e.py)) / (e.qy - e.py) + e.px) dentro = !dentro;
  }
  if (dentro || folga <= 0) return dentro;
  for (let k = faixaDe(f, y - folga); k <= faixaDe(f, y + folga); k++) {
    for (const e of f.lista[k]!) {
      const dx = e.qx - e.px;
      const dy = e.qy - e.py;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - e.px) * dx + (y - e.py) * dy) / l2)) : 0;
      if (Math.hypot(e.px + dx * t - x, e.py + dy * t - y) <= folga) return true;
    }
  }
  return false;
}

/**
 * Partes de uma polilinha que continuam à vista: corta cada trecho onde cruza as bordas dos oclusores e descarta os
 * pedaços em que `escondido` responde sim no meio. Sem corte nenhum devolve `null` (o chamador mantém o original).
 */
export function recortar(
  pts: readonly Vec2[],
  fechado: boolean,
  bordas: readonly Oclusor[],
  escondido: (x: number, y: number) => boolean,
): Vec2[][] | null {
  const n = pts.length;
  if (n < 2 || bordas.length === 0) return null;
  const trechos = fechado ? n : n - 1;
  const partes: Vec2[][] = [];
  let atual: Vec2[] = [];
  let cortou = false;
  const fechar = (): void => {
    if (atual.length > 1) partes.push(atual);
    atual = [];
  };
  const ts: number[] = [];
  for (let i = 0; i < trechos; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const y1 = Math.max(a.y, b.y);
    ts.length = 0;
    ts.push(0, 1);
    let perto = false;
    for (const o of bordas) {
      if (x1 < o.minX || x0 > o.maxX || y1 < o.minY || y0 > o.maxY) continue;
      perto = true;
      const f = faixasDe(o);
      passada++;
      for (let k = faixaDe(f, y0); k <= faixaDe(f, y1); k++) {
        for (const e of f.lista[k]!) {
          if (e.vista === passada) continue;
          e.vista = passada;
          const ex = e.qx - e.px;
          const ey = e.qy - e.py;
          const den = dx * ey - dy * ex;
          if (den === 0) continue;
          const t = ((e.px - a.x) * ey - (e.py - a.y) * ex) / den;
          if (t <= 0 || t >= 1) continue;
          const u = ((e.px - a.x) * dy - (e.py - a.y) * dx) / den;
          if (u >= 0 && u <= 1) ts.push(t);
        }
      }
    }
    if (!perto) {
      if (atual.length === 0) atual.push(a);
      atual.push(b);
      continue;
    }
    ts.sort((u, v) => u - v);
    for (let k = 0; k + 1 < ts.length; k++) {
      const t0 = ts[k]!;
      const t1 = ts[k + 1]!;
      if (t1 - t0 < 1e-9) continue;
      const m = (t0 + t1) / 2;
      if (escondido(a.x + dx * m, a.y + dy * m)) {
        cortou = true;
        fechar();
        continue;
      }
      if (atual.length === 0) atual.push(t0 === 0 ? a : { x: a.x + dx * t0, y: a.y + dy * t0 });
      atual.push(t1 === 1 ? b : { x: a.x + dx * t1, y: a.y + dy * t1 });
    }
  }
  fechar();
  return cortou ? partes : null;
}
