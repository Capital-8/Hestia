/* Subtração de sólidos, etapa 4: fecha juntas, tira triângulos sem área e une o que está no mesmo plano. */
import { TOL, altura, campo, chaveDir, cross, dot, lerp, norma, sub, unitario } from './solidoBase.ts';
import type { Face, Pontos, Solido, V3 } from './solidoBase.ts';

export interface Tri extends Face {
  vivo: boolean;
}

const IGUAL = 1e-6;
const mesmaNormal = (a: V3, b: V3): boolean =>
  Math.abs(a[0] - b[0]) <= IGUAL && Math.abs(a[1] - b[1]) <= IGUAL && Math.abs(a[2] - b[2]) <= IGUAL;

/** Canto (0..2) do ponto `v` no triângulo, ou -1. */
const canto = (t: Tri, v: number): number => (t.v[0] === v ? 0 : t.v[1] === v ? 1 : t.v[2] === v ? 2 : -1);

/** Remove faces em par (mesmos pontos, sentidos opostos) e repetidas. */
export function semDuplas(tris: Tri[]): void {
  const vistas = new Map<string, number[]>();
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    const [a, b, c] = t.v;
    if (a === b || b === c || c === a) { t.vivo = false; continue; }
    const ordenados = [a, b, c].sort((x, y) => x - y).join(',');
    const lista = vistas.get(ordenados);
    if (!lista) { vistas.set(ordenados, [i]); continue; }
    const par = lista.find((j) => tris[j]!.vivo);
    if (par === undefined) { lista.push(i); continue; }
    const u = tris[par]!;
    const k = canto(u, a);
    if (u.v[(k + 1) % 3] === b) t.vivo = false;
    else { t.vivo = false; u.vivo = false; }
  }
}

/** Divide o triângulo `i` na aresta `k` pelo ponto `p`, interpolando as normais. */
function partir(tris: Tri[], i: number, k: number, p: number, pontos: Pontos): void {
  const t = tris[i]!;
  const j = (k + 1) % 3, o = (k + 2) % 3;
  const a = t.v[k]!, b = t.v[j]!, c = t.v[o]!;
  const na = t.cn[k]!, nb = t.cn[j]!, nc = t.cn[o]!;
  const pa = pontos.p[a]!, e = sub(pontos.p[b]!, pa);
  const f = dot(sub(pontos.p[p]!, pa), e) / dot(e, e);
  const np = unitario(lerp(na, nb, f), t.n);
  tris[i] = { v: [a, p, c], n: t.n, cn: [na, np, nc], vivo: true };
  tris.push({ v: [p, b, c], n: t.n, cn: [np, nb, nc], vivo: true });
}

/** Junções em T: divide arestas sem par nos pontos soltos que caem sobre elas. */
export function fecharJuntas(tris: Tri[], pontos: Pontos): void {
  const teto = 4 * tris.length + 1024;
  for (let volta = 0; volta < 32 && tris.length < teto; volta++) {
    const saldo = new Map<number, number>();
    for (const t of tris) {
      if (!t.vivo) continue;
      for (let k = 0; k < 3; k++) {
        const a = t.v[k]!, b = t.v[(k + 1) % 3]!;
        saldo.set(chaveDir(a, b), (saldo.get(chaveDir(a, b)) ?? 0) + 1);
      }
    }
    const aberta = (a: number, b: number): boolean => (saldo.get(chaveDir(a, b)) ?? 0) > (saldo.get(chaveDir(b, a)) ?? 0);
    const soltos = new Set<number>();
    const abertas: [number, number][] = [];
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]!;
      if (!t.vivo) continue;
      for (let k = 0; k < 3; k++) {
        if (!aberta(t.v[k]!, t.v[(k + 1) % 3]!)) continue;
        abertas.push([i, k]);
        soltos.add(t.v[k]!);
        soltos.add(t.v[(k + 1) % 3]!);
      }
    }
    if (!abertas.length) return;
    const lista = [...soltos].sort((x, y) => pontos.p[x]![0] - pontos.p[y]![0] || x - y);
    const xs = lista.map((v) => pontos.p[v]![0]);
    const mexidos = new Set<number>();
    for (const [i, k] of abertas) {
      if (mexidos.has(i)) continue;
      const t = tris[i]!;
      const a = pontos.p[t.v[k]!]!, b = pontos.p[t.v[(k + 1) % 3]!]!;
      const e = sub(b, a);
      const q = dot(e, e);
      const x0 = Math.min(a[0], b[0]) - 5 * TOL, x1 = Math.max(a[0], b[0]) + 5 * TOL;
      let lo = 0, hi = xs.length;
      while (lo < hi) { const meio = (lo + hi) >> 1; if (xs[meio]! < x0) lo = meio + 1; else hi = meio; }
      for (let s = lo; s < lista.length && xs[s]! <= x1; s++) {
        const p = lista[s]!;
        if (canto(t, p) >= 0) continue;
        const f = dot(sub(pontos.p[p]!, a), e) / q;
        // Longe das pontas: um ponto colado a uma delas faria a divisão ir e voltar.
        const folga = 5 * TOL / Math.sqrt(q);
        if (!(f > folga && f < 1 - folga) || norma(sub(pontos.p[p]!, lerp(a, b, f))) > 5 * TOL) continue;
        partir(tris, i, k, p, pontos);
        mexidos.add(i);
        break;
      }
    }
    if (!mexidos.size) return;
  }
}

/** Abaixo desta altura (m) a face de entrada não tem plano confiável. */
const ALTURA_MINIMA = 1e-9;

/**
 * Faces de entrada sem altura: retirá-las puramente abriria a malha, então passam pelo mesmo acerto da saída.
 */
export function sanear(s: Solido, pontos: Pontos): void {
  const tris: Tri[] = s.faces.map((f) => ({ ...f, vivo: true }));
  semAgulhas(tris, pontos, ALTURA_MINIMA);
  s.faces = tris
    .filter((t) => t.vivo && altura(pontos.p[t.v[0]]!, pontos.p[t.v[1]]!, pontos.p[t.v[2]]!) > ALTURA_MINIMA)
    .map(({ v, n, cn }) => ({ v, n, cn }));
}

/** Lado maior de um triângulo sem altura (`[comprimento, canto inicial]`), ou `null` se ele tem área. */
function agulha(t: Tri, pontos: Pontos, limiar: number): [number, number] | null {
  const p = [pontos.p[t.v[0]]!, pontos.p[t.v[1]]!, pontos.p[t.v[2]]!] as const;
  if (altura(p[0], p[1], p[2]) > limiar) return null;
  let k = 0;
  let maior = -1;
  for (let s = 0; s < 3; s++) {
    const l = norma(sub(p[(s + 1) % 3]!, p[s]!));
    if (l > maior) { maior = l; k = s; }
  }
  return [maior, k];
}

/**
 * Triângulos sem altura saem; o vizinho do lado maior é dividido no ponto do meio. A agulha de lado mais comprido
 * vai primeiro: assim as que nascem da divisão são sempre menores e o processo termina.
 */
export function semAgulhas(tris: Tri[], pontos: Pontos, limiar = TOL): void {
  const porAresta = new Map<number, number[]>();
  const pendentes: { i: number; lado: number }[] = [];
  const anotar = (i: number): void => {
    const t = tris[i]!;
    for (let k = 0; k < 3; k++) {
      const c = chaveDir(t.v[k]!, t.v[(k + 1) % 3]!);
      const l = porAresta.get(c);
      if (l) l.push(i); else porAresta.set(c, [i]);
    }
    const a = agulha(t, pontos, limiar);
    if (a) pendentes.push({ i, lado: a[0] });
  };
  for (let i = 0; i < tris.length; i++) if (tris[i]!.vivo) anotar(i);
  let limite = 4 * tris.length + 64;
  while (pendentes.length && limite > 0) {
    let q = 0;
    for (let s = 1; s < pendentes.length; s++) if (pendentes[s]!.lado > pendentes[q]!.lado) q = s;
    const { i } = pendentes.splice(q, 1)[0]!;
    const t = tris[i]!;
    const info = t.vivo ? agulha(t, pontos, limiar) : null;
    if (!info) continue;
    const k = info[1];
    const a = t.v[k]!, b = t.v[(k + 1) % 3]!, meio = t.v[(k + 2) % 3]!;
    t.vivo = false;
    const j = (porAresta.get(chaveDir(b, a)) ?? []).find((x) => tris[x]!.vivo && canto(tris[x]!, b) >= 0
      && tris[x]!.v[(canto(tris[x]!, b) + 1) % 3] === a);
    if (j === undefined) continue;
    // Vizinho com os mesmos três pontos: é a outra face de uma dobra sem espessura, e sai junto.
    if (canto(tris[j]!, meio) >= 0) { tris[j]!.vivo = false; continue; }
    limite--;
    partir(tris, j, canto(tris[j]!, b), meio, pontos);
    anotar(j);
    anotar(tris.length - 1);
  }
}

const noPlano = (pontos: Pontos, t: Tri, u: Tri): boolean =>
  dot(t.n, u.n) > 1 - 1e-10 && u.v.every((v) => Math.abs(dot(sub(pontos.p[v]!, pontos.p[t.v[0]]!), t.n)) <= TOL);

const forma = (a: V3, b: V3, c: V3): number => {
  const m = Math.max(dot(sub(b, a), sub(b, a)), dot(sub(c, b), sub(c, b)), dot(sub(a, c), sub(a, c)));
  return m > 0 ? norma(cross(sub(b, a), sub(c, a))) / m : 0;
};

/**
 * Tenta recolher o ponto `v` sobre um vizinho `u`, sem mudar a superfície nem o campo de normais.
 * Vale para ponto no meio de um plano ou no meio de uma quina reta.
 */
function recolher(tris: Tri[], estrela: number[][], v: number, pontos: Pontos, sujo: Uint8Array): boolean {
  const volta = estrela[v]!.filter((i) => tris[i]!.vivo && canto(tris[i]!, v) >= 0);
  estrela[v] = volta;
  if (volta.length < 3) return false;
  // Só há o que recolher se as faces em volta ficam em no máximo dois planos.
  const planos: Tri[] = [];
  const plano = new Map<number, number>();
  for (const i of volta) {
    const t = tris[i]!;
    let k = planos.findIndex((r) => noPlano(pontos, r, t));
    if (k < 0) { k = planos.length; planos.push(t); }
    if (k > 1) return false;
    plano.set(i, k);
  }
  const grau = new Map<number, number>();
  for (const i of volta) for (const w of tris[i]!.v) if (w !== v) grau.set(w, (grau.get(w) ?? 0) + 1);
  for (const n of grau.values()) if (n !== 2) return false;

  const area = (a: V3, b: V3, c: V3): number => norma(cross(sub(b, a), sub(c, a)));
  const antes = [0, 0];
  for (const i of volta) {
    const t = tris[i]!;
    antes[plano.get(i)!]! += area(pontos.p[t.v[0]]!, pontos.p[t.v[1]]!, pontos.p[t.v[2]]!);
  }

  let melhor: { u: number; nota: number; novos: [number, Tri][]; saem: number[] } | null = null;
  for (const u of [...grau.keys()].sort((a, b) => a - b)) {
    const saem = volta.filter((i) => canto(tris[i]!, u) >= 0);
    if (saem.length !== 2) continue;
    const terceiros = saem.map((i) => tris[i]!.v.find((w) => w !== u && w !== v)!);
    const vizinhosU = new Set<number>();
    for (const i of estrela[u]!) if (tris[i]!.vivo && canto(tris[i]!, u) >= 0) for (const w of tris[i]!.v) vizinhosU.add(w);
    let comuns = 0;
    for (const w of grau.keys()) if (w !== u && vizinhosU.has(w)) comuns++;
    if (comuns !== 2 || terceiros[0] === terceiros[1]) continue;

    const novos: [number, Tri][] = [];
    const depois = [0, 0];
    let nota = Infinity, ok = true;
    for (const i of volta) {
      if (saem.includes(i)) continue;
      const t = tris[i]!;
      const k = canto(t, v);
      const par = saem.find((s) => {
        const r = tris[s]!;
        if (plano.get(s) !== plano.get(i) || !mesmaNormal(r.cn[canto(r, v)]!, t.cn[k]!)) return false;
        const q = [pontos.p[t.v[0]]!, pontos.p[t.v[1]]!, pontos.p[t.v[2]]!] as const;
        return mesmaNormal(campo(q[0], q[1], q[2], t.cn, pontos.p[u]!), r.cn[canto(r, u)]!);
      });
      if (par === undefined) { ok = false; break; }
      const nv: [number, number, number] = [t.v[0], t.v[1], t.v[2]];
      const cn: [V3, V3, V3] = [t.cn[0], t.cn[1], t.cn[2]];
      nv[k] = u;
      cn[k] = tris[par]!.cn[canto(tris[par]!, u)]!;
      const a = pontos.p[nv[0]]!, b = pontos.p[nv[1]]!, c = pontos.p[nv[2]]!;
      const ref = planos[plano.get(i)!]!;
      if (Math.abs(dot(sub(pontos.p[u]!, pontos.p[ref.v[0]]!), ref.n)) > TOL || altura(a, b, c) <= TOL
        || dot(cross(sub(b, a), sub(c, a)), t.n) <= 0) { ok = false; break; }
      depois[plano.get(i)!]! += area(a, b, c);
      nota = Math.min(nota, forma(a, b, c));
      novos.push([i, { v: nv, n: t.n, cn, vivo: true }]);
    }
    // Cada face que sai precisa ter quem herde o seu plano e a sua normal.
    ok = ok && saem.every((s) => novos.some(([i, t]) => {
      const r = tris[s]!;
      return plano.get(i) === plano.get(s) && mesmaNormal(tris[i]!.cn[canto(tris[i]!, v)]!, r.cn[canto(r, v)]!)
        && mesmaNormal(t.cn[canto(t, u)]!, r.cn[canto(r, u)]!);
    }));
    ok = ok && [0, 1].every((k) => Math.abs(depois[k]! - antes[k]!) <= 1e-9 + 1e-9 * antes[k]!);
    if (ok && (!melhor || nota > melhor.nota * 1.000001)) melhor = { u, nota, novos, saem };
  }
  if (!melhor) return false;
  for (const i of volta) for (const w of tris[i]!.v) sujo[w] = 1;
  for (const i of melhor.saem) tris[i]!.vivo = false;
  for (const [i, t] of melhor.novos) {
    tris[i] = t;
    estrela[melhor.u]!.push(i);
  }
  estrela[v] = [];
  return true;
}

export function unirPlanos(tris: Tri[], pontos: Pontos): void {
  const estrela: number[][] = pontos.p.map(() => []);
  for (let i = 0; i < tris.length; i++) if (tris[i]!.vivo) for (const v of tris[i]!.v) estrela[v]!.push(i);
  // Da segunda volta em diante, só os pontos cuja vizinhança mudou.
  const sujo = new Uint8Array(estrela.length).fill(1);
  for (let volta = 0; volta < 6; volta++) {
    let mudou = false;
    for (let v = 0; v < estrela.length; v++) {
      if (!sujo[v]) continue;
      sujo[v] = 0;
      if (estrela[v]!.length && recolher(tris, estrela, v, pontos, sujo)) mudou = true;
    }
    if (!mudou) return;
  }
}

/** Troca diagonais dentro de regiões planas de normal única para evitar lascas. */
export function melhorarForma(tris: Tri[], pontos: Pontos): void {
  for (let volta = 0; volta < 3; volta++) {
    const dono = new Map<number, number>();
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]!;
      if (t.vivo) for (let k = 0; k < 3; k++) dono.set(chaveDir(t.v[k]!, t.v[(k + 1) % 3]!), i);
    }
    const mexidos = new Set<number>();
    let mudou = false;
    for (let i = 0; i < tris.length; i++) {
      for (let k = 0; k < 3; k++) {
        const t = tris[i]!;
        if (!t.vivo || mexidos.has(i)) break;
        const a = t.v[k]!, b = t.v[(k + 1) % 3]!, c = t.v[(k + 2) % 3]!;
        const j = dono.get(chaveDir(b, a));
        if (j === undefined || mexidos.has(j) || !tris[j]!.vivo) continue;
        const r = tris[j]!;
        const o = r.v.find((w) => w !== a && w !== b)!;
        const n = t.cn[0];
        if (o === c || dono.has(chaveDir(c, o)) || dono.has(chaveDir(o, c))) continue;
        if (![...t.cn, ...r.cn].every((m) => mesmaNormal(m, n)) || !noPlano(pontos, t, r)) continue;
        const pa = pontos.p[a]!, pb = pontos.p[b]!, pc = pontos.p[c]!, po = pontos.p[o]!;
        if (dot(cross(sub(pa, pc), sub(po, pc)), t.n) <= 0 || dot(cross(sub(pb, po), sub(pc, po)), t.n) <= 0) continue;
        const antes = Math.min(forma(pa, pb, pc), forma(pb, pa, po));
        const depois = Math.min(forma(pc, pa, po), forma(po, pb, pc));
        if (!(depois > antes * 1.01 + 1e-12) || altura(pc, pa, po) <= TOL || altura(po, pb, pc) <= TOL) continue;
        tris[i] = { v: [c, a, o], n: t.n, cn: [n, n, n], vivo: true };
        tris[j] = { v: [o, b, c], n: t.n, cn: [n, n, n], vivo: true };
        dono.set(chaveDir(c, o), j);
        dono.set(chaveDir(o, c), i);
        mexidos.add(i);
        mexidos.add(j);
        mudou = true;
      }
    }
    if (!mudou) return;
  }
}
