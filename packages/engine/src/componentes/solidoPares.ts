/* Subtração de sólidos, etapa 1: pares de faces próximas e os pontos/segmentos onde elas se encontram. */
import { TOL, chave, cross, dot, lerp, norma, sub, unitario } from './solidoBase.ts';
import type { Face, Pontos, V3 } from './solidoBase.ts';

export interface Marcas {
  /** Pontos no interior de cada face. */
  dentro: number[][];
  /** Segmentos de encontro sobre cada face. */
  segmentos: [number, number][][];
  /** Faces do outro sólido no mesmo plano de cada face. */
  planas: number[][];
  /** Pontos sobre cada aresta (comuns às faces vizinhas). */
  arestas: Map<number, number[]>;
  houve: boolean;
}

/** Pares `(i, j)` (i em `0..na`, j em `na..n`) com caixas envolventes que se tocam, por grade regular. */
export function paresProximos(faces: Face[], na: number, pontos: Pontos): [number, number][] {
  const nb = faces.length - na;
  const caixas = faces.map((f) => {
    const c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const v of f.v) {
      for (let k = 0; k < 3; k++) {
        c[k] = Math.min(c[k]!, pontos.p[v]![k]! - TOL);
        c[k + 3] = Math.max(c[k + 3]!, pontos.p[v]![k]! + TOL);
      }
    }
    return c;
  });
  const tocam = (i: number, j: number): boolean => {
    const a = caixas[i]!, b = caixas[j]!;
    return a[0]! <= b[3]! && b[0]! <= a[3]! && a[1]! <= b[4]! && b[1]! <= a[4]! && a[2]! <= b[5]! && b[2]! <= a[5]!;
  };
  const pares: [number, number][] = [];
  if (na * nb <= 4096) {
    for (let i = 0; i < na; i++) for (let j = na; j < faces.length; j++) if (tocam(i, j)) pares.push([i, j]);
    return pares;
  }
  const origem = [Infinity, Infinity, Infinity], fim = [-Infinity, -Infinity, -Infinity];
  for (let j = na; j < faces.length; j++) {
    for (let k = 0; k < 3; k++) {
      origem[k] = Math.min(origem[k]!, caixas[j]![k]!);
      fim[k] = Math.max(fim[k]!, caixas[j]![k + 3]!);
    }
  }
  const lado = Math.max(1, Math.min(48, Math.ceil(Math.cbrt(nb))));
  const passo = [0, 1, 2].map((k) => Math.max((fim[k]! - origem[k]!) / lado, 1e-6));
  const faixa = (c: number[], k: number): [number, number] => [
    Math.max(0, Math.min(lado - 1, Math.floor((c[k]! - origem[k]!) / passo[k]!))),
    Math.max(0, Math.min(lado - 1, Math.floor((c[k + 3]! - origem[k]!) / passo[k]!))),
  ];
  const celulas: number[][] = Array.from({ length: lado * lado * lado }, () => []);
  const percorrer = (i: number, f: (cel: number) => void): void => {
    const [x0, x1] = faixa(caixas[i]!, 0), [y0, y1] = faixa(caixas[i]!, 1), [z0, z1] = faixa(caixas[i]!, 2);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) f((x * lado + y) * lado + z);
  };
  for (let j = na; j < faces.length; j++) percorrer(j, (cel) => celulas[cel]!.push(j));
  const visto = new Int32Array(faces.length).fill(-1);
  for (let i = 0; i < na; i++) {
    const c = caixas[i]!;
    if ([0, 1, 2].some((k) => c[k]! > fim[k]! || c[k + 3]! < origem[k]!)) continue;
    const achados: number[] = [];
    percorrer(i, (cel) => {
      for (const j of celulas[cel]!) {
        if (visto[j] === i) continue;
        visto[j] = i;
        if (tocam(i, j)) achados.push(j);
      }
    });
    achados.sort((x, y) => x - y);
    for (const j of achados) pares.push([i, j]);
  }
  return pares;
}

/** Registra o ponto na face: canto (nada a fazer), sobre uma aresta, ou no interior. */
function registrar(m: Marcas, faces: Face[], pontos: Pontos, i: number, id: number): void {
  const f = faces[i]!;
  if (id === f.v[0] || id === f.v[1] || id === f.v[2]) return;
  const p = pontos.p[id]!;
  for (let k = 0; k < 3; k++) {
    const u = f.v[k]!, w = f.v[(k + 1) % 3]!;
    const a = pontos.p[u]!, e = sub(pontos.p[w]!, a);
    const t = dot(sub(p, a), e) / dot(e, e);
    if (t <= 0 || t >= 1) continue;
    if (norma(sub(p, lerp(a, pontos.p[w]!, t))) > TOL) continue;
    const c = chave(u, w);
    const lista = m.arestas.get(c);
    if (!lista) m.arestas.set(c, [id]); else if (!lista.includes(id)) lista.push(id);
    return;
  }
  if (!m.dentro[i]!.includes(id)) m.dentro[i]!.push(id);
}

function juntar(m: Marcas, faces: Face[], pontos: Pontos, i: number, a: number, b: number): void {
  registrar(m, faces, pontos, i, a);
  registrar(m, faces, pontos, i, b);
  if (a === b) return;
  if (!m.segmentos[i]!.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) m.segmentos[i]!.push([a, b]);
}

/** Ponto da aresta `u–w` onde a distância (du, dw, de sinais opostos) se anula; igual para as duas faces vizinhas. */
function furo(pontos: Pontos, u: number, w: number, du: number, dw: number): number {
  const inverte = u > w;
  const a = inverte ? w : u, b = inverte ? u : w;
  const da = inverte ? dw : du, db = inverte ? du : dw;
  return pontos.id(lerp(pontos.p[a]!, pontos.p[b]!, da / (da - db)));
}

/** Pontos onde o contorno da face toca o plano (0 a 2 num triângulo não coplanar). */
function secao(pontos: Pontos, f: Face, d: number[]): number[] {
  const r: number[] = [];
  for (let k = 0; k < 3; k++) {
    const j = (k + 1) % 3;
    if (d[k] === 0) r.push(f.v[k]!);
    if (d[k]! * d[j]! < 0) r.push(furo(pontos, f.v[k]!, f.v[j]!, d[k]!, d[j]!));
  }
  return r;
}

function distancias(pontos: Pontos, f: Face, plano: Face): number[] {
  const o = pontos.p[plano.v[0]]!;
  return f.v.map((v) => {
    const d = dot(sub(pontos.p[v]!, o), plano.n);
    return Math.abs(d) <= TOL ? 0 : d;
  });
}

/** Faces no mesmo plano: recorta cada aresta de `j` pelo triângulo `i` e a marca em `i`. */
function marcarArestasPlanas(m: Marcas, faces: Face[], pontos: Pontos, i: number, j: number): void {
  const f = faces[i]!, g = faces[j]!;
  const bordas = [0, 1, 2].map((k) => {
    const o = pontos.p[f.v[k]!]!;
    const dentro = unitario(cross(f.n, sub(pontos.p[f.v[(k + 1) % 3]!]!, o)), [0, 0, 0]);
    return { o, dentro };
  });
  for (let k = 0; k < 3; k++) {
    let u = g.v[k]!, w = g.v[(k + 1) % 3]!;
    if (u > w) { const t = u; u = w; w = t; }
    const a = pontos.p[u]!, b = pontos.p[w]!;
    let t0 = 0, t1 = 1, fora = false;
    for (const { o, dentro } of bordas) {
      const sa = dot(sub(a, o), dentro), sb = dot(sub(b, o), dentro);
      if (sa < -TOL && sb < -TOL) { fora = true; break; }
      if (sa < -TOL && sb > TOL) t0 = Math.max(t0, sa / (sa - sb));
      else if (sb < -TOL && sa > TOL) t1 = Math.min(t1, sa / (sa - sb));
      else if (sa < -TOL) t0 = 1;
      else if (sb < -TOL) t1 = 0;
    }
    if (fora || t0 > t1) continue;
    const p = t0 === 0 ? u : pontos.id(lerp(a, b, t0));
    const q = t1 === 1 ? w : pontos.id(lerp(a, b, t1));
    // Os pontos ficam sobre a aresta de `j`: as duas faces precisam conhecê-los.
    registrar(m, faces, pontos, j, p);
    registrar(m, faces, pontos, j, q);
    juntar(m, faces, pontos, i, p, q);
  }
}

function encontrar(m: Marcas, faces: Face[], pontos: Pontos, i: number, j: number): void {
  const f = faces[i]!, g = faces[j]!;
  const df = distancias(pontos, f, g);
  if ((df[0]! > 0 && df[1]! > 0 && df[2]! > 0) || (df[0]! < 0 && df[1]! < 0 && df[2]! < 0)) return;
  const dg = distancias(pontos, g, f);
  if ((dg[0]! > 0 && dg[1]! > 0 && dg[2]! > 0) || (dg[0]! < 0 && dg[1]! < 0 && dg[2]! < 0)) return;
  if (df.every((d) => d === 0) || dg.every((d) => d === 0)) {
    m.planas[i]!.push(j);
    m.planas[j]!.push(i);
    m.houve = true;
    marcarArestasPlanas(m, faces, pontos, i, j);
    marcarArestasPlanas(m, faces, pontos, j, i);
    return;
  }
  const linha = cross(f.n, g.n);
  if (norma(linha) < 1e-12) return;
  const dir: V3 = unitario(linha, [0, 0, 0]);
  const sf = secao(pontos, f, df), sg = secao(pontos, g, dg);
  if (!sf.length || !sg.length) return;
  const extremos = (s: number[]): [number, number, number, number] => {
    let lo = s[0]!, hi = s[0]!;
    let tlo = dot(pontos.p[lo]!, dir), thi = tlo;
    for (const id of s) {
      const t = dot(pontos.p[id]!, dir);
      if (t < tlo) { tlo = t; lo = id; }
      if (t > thi) { thi = t; hi = id; }
    }
    return [lo, tlo, hi, thi];
  };
  const [flo, tflo, fhi, tfhi] = extremos(sf);
  const [glo, tglo, ghi, tghi] = extremos(sg);
  const [de, tde] = tflo >= tglo ? [flo, tflo] : [glo, tglo];
  const [fim, tate] = tfhi <= tghi ? [fhi, tfhi] : [ghi, tghi];
  let ate = fim;
  if (tate < tde - TOL) return;
  if (tate <= tde + TOL) ate = de;
  m.houve = true;
  juntar(m, faces, pontos, i, de, ate);
  juntar(m, faces, pontos, j, de, ate);
}

export function marcarEncontros(faces: Face[], na: number, pontos: Pontos): Marcas {
  const m: Marcas = {
    dentro: faces.map(() => []), segmentos: faces.map(() => []), planas: faces.map(() => []),
    arestas: new Map(), houve: false,
  };
  for (const [i, j] of paresProximos(faces, na, pontos)) encontrar(m, faces, pontos, i, j);
  return m;
}
