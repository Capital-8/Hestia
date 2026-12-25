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

export interface ApoioNaPlanta {
  poly: Vec2[];
  dir: Vec2;
  /** Cota do topo; entre dois sobrepostos fica o de cima. */
  z1: number;
}

const unit = (v: Vec2): Vec2 => ({ x: v.x / (Math.hypot(v.x, v.y) || 1), y: v.y / (Math.hypot(v.x, v.y) || 1) });
/** Extensão do contorno ao longo de `u` e através dele. */
function faixas(poly: readonly Vec2[], u: Vec2): { a: [number, number]; p: [number, number] } {
  const ao = poly.map((q) => q.x * u.x + q.y * u.y);
  const de = poly.map((q) => -q.x * u.y + q.y * u.x);
  return { a: [Math.min(...ao), Math.max(...ao)], p: [Math.min(...de), Math.max(...de)] };
}
const paralelos = (a: Vec2, b: Vec2): boolean => Math.abs(unit(a).x * unit(b).y - unit(a).y * unit(b).x) < 0.2;
const perpendiculares = (a: Vec2, b: Vec2): boolean => Math.abs(unit(a).x * unit(b).x + unit(a).y * unit(b).y) < 0.2;

/** Fração do comprimento de `v` coberta, em planta, pelos apoios paralelos já escolhidos. */
function coberta(v: ApoioNaPlanta, outros: readonly ApoioNaPlanta[]): number {
  const u = unit(v.dir);
  const meu = faixas(v.poly, u);
  const trechos = outros.flatMap((o): [number, number][] => {
    if (!paralelos(v.dir, o.dir)) return [];
    const f = faixas(o.poly, u);
    const lado = Math.min(meu.p[1], f.p[1]) - Math.max(meu.p[0], f.p[0]);
    return lado > (meu.p[1] - meu.p[0]) / 2 ? [f.a] : [];
  });
  let fim = meu.a[0];
  let soma = 0;
  for (const [a, b] of trechos.sort((x, y) => x[0] - y[0])) {
    const de = Math.max(a, fim);
    const ate = Math.min(b, meu.a[1]);
    if (ate > de) {
      soma += ate - de;
      fim = ate;
    }
  }
  return soma / (meu.a[1] - meu.a[0] || 1);
}

/**
 * Uma viga só por posição: a que fica quase toda por baixo de outras não é desenhada. `primeiro` é o apoio da saída,
 * que está no pavimento de baixo e não dá lugar a uma viga de cima.
 */
export function semSobrepostos<T extends ApoioNaPlanta>(apoios: readonly T[], primeiro?: (a: T) => boolean): T[] {
  const ordem = [...apoios].sort((a, b) => Number(!!primeiro?.(b)) - Number(!!primeiro?.(a)) || b.z1 - a.z1);
  const fica: T[] = [];
  for (const v of ordem) if (coberta(v, fica) < 0.6) fica.push(v);
  return apoios.filter((v) => fica.includes(v));
}

/** Viga que chega de topo numa outra que segue adiante termina na face dela. */
export function encostarNaFace<T extends ApoioNaPlanta>(apoios: readonly T[]): T[] {
  return apoios.map((v) => {
    const u = unit(v.dir);
    let poly = v.poly;
    for (const o of apoios) {
      if (o === v || !perpendiculares(v.dir, o.dir)) continue;
      const meu = faixas(poly, u);
      const dela = faixas(o.poly, u);
      // `o` atravessa toda a largura de `v` e passa dela dos dois lados.
      if (!(dela.p[0] < meu.p[0] - 0.01 && dela.p[1] > meu.p[1] + 0.01)) continue;
      const ao = (q: Vec2): number => q.x * u.x + q.y * u.y;
      const dentro = (x: number): boolean => x > dela.a[0] - 0.005 && x < dela.a[1] - 0.005;
      const inicio = dentro(meu.a[0]);
      const final = dentro(meu.a[1] - 0.01);
      if (inicio && !final) poly = cortar(poly, (q) => ao(q) - dela.a[1]);
      else if (final && !inicio) poly = cortar(poly, (q) => dela.a[0] - ao(q));
    }
    return { ...v, poly };
  });
}

/** Lado de `textoNoTrecho` que fica no sentido `dir` a partir do trecho `a`–`b`. */
export function ladoPara(a: Vec2, b: Vec2, dir: Vec2): 1 | -1 {
  // A leitura do texto vai da esquerda para a direita ou de baixo para cima; "acima" é a normal à esquerda dela.
  const vira = b.x - a.x < -1e-6 || (Math.abs(b.x - a.x) <= 1e-6 && b.y < a.y) ? -1 : 1;
  return (-(b.y - a.y) * dir.x + (b.x - a.x) * dir.y) * vira > 0 ? 1 : -1;
}
