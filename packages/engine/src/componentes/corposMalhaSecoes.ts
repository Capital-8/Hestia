import type { Malha } from './malha.ts';
import type { FormaCorpoResolvida } from './corposTipos.ts';
import { adicionarTriangulo, aneisDoPerfil, malhaVazia, type Ponto3, type Pt2 } from './corposMalhaApoio.ts';
import { tampaFechada } from './corposTampa.ts';
import { cruzV, dotV, normV, quadrosDoCaminho, unitV, type V3 } from './corposQuadro.ts';

/*
 * Transição por várias seções. Cada contorno é parametrizado por comprimento de arco a partir do raio de ângulo 0; a
 * amostragem usa a UNIÃO dos vértices de todos (mais uma grade uniforme), então os cantos de cada seção se conservam mesmo
 * com número de pontos diferente. Ao longo do percurso, interpolação cúbica monótona (sem ultrapassar as seções). Domo nas
 * pontas: o anel encolhe em quarto de círculo dentro do comprimento. Normais por grupo de suavização (vinco acima de 40°).
 */

type Forma = Extract<FormaCorpoResolvida, { tipo: 'secoes' }>;

const UNIFORMES = 128;
const PASSO_M = 0.022;
const PASSOS_DOMO = 8;
const COS_VINCO = Math.cos((40 * Math.PI) / 180);
const COS_CANTO = Math.cos((25 * Math.PI) / 180);

interface Contorno {
  t: number[];
  p: Pt2[];
  /** Parâmetros dos cantos vivos, que entram sempre na amostragem. */
  vivos: number[];
}

/**
 * Contorno começando no cruzamento do raio de ângulo 0. O parâmetro mistura comprimento de arco e giro da tangente em
 * partes iguais: assim o canto de uma seção corresponde ao canto da outra, mesmo com raios e proporções diferentes, e a
 * superfície entre elas não torce.
 */
function parametrizar(anel: Pt2[]): Contorno | null {
  const us = anel.map((p) => p[0]);
  const vs = anel.map((p) => p[1]);
  const cu = (Math.min(...us) + Math.max(...us)) / 2;
  const cv = (Math.min(...vs) + Math.max(...vs)) / 2;
  let inicio = -1;
  let inicioU = -Infinity;
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    if ((a[1] - cv) * (b[1] - cv) > 0 || a[1] === b[1]) continue;
    const u = a[0] + ((cv - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
    if (u > cu && u > inicioU) {
      inicioU = u;
      inicio = i;
    }
  }
  if (inicio < 0) return null;
  const p: Pt2[] = [[inicioU, cv]];
  for (let k = 1; k <= anel.length; k++) p.push(anel[(inicio + k) % anel.length]!);
  p.push([inicioU, cv]);
  const n = p.length - 1;
  const len = Array.from({ length: n }, (_, i) => Math.hypot(p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1]));
  const cosEm = (i: number): number => {
    let a = i - 1;
    while (len[(a + n) % n]! < 1e-9) a--;
    let b = i;
    while (len[b % n]! < 1e-9) b++;
    const x = (a + n) % n, y = b % n;
    const d = (p[x + 1]![0] - p[x]![0]) * (p[y + 1]![0] - p[y]![0]) + (p[x + 1]![1] - p[x]![1]) * (p[y + 1]![1] - p[y]![1]);
    return Math.max(-1, Math.min(1, d / (len[x]! * len[y]!)));
  };
  const giro = Array.from({ length: n + 1 }, (_, i) => (len.some((l) => l > 1e-9) ? Math.acos(cosEm(i % n)) : 0));
  const perimetro = len.reduce((a, b) => a + b, 0);
  const peso = len.map((l, i) => (l < 1e-9 ? 0 : (giro[i]! + giro[i + 1]!) / 2));
  const giroTotal = peso.reduce((a, b) => a + b, 0) || 1;
  if (!(perimetro > 0)) return null;
  const t = [0];
  for (let i = 0; i < n; i++) t.push(t[i]! + 0.5 * (len[i]! / perimetro) + 0.5 * (peso[i]! / giroTotal));
  const vivos = t.filter((_, i) => i < n && Math.cos(giro[i]!) < COS_CANTO);
  return { t: t.map((x) => x / t[n]!), p, vivos };
}

function amostrar(c: Contorno, ts: number[]): Pt2[] {
  let s = 1;
  return ts.map((alvo): Pt2 => {
    while (s < c.p.length - 1 && c.t[s]! < alvo) s++;
    const a = c.p[s - 1]!;
    const b = c.p[s]!;
    const d = c.t[s]! - c.t[s - 1]!;
    const f = d > 0 ? (alvo - c.t[s - 1]!) / d : 0;
    return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  });
}

/** Interpolação cúbica monótona dos valores `ys` nas abscissas `xs`; `suave` falso = linear. */
function curva(xs: number[], ys: number[], suave: boolean): (x: number) => number {
  const n = xs.length;
  const d = xs.slice(0, -1).map((x, i) => (ys[i + 1]! - ys[i]!) / (xs[i + 1]! - x));
  const m = xs.map((_, i) => {
    if (i === 0) return d[0]!;
    if (i === n - 1) return d[n - 2]!;
    const a = d[i - 1]!;
    const b = d[i]!;
    if (a * b <= 0) return 0;
    const h0 = xs[i]! - xs[i - 1]!;
    const h1 = xs[i + 1]! - xs[i]!;
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
  });
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]!) i++;
    const h = xs[i + 1]! - xs[i]!;
    const t = (x - xs[i]!) / h;
    if (!suave) return ys[i]! + t * (ys[i + 1]! - ys[i]!);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i]! + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * ys[i + 1]! + (t3 - t2) * h * m[i + 1]!;
  };
}

/** Posições ao longo do percurso onde haverá um anel. */
function estacoes(f: Forma): number[] {
  const ini = f.posicoes[0]!;
  const fim = f.posicoes[f.posicoes.length - 1]!;
  const todas: number[] = [];
  for (let i = 0; i + 1 < f.posicoes.length; i++) {
    const a = f.posicoes[i]!;
    const b = f.posicoes[i + 1]!;
    const passos = f.suave || f.caminho ? Math.max(4, Math.min(16, Math.ceil((b - a) / PASSO_M))) : 1;
    for (let k = 0; k < passos; k++) todas.push(a + ((b - a) * k) / passos);
  }
  todas.push(fim);
  const p = f.caminho?.pontos ?? [];
  for (let k = 3, s = 0; k < p.length; k += 3) {
    s += Math.hypot(p[k]! - p[k - 3]!, p[k + 1]! - p[k - 2]!, p[k + 2]! - p[k - 1]!);
    if (s > ini && s < fim) todas.push(s);
  }
  for (let k = 0; k <= PASSOS_DOMO; k++) {
    const q = 1 - Math.cos((Math.PI / 2) * (k / PASSOS_DOMO));
    if (f.domoInicio > 0) todas.push(ini + f.domoInicio * q);
    if (f.domoFim > 0) todas.push(fim - f.domoFim * q);
  }
  todas.sort((a, b) => a - b);
  return todas.filter((s, i) => i === 0 || s - todas[i - 1]! > 1e-6);
}

/** Levanta (u, v, s) ao espaço: ao longo de +Z ou no quadro móvel do caminho. */
function quadros(f: Forma, ss: number[]): ((i: number, u: number, v: number) => Ponto3) | null {
  if (!f.caminho) return (i, u, v) => [u, v, ss[i]!];
  const p = f.caminho.pontos;
  const acum = [0];
  for (let k = 3; k < p.length; k += 3) acum.push(acum[acum.length - 1]! + Math.hypot(p[k]! - p[k - 3]!, p[k + 1]! - p[k - 2]!, p[k + 2]! - p[k - 1]!));
  const no = (s: number): V3 => {
    let k = 0;
    while (k < acum.length - 2 && s > acum[k + 1]!) k++;
    const t = (s - acum[k]!) / (acum[k + 1]! - acum[k]! || 1);
    return [0, 1, 2].map((e) => p[k * 3 + e]! + t * (p[k * 3 + 3 + e]! - p[k * 3 + e]!)) as V3;
  };
  // Os cantos da polilinha entram como anéis: o percurso curvo já vem discretizado.
  const q = quadrosDoCaminho(ss.flatMap((s) => no(s)));
  if (q.length !== ss.length) return null;
  return (i, u, v) => {
    const c = no(ss[i]!);
    const { N, B } = q[i]!;
    return [c[0] + N[0] * u + B[0] * v, c[1] + N[1] * u + B[1] * v, c[2] + N[2] * u + B[2] * v];
  };
}

export function malhaSecoes(f: Forma): Malha {
  const m = malhaVazia();
  const contornos = f.perfis.map((perfil) => {
    const anel = aneisDoPerfil(perfil)[0];
    return anel ? parametrizar(anel) : null;
  });
  if (contornos.length < 2 || contornos.some((c) => c === null)) return m;
  const cs = contornos as Contorno[];
  const brutos = [...cs.flatMap((c) => c.vivos), ...Array.from({ length: UNIFORMES }, (_, k) => k / UNIFORMES)].sort((a, b) => a - b);
  const ts = brutos.filter((t, i) => (i === 0 || t - brutos[i - 1]! > 1e-4) && t < 1 - 1e-4);
  const amostras = cs.map((c, k) => amostrar(c, ts).map(([u, v]): Pt2 => [u + f.desvios[k]![0], v + f.desvios[k]![1]]));
  const M = ts.length;
  const canais = ts.map((_, i) => [0, 1].map((e) => curva(f.posicoes, amostras.map((a) => a[i]![e]!), f.suave)));
  const ss = estacoes(f);
  const ini = f.posicoes[0]!;
  const fim = f.posicoes[f.posicoes.length - 1]!;
  const aneis2d = ss.map((s): Pt2[] => {
    let anel = canais.map(([u, v]): Pt2 => [u!(s), v!(s)]);
    for (const [r, dist] of [[f.domoInicio, s - ini], [f.domoFim, fim - s]] as const) {
      if (!(r > 0) || dist >= r) continue;
      const us = anel.map((p) => p[0]);
      const vs = anel.map((p) => p[1]);
      const cu = (Math.min(...us) + Math.max(...us)) / 2;
      const cv = (Math.min(...vs) + Math.max(...vs)) / 2;
      const hu = (Math.max(...us) - Math.min(...us)) / 2;
      const hv = (Math.max(...vs) - Math.min(...vs)) / 2;
      const recuo = r - Math.sqrt(Math.max(0, r * r - (r - dist) * (r - dist)));
      const eu = Math.max(0.03, 1 - recuo / hu);
      const ev = Math.max(0.03, 1 - recuo / hv);
      anel = anel.map(([u, v]): Pt2 => [cu + (u - cu) * eu, cv + (v - cv) * ev]);
    }
    return anel;
  });
  const levar = quadros(f, ss);
  if (!levar) return m;
  const aneis = aneis2d.map((anel, k) => anel.map(([u, v]) => levar(k, u, v)));

  const K = ss.length - 1;
  const vertices = new Map<string, number>();
  const vertice = (k: number, i: number, qk: number, qi: number): number => {
    // Tangentes da superfície no vértice, vistas pela face (qk, qi): suaves quando a dobra é pequena, da própria face no vinco.
    const anel = aneis[k]!;
    const tu = tangente(anel[(i - 1 + M) % M]!, anel[i]!, anel[(i + 1) % M]!, qi === i);
    const tv = tangente(aneis[Math.max(0, k - 1)]![i]!, anel[i]!, aneis[Math.min(K, k + 1)]![i]!, qk === k);
    let n = unitV(cruzV(tu, tv));
    if ((k === 0 && f.domoInicio > 0) || (k === K && f.domoFim > 0)) n = normalDaTampa(anel, aneis[k === 0 ? 1 : K - 1]![0]!);
    const chave = `${k}:${i}:${n.map((x) => Math.round(x * 500)).join(',')}`;
    let idx = vertices.get(chave);
    if (idx === undefined) {
      m.positions.push(...anel[i]!);
      m.normals.push(...n);
      idx = m.positions.length / 3 - 1;
      vertices.set(chave, idx);
    }
    return idx;
  };
  for (let k = 0; k < K; k++) {
    for (let i = 0; i < M; i++) {
      const j = (i + 1) % M;
      const a = vertice(k, i, k, i), b = vertice(k, j, k, i), c = vertice(k + 1, j, k, i), d = vertice(k + 1, i, k, i);
      adicionarTriangulo(m, a, b, c);
      adicionarTriangulo(m, a, c, d);
    }
  }
  for (const k of [0, K]) {
    const t = normalDaTampa(aneis[k]!, aneis[k === 0 ? 1 : K - 1]![0]!);
    tampaFechada(m, [aneis2d[k]!], (u, v) => levar(k, u, v), t);
  }
  return m;
}

/** Derivada no ponto `p` entre `a` e `b`; na ponta ou no vinco, a do lado pedido (`depois`). */
function tangente(a: Ponto3, p: Ponto3, b: Ponto3, depois: boolean): V3 {
  const x: V3 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const y: V3 = [b[0] - p[0], b[1] - p[1], b[2] - p[2]];
  const lx = normV(x), ly = normV(y);
  if (lx < 1e-9) return unitV(y);
  if (ly < 1e-9) return unitV(x);
  if (dotV(x, y) / (lx * ly) < COS_VINCO) return unitV(depois ? y : x);
  // Peso pelo trecho oposto: exato num arco, mesmo com espaçamento desigual.
  return unitV([x[0] * (ly / lx) + y[0] * (lx / ly), x[1] * (ly / lx) + y[1] * (lx / ly), x[2] * (ly / lx) + y[2] * (lx / ly)]);
}

/** Normal da tampa: a do plano do anel, apontada para longe do anel vizinho. */
function normalDaTampa(anel: Ponto3[], vizinho: Ponto3): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!;
    const b = anel[(i + 1) % anel.length]!;
    n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
  }
  const u = unitV(n);
  const d: V3 = [vizinho[0] - anel[0]![0], vizinho[1] - anel[0]![1], vizinho[2] - anel[0]![2]];
  return dotV(u, d) > 0 ? [-u[0], -u[1], -u[2]] : u;
}
