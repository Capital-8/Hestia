/** Vigas e paredes vizinhas na planta da escada: cortadas pouco depois dela, com linha de interrupção. */
import type { Vec2 } from '@hestia/geom';
import type { Encontro, LanceEscada } from '@hestia/model';
import type { Pincel } from './pincel.ts';

/** Quanto a viga segue além da escada, em metros. */
const SOBRA = 0.35;

function cortar(poly: readonly Vec2[], dist: (q: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    const [da, db] = [dist(a), dist(b)];
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) out.push({ x: a.x + ((b.x - a.x) * da) / (da - db), y: a.y + ((b.y - a.y) * da) / (da - db) });
  });
  return out;
}

/**
 * O trecho do apoio junto da escada e as linhas de interrupção das pontas cortadas. `dir` é a direção do apoio e `escada`
 * os cantos dela.
 */
export function recortarApoio(poly: readonly Vec2[], dir: Vec2, escada: readonly Vec2[]): { poly: Vec2[]; cortes: [Vec2, Vec2][] } {
  const len = Math.hypot(dir.x, dir.y) || 1;
  const u = { x: dir.x / len, y: dir.y / len };
  const ao = (q: Vec2): number => q.x * u.x + q.y * u.y;
  const de = Math.min(...escada.map(ao)) - SOBRA;
  const ate = Math.max(...escada.map(ao)) + SOBRA;
  const recortado = cortar(cortar(poly, (q) => ao(q) - de), (q) => ate - ao(q));
  if (recortado.length < 3) return { poly: [...poly], cortes: [] };
  const cortes: [Vec2, Vec2][] = [];
  for (const [limite, houve] of [[de, poly.some((q) => ao(q) < de - 1e-6)], [ate, poly.some((q) => ao(q) > ate + 1e-6)]] as const) {
    if (!houve) continue;
    const borda = recortado.filter((q) => Math.abs(ao(q) - limite) < 1e-6);
    if (borda.length >= 2) cortes.push([borda[0]!, borda[borda.length - 1]!]);
  }
  return { poly: recortado, cortes };
}

/** Linha de interrupção atravessando a ponta cortada, com o dente no meio. */
export function linhaDeInterrupcao(p: Pincel, [a, b]: [Vec2, Vec2]): void {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const n = { x: -u.y, y: u.x };
  const em = (s: number, d = 0): Vec2 => ({ x: a.x + u.x * s + n.x * d, y: a.y + u.y * s + n.y * d });
  const m = p.m(1);
  p.linha('cota', [em(-1.5 * m), em(len / 2 - m), em(len / 2 - m / 2, 1.5 * m), em(len / 2 + m / 2, -1.5 * m), em(len / 2 + m), em(len + 1.5 * m)]);
}

/** Nível da estrutura na ponta do lance (topo da laje ou da viga que o recebe), o mesmo na planta e no corte. */
export const nivelDaPonta = (e: Encontro, l: LanceEscada): number => (e.tipo !== 'nada' ? e.zTopo : e.lado === 'ini' ? l.za : l.zb);
