import { arcFromSagitta, arcLocal, difference, pointInRing, ringArea, type MultiPolygon, type Polygon, type Ring, type Vec2 } from '@hestia/geom';
import { gradeDaSilhueta, silhuetaDeAneis } from './componentes/silhuetaDeTriangulos.ts';
import type { Malha } from './componentes/malha.ts';
import type { VaoHospedeiroParede } from './types.ts';

const EPS = 1e-6;
const GRADE = 1e-7;
const EPS_PLANO = 1e-12;
const AREA_MIN = 1e-10;

type P3 = [number, number, number];

/* ---------------------------------------------------------------------------------------------------------------
 * Seções e projeções da malha do vão (para planta, corte/elevação e IFC).
 * --------------------------------------------------------------------------------------------------------------- */

const sub3 = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cruz3 = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const chavePt = (p: P3): string => `${Math.round(p[0] / GRADE)},${Math.round(p[1] / GRADE)},${Math.round(p[2] / GRADE)}`;

function cruzamento3(a: P3, da: number, b: P3, db: number): P3 {
  if (Math.abs(da) <= EPS_PLANO) return a;
  if (Math.abs(db) <= EPS_PLANO) return b;
  const k = da / (da - db);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Laços fechados do corte de uma malha fechada por um plano (o mesmo método de `cortarCorpos`). */
function lacosDaMalhaNoPlano(m: Malha, origem: P3, normal: P3): P3[][] {
  const modulo = Math.hypot(normal[0], normal[1], normal[2]);
  if (modulo < 1e-12 || m.indices.length === 0) return [];
  const n: P3 = [normal[0] / modulo, normal[1] / modulo, normal[2] / modulo];
  const pos = m.positions;
  const vert = (i: number): P3 => [pos[i * 3] ?? 0, pos[i * 3 + 1] ?? 0, pos[i * 3 + 2] ?? 0];
  interface Seg { de: P3; para: P3; deK: string; paraK: string }
  const segmentos: Seg[] = [];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const tri: [P3, P3, P3] = [vert(m.indices[t]!), vert(m.indices[t + 1]!), vert(m.indices[t + 2]!)];
    const ds = tri.map((v) => dot3(sub3(v, origem), n));
    const acima = ds.map((x) => x > -EPS_PLANO);
    if (acima[0] === acima[1] && acima[1] === acima[2]) continue;
    const solo = acima[0] !== acima[1] ? (acima[0] === acima[2] ? 1 : 0) : 2;
    const i1 = (solo + 1) % 3, i2 = (solo + 2) % 3;
    const p = cruzamento3(tri[solo]!, ds[solo]!, tri[i1]!, ds[i1]!);
    const q = cruzamento3(tri[solo]!, ds[solo]!, tri[i2]!, ds[i2]!);
    const kp = chavePt(p), kq = chavePt(q);
    if (kp === kq) continue;
    const nTri = cruz3(sub3(tri[1], tri[0]), sub3(tri[2], tri[0]));
    const direcao = cruz3(n, nTri);
    const reto = dot3(sub3(q, p), direcao) >= 0;
    segmentos.push(reto ? { de: p, para: q, deK: kp, paraK: kq } : { de: q, para: p, deK: kq, paraK: kp });
  }
  if (segmentos.length === 0) return [];
  const porInicio = new Map<string, Seg[]>();
  for (const s of segmentos) {
    const l = porInicio.get(s.deK);
    if (l) l.push(s); else porInicio.set(s.deK, [s]);
  }
  const usados = new Set<Seg>();
  const lacos: P3[][] = [];
  for (const inicio of segmentos) {
    if (usados.has(inicio)) continue;
    usados.add(inicio);
    const pontos: P3[] = [inicio.de];
    let atual = inicio;
    let fechou = false;
    for (let passo = 0; passo <= segmentos.length; passo++) {
      if (atual.paraK === inicio.deK) { fechou = true; break; }
      pontos.push(atual.para);
      const prox = (porInicio.get(atual.paraK) ?? []).find((s) => !usados.has(s));
      if (!prox) break;
      usados.add(prox);
      atual = prox;
    }
    if (!fechou || pontos.length < 3) continue;
    let limpo = pontos;
    for (let rodada = 0; rodada < 2; rodada++) {
      const atualL: P3[] = [];
      for (let i = 0; i < limpo.length; i++) {
        const a = limpo[(i + limpo.length - 1) % limpo.length]!;
        const b = limpo[(i + 1) % limpo.length]!;
        const c = limpo[i]!;
        const ab = sub3(b, a);
        const comp = Math.hypot(ab[0], ab[1], ab[2]);
        if (comp < GRADE) continue;
        if (Math.hypot(cruz3(ab, sub3(c, a))[0], cruz3(ab, sub3(c, a))[1], cruz3(ab, sub3(c, a))[2]) / comp <= 1e-9) continue;
        atualL.push(c);
      }
      if (atualL.length < 3) { limpo = []; break; }
      limpo = atualL;
    }
    if (limpo.length >= 3) lacos.push(limpo);
  }
  return lacos;
}

function loopsParaMulti(loops: readonly P3[][], mapa: (p: P3) => Vec2): MultiPolygon {
  const aneis: Array<{ r: Ring; a: number }> = [];
  for (const laco of loops) {
    const r = laco.map(mapa);
    const a = Math.abs(ringArea(r));
    if (a <= AREA_MIN) continue;
    aneis.push({ r: ringArea(r) < 0 ? [...r].reverse() : r, a });
  }
  aneis.sort((x, y) => y.a - x.a);
  const out: MultiPolygon = [];
  for (const { r } of aneis) {
    let dono: Polygon | null = null;
    let donoArea = Infinity;
    for (const poly of out) {
      const outer = poly[0];
      if (!outer || !pointInRing(r[0]!, outer)) continue;
      const area = Math.abs(ringArea(outer));
      if (area < donoArea) { dono = poly; donoArea = area; }
    }
    if (dono) {
      const hole = ringArea(r) > 0 ? [...r].reverse() : r;
      dono.push(hole);
    } else out.push([r]);
  }
  return out;
}

const SECOES_PLANTA = new WeakMap<object, Map<string, MultiPolygon>>();
const SECOES_VISTA = new WeakMap<object, Map<string, MultiPolygon>>();
const PROJECOES_VISTA = new WeakMap<object, Map<string, MultiPolygon>>();

function cacheDe<T>(mapa: WeakMap<object, Map<string, T>>, chaveObj: object, chave: string, criar: () => T): T {
  let m = mapa.get(chaveObj);
  if (!m) { m = new Map(); mapa.set(chaveObj, m); }
  const hit = m.get(chave);
  if (hit !== undefined) return hit;
  const val = criar();
  if (m.size >= 12) m.clear();
  m.set(chave, val);
  return val;
}

/** Pegada do vão na planta cortada na cota absoluta `cutZ` (vazia quando o corte não atravessa o vão). */
export function pegadaDoVaoNoCorte(vao: VaoHospedeiroParede, cutZ: number): MultiPolygon {
  if (vao.naoRecortado || cutZ < vao.zMin - EPS || cutZ > vao.zMax + EPS) return [];
  const chave = cutZ.toFixed(6); // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  return cacheDe(SECOES_PLANTA, vao, chave, () => {
    const loops = lacosDaMalhaNoPlano(vao.malha, [0, 0, cutZ], [0, 0, 1]);
    return loopsParaMulti(loops, (q) => ({ x: q[0], y: q[1] }));
  });
}

function quadroDaLinha(line: { a: Vec2; b: Vec2 }): { d: Vec2 } {
  const dx = line.b.x - line.a.x, dy = line.b.y - line.a.y;
  const L = Math.hypot(dx, dy) || 1;
  return { d: { x: dx / L, y: dy / L } };
}

/** Seção do vão pelo plano vertical da vista de corte, em (t, z) da linha. */
export function secaoDoVaoNaVista(vao: VaoHospedeiroParede, line: { a: Vec2; b: Vec2 }): MultiPolygon {
  if (vao.naoRecortado) return [];
  const { d } = quadroDaLinha(line);
  const n: P3 = [-d.y, d.x, 0];
  const chave = `${line.a.x.toFixed(5)},${line.a.y.toFixed(5)},${line.b.x.toFixed(5)},${line.b.y.toFixed(5)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  return cacheDe(SECOES_VISTA, vao, chave, () => {
    const loops = lacosDaMalhaNoPlano(vao.malha, [line.a.x, line.a.y, 0], n);
    return loopsParaMulti(loops, (q) => ({ x: (q[0] - line.a.x) * d.x + (q[1] - line.a.y) * d.y, y: q[2] }));
  });
}

/** Silhueta do vão projetada na vista de corte/elevação, em (t, z). */
export function projecaoDoVaoNaVista(vao: VaoHospedeiroParede, line: { a: Vec2; b: Vec2 }): MultiPolygon {
  if (vao.naoRecortado) return [];
  const { d } = quadroDaLinha(line);
  const chave = `${line.a.x.toFixed(5)},${line.a.y.toFixed(5)},${line.b.x.toFixed(5)},${line.b.y.toFixed(5)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  return cacheDe(PROJECOES_VISTA, vao, chave, () => {
    const pos = vao.malha.positions, ind = vao.malha.indices;
    const tri: Ring[] = [];
    const grade = gradeDaSilhueta(ind.length / 3);
    const P = (idx: number): Vec2 => {
      const x = pos[idx * 3] ?? 0, y = pos[idx * 3 + 1] ?? 0, z = pos[idx * 3 + 2] ?? 0;
      return { x: (x - line.a.x) * d.x + (y - line.a.y) * d.y, y: z };
    };
    for (let t = 0; t + 2 < ind.length; t += 3) {
      const a = P(ind[t]!), b = P(ind[t + 1]!), c = P(ind[t + 2]!);
      const ar = ringArea([a, b, c]);
      if (Math.abs(ar) <= AREA_MIN) continue;
      const r: Ring = ar > 0 ? [a, b, c] : [a, c, b];
      // Arredonda na grade da silhueta para soldar faces repetidas.
      tri.push(r.map((q) => ({ x: Math.round(q.x / grade) * grade, y: Math.round(q.y / grade) * grade })));
    }
    if (tri.length === 0) return [];
    return silhuetaDeAneis(tri, grade).map((flat): Polygon => {
      const r: Ring = [];
      for (let i = 0; i + 1 < flat.length; i += 2) r.push({ x: flat[i]!, y: flat[i + 1]! });
      return ringArea(r) < 0 ? [r.reverse()] : [r];
    });
  });
}

function sNaParede(rw: Pick<ResolvedWallLike, 'a' | 'b' | 'n' | 'sag'>, p: Vec2): number {
  if (rw.sag) {
    const arc = arcFromSagitta(rw.a, rw.b, rw.sag);
    if (arc) return arcLocal(arc, p).s;
  }
  return (p.x - rw.a.x) * rw.n.x + (p.y - rw.a.y) * rw.n.y;
}

interface ResolvedWallLike {
  a: Vec2;
  b: Vec2;
  n: Vec2;
  sag?: number;
}

/** Faixa [sLo, sHi] que um polígono em planta ocupa na espessura da parede. */
export function faixaSDaParede(rw: ResolvedWallLike, poly: MultiPolygon): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const pl of poly) for (const r of pl) for (const q of r) {
    const s = sNaParede(rw, q);
    if (s < lo) lo = s;
    if (s > hi) hi = s;
  }
  return lo <= hi ? [lo, hi] : [0, 0];
}

/** O vão corta esta faixa da camada (sobreposição de profundidades na espessura da parede)? */
export function vaoAfetaCamada(rw: ResolvedWallLike, poly: MultiPolygon, vao: VaoHospedeiroParede): boolean {
  if (vao.naoRecortado) return false;
  const [lo, hi] = faixaSDaParede(rw, poly);
  return Math.min(hi, vao.sMax) - Math.max(lo, vao.sMin) > EPS;
}

/** Volume (m³) que o vão remove de uma camada de parede cuja planta ocupa `poly` (faixa de s da camada). */ // units-ok: comentário do código, não é texto de interface
export function vaosRemovidoNaCamada(rw: ResolvedWallLike, poly: MultiPolygon, vaos: readonly VaoHospedeiroParede[]): number {
  if (vaos.length === 0) return 0;
  const [lo, hi] = faixaSDaParede(rw, poly);
  let total = 0;
  for (const v of vaos) {
    if (v.naoRecortado) continue;
    const inter = Math.min(hi, v.sMax) - Math.max(lo, v.sMin);
    if (inter > EPS) total += v.areaPorComprimento * inter;
  }
  return total;
}

/** Subtrai as pegadas dos vãos (já em planta) de um polígono. */
export function recortarPorVaos(m: MultiPolygon, vaos: readonly MultiPolygon[]): MultiPolygon {
  const ativos = vaos.filter((v) => v.length > 0);
  return ativos.length === 0 || m.length === 0 ? m : difference(m, ...ativos);
}
