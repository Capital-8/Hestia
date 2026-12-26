import type { FioCurva, OpcoesCurvas, Ponto2, RetanguloCurva, SentidoPino } from './quadroFiacaoCurvas.ts';

/*
 * Geometria plana (x, z em mm) do traçado dos condutores (`quadroFiacaoCurvas.ts`): pinos nos terminais, vértices,
 * arcos, amostragem e menor caminho em esquadro.
 */

/** Trecho reto na ponta, antes de qualquer curva (ponteira e número). */
export const RETO_NA_PONTA_MM = 1.5;

const PASSO_AMOSTRA_MM = 3;

/**
 * Posições ordenadas o mais perto possível das desejadas, com pelo menos `vaos[i]` entre os vizinhos `i` e `i + 1`
 * (regressão isotônica: blocos vizinhos que se atropelam viram um só, centrado na média).
 */
export function espalhar(desejados: readonly number[], vaos: readonly number[]): number[] {
  const desloc: number[] = [0];
  for (let i = 1; i < desejados.length; i++) desloc.push(desloc[i - 1]! + vaos[i - 1]!);
  const blocos: Array<{ soma: number; n: number }> = [];
  desejados.forEach((d, i) => {
    let bloco = { soma: d - desloc[i]!, n: 1 };
    for (;;) {
      const ant = blocos[blocos.length - 1];
      if (!ant || ant.soma / ant.n <= bloco.soma / bloco.n + 1e-9) break;
      blocos.pop();
      bloco = { soma: ant.soma + bloco.soma, n: ant.n + bloco.n };
    }
    blocos.push(bloco);
  });
  const out: number[] = [];
  for (const b of blocos) for (let i = 0; i < b.n; i++) out.push(b.soma / b.n + desloc[out.length]!);
  return out;
}

export const vertical = (s: SentidoPino): boolean => s === 'cima' || s === 'baixo';

/** Posição de cada pino: no centro do terminal quando está só; repartida na largura dele quando há vizinhos. */
export function pinosDosTerminais(fios: readonly FioCurva[]): Map<string, { a: Ponto2; b: Ponto2; aLivre: boolean; bLivre: boolean }> {
  interface Uso { fio: FioCurva; ponta: 'a' | 'b'; chave: string; outro: number }
  const usos = new Map<string, Uso[]>();
  for (const fio of fios) {
    for (const ponta of ['a', 'b'] as const) {
      const p = fio[ponta];
      const q = fio[ponta === 'a' ? 'b' : 'a'];
      const lista = usos.get(p.terminal) ?? [];
      lista.push({ fio, ponta, chave: ponta === 'a' && fio.tronco !== undefined ? `t:${fio.tronco}` : `${fio.id}:${ponta}`, outro: vertical(p.sentido) ? q.x : q.z });
      usos.set(p.terminal, lista);
    }
  }
  const out = new Map<string, { a: Ponto2; b: Ponto2; aLivre: boolean; bLivre: boolean }>();
  for (const lista of usos.values()) {
    const medias = new Map<string, { soma: number; n: number }>();
    for (const u of lista) {
      const m = medias.get(u.chave) ?? { soma: 0, n: 0 };
      m.soma += u.outro;
      m.n += 1;
      medias.set(u.chave, m);
    }
    const chaves = [...medias.keys()].sort((p, q) => medias.get(p)!.soma / medias.get(p)!.n - medias.get(q)!.soma / medias.get(q)!.n || p.localeCompare(q));
    for (const u of lista) {
      const p = u.fio[u.ponta];
      const passo = Math.min(4.5, (2 * p.meiaJanela) / chaves.length);
      const d = (chaves.indexOf(u.chave) - (chaves.length - 1) / 2) * passo;
      const reg = out.get(u.fio.id) ?? { a: [0, 0] as Ponto2, b: [0, 0] as Ponto2, aLivre: false, bLivre: false };
      reg[u.ponta] = vertical(p.sentido) ? [p.x + d, p.z] : [p.x, p.z + d];
      reg[u.ponta === 'a' ? 'aLivre' : 'bLivre'] = chaves.length === 1;
      out.set(u.fio.id, reg);
    }
  }
  return out;
}

export const inflar = (r: RetanguloCurva, m: number): RetanguloCurva => ({ x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m });

export const dentro = (r: RetanguloCurva, x: number, z: number): boolean => x > r.x0 + 1e-6 && x < r.x1 - 1e-6 && z > r.z0 + 1e-6 && z < r.z1 - 1e-6;

/** O segmento passa pelo interior do retângulo (encostar na borda é permitido). */
function corta(a: Ponto2, b: Ponto2, r: RetanguloCurva): boolean {
  if (Math.min(a[0], b[0]) >= r.x1 - 1e-6 || Math.max(a[0], b[0]) <= r.x0 + 1e-6 || Math.min(a[1], b[1]) >= r.z1 - 1e-6 || Math.max(a[1], b[1]) <= r.z0 + 1e-6) return false;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  if (Math.abs(dx) > 1e-12) {
    const u = (r.x0 + 1e-6 - a[0]) / dx;
    const v = (r.x1 - 1e-6 - a[0]) / dx;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  if (Math.abs(dz) > 1e-12) {
    const u = (r.z0 + 1e-6 - a[1]) / dz;
    const v = (r.z1 - 1e-6 - a[1]) / dz;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t1 - t0 > 1e-9;
}

export const livre = (a: Ponto2, b: Ponto2, blocos: readonly RetanguloCurva[]): boolean => {
  for (const r of blocos) if (corta(a, b, r)) return false;
  return true;
};

export const dist = (a: Ponto2, b: Ponto2): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Ângulo de desvio no vértice `b` (0 = segue reto), com o sinal do lado da curva. */
function desvio(a: Ponto2, b: Ponto2, c: Ponto2): number {
  const ux = b[0] - a[0];
  const uz = b[1] - a[1];
  const vx = c[0] - b[0];
  const vz = c[1] - b[1];
  return Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
}

/**
 * Tira vértices sem curva e, onde o degrau é curto demais para dois arcos, troca-o por uma diagonal suave (é o único
 * caso de diagonal: acomodar uma mudança pequena de posição).
 */
export function ajustar(vertices: readonly Ponto2[], raio: number, blocos: readonly RetanguloCurva[]): Ponto2[] {
  const v: Ponto2[] = [];
  for (const p of vertices) if (v.length === 0 || dist(p, v[v.length - 1]!) > 0.05) v.push([p[0], p[1]]);
  const limpar = (): void => {
    for (let i = v.length - 2; i >= 1; i--) {
      if (dist(v[i - 1]!, v[i]!) < 0.05 || Math.abs(desvio(v[i - 1]!, v[i]!, v[i + 1]!)) < 0.02) v.splice(i, 1);
    }
  };
  limpar();
  for (let i = 1; i + 2 < v.length; i++) {
    const g = desvio(v[i - 1]!, v[i]!, v[i + 1]!);
    const h = desvio(v[i]!, v[i + 1]!, v[i + 2]!);
    const l = dist(v[i]!, v[i + 1]!);
    if (Math.sign(g) === Math.sign(h) || l >= raio * (Math.tan(Math.abs(g) / 2) + Math.tan(Math.abs(h) / 2)) + 0.5) continue;
    const la = dist(v[i - 1]!, v[i]!);
    const lb = dist(v[i + 1]!, v[i + 2]!);
    // O que os cantos vizinhos já pedem dos trechos ao lado.
    const antes = i === 1 ? RETO_NA_PONTA_MM : raio * Math.tan(Math.min(2, Math.abs(desvio(v[i - 2]!, v[i - 1]!, v[i]!))) / 2);
    const depois = i + 3 === v.length ? RETO_NA_PONTA_MM : raio * Math.tan(Math.min(2, Math.abs(desvio(v[i + 1]!, v[i + 2]!, v[i + 3]!))) / 2);
    let melhor: [Ponto2, Ponto2] | null = null;
    let maior = 0;
    // Quanto a diagonal avança em cada trecho vizinho, o mais curto que já dê o raio.
    for (let k = 0; k < 64; k++) {
      const ea = (Math.max(0, la - antes) * (k >> 3)) / 8;
      const eb = (Math.max(0, lb - depois) * (k & 7)) / 8;
      const a: Ponto2 = [v[i]![0] - ((v[i]![0] - v[i - 1]![0]) * ea) / la, v[i]![1] - ((v[i]![1] - v[i - 1]![1]) * ea) / la];
      const b: Ponto2 = [v[i + 1]![0] + ((v[i + 2]![0] - v[i + 1]![0]) * eb) / lb, v[i + 1]![1] + ((v[i + 2]![1] - v[i + 1]![1]) * eb) / lb];
      const ta = Math.tan(Math.abs(desvio(v[i - 1]!, a, b)) / 2);
      const tb = Math.tan(Math.abs(desvio(a, b, v[i + 2]!)) / 2);
      // Maior raio que cabe com esta diagonal; acima do mínimo não ganha nada em alongá-la.
      const r = Math.min(raio * 1.3, (la - ea - antes) / Math.max(1e-6, ta), (lb - eb - depois) / Math.max(1e-6, tb), dist(a, b) / Math.max(1e-6, ta + tb));
      const nota = r - (ea + eb) * 0.002;
      if (nota > maior && livre(a, b, blocos)) { maior = nota; melhor = [a, b]; }
    }
    if (melhor) {
      v[i] = melhor[0];
      v[i + 1] = melhor[1];
    }
  }
  limpar();
  return v;
}

/**
 * Duas saídas em pé, frente a frente e quase alinhadas: em vez de dois cotovelos quase encostados, uma diagonal suave
 * entre elas, com o maior raio que couber. `null` quando o desenho não é esse caso.
 */
export function acomodacao(v: readonly Ponto2[], raio: number, blocos: readonly RetanguloCurva[]): Ponto2[] | null {
  if (v.length !== 4) return null;
  const [p, a, b, q] = v as [Ponto2, Ponto2, Ponto2, Ponto2];
  const w = Math.abs(q[0] - p[0]);
  const h = q[1] - p[1];
  if (Math.abs(a[0] - p[0]) > 1e-6 || Math.abs(b[0] - q[0]) > 1e-6 || Math.abs(a[1] - b[1]) > 1e-6) return null;
  if ((a[1] - p[1]) * h <= 0 || (q[1] - b[1]) * h <= 0 || w >= raio * 4) return null;
  if (w < 0.05) return [p, q];
  const s = Math.sign(h);
  const meia = Math.abs(h) / 2;
  let melhor: Ponto2[] | null = null;
  let maior = 0;
  for (let k = 0; k <= 12; k++) {
    // Meia altura da diagonal.
    const e = (meia * k) / 12;
    const tangente = Math.tan(Math.atan2(w, 2 * e) / 2);
    const ponta = meia - e - 0.5;
    const r = Math.min(ponta / tangente, Math.hypot(w, 2 * e) / 2 / tangente);
    if (r <= maior) continue;
    // A diagonal fica na altura da raia pedida, tanto quanto as pontas deixam.
    const folga = meia - e - Math.min(raio, r) * tangente - 0.5;
    const centro = Math.min(folga, Math.max(-folga, a[1] - (p[1] + q[1]) / 2));
    const zm = (p[1] + q[1]) / 2 + Math.max(0, folga) * Math.sign(centro) * (folga > 0 ? Math.min(1, Math.abs(centro) / folga) : 0);
    const c: Ponto2 = [p[0], zm - s * e];
    const d: Ponto2 = [q[0], zm + s * e];
    if (!livre(c, d, blocos)) continue;
    maior = r;
    melhor = [p, c, d, q];
  }
  return melhor;
}

/**
 * Troca cada canto por um arco tangente, do raio preferido onde couber. Onde dois cantos disputam o mesmo trecho, ele é
 * repartido na proporção dos raios; arco que entraria num módulo encolhe.
 */
export function arredondar(v: readonly Ponto2[], raioMinimo: number, preferidos: (p: Ponto2) => number, proibidos: readonly RetanguloCurva[]): { pontos: Ponto2[]; raio: number } {
  const n = v.length;
  const ang = v.map((_, i) => (i === 0 || i === n - 1 ? 0 : desvio(v[i - 1]!, v[i]!, v[i + 1]!)));
  const tan = ang.map((x) => Math.tan(Math.min(Math.abs(x), 2.6) / 2));
  const quero = v.map((p, i) => (i === 0 || i === n - 1 ? 0 : Math.max(raioMinimo, preferidos(p)) * tan[i]!));
  const t = [...quero];
  for (let i = 0; i + 1 < n; i++) {
    const comprimento = dist(v[i]!, v[i + 1]!);
    const cabe = Math.max(0, comprimento - (i === 0 || i + 2 === n ? Math.min(RETO_NA_PONTA_MM, comprimento * 0.15) : 0));
    const soma = quero[i]! + quero[i + 1]!;
    if (soma <= cabe) continue;
    for (const [j, outro] of [[i, i + 1], [i + 1, i]] as const) t[j] = Math.min(t[j]!, Math.max(cabe - quero[outro]!, (cabe * quero[j]!) / soma));
  }
  const pontos: Ponto2[] = [v[0]!];
  let menor = Infinity;
  for (let i = 1; i < n - 1; i++) {
    const p = v[i]!;
    const la = dist(v[i - 1]!, p);
    const ux = (p[0] - v[i - 1]![0]) / la;
    const uz = (p[1] - v[i - 1]![1]) / la;
    const k = tan[i]!;
    if (k < 1e-6 || t[i]! < 0.05) { pontos.push(p); menor = Math.min(menor, k < 1e-6 ? menor : 0); continue; }
    let raio = t[i]! / k;
    let arco: Ponto2[] = [];
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const ti = raio * k;
      const lado = Math.sign(ang[i]!);
      const sx = p[0] - ux * ti;
      const sz = p[1] - uz * ti;
      const cx = sx - uz * raio * lado;
      const cz = sz + ux * raio * lado;
      const passos = Math.max(2, Math.ceil(Math.max(Math.abs(ang[i]!) / 0.22, (Math.abs(ang[i]!) * raio) / (PASSO_AMOSTRA_MM * 1.6))));
      arco = [];
      let cabe = true;
      for (let s = 0; s <= passos; s++) {
        const a = (ang[i]! * s) / passos;
        const rx = sx - cx;
        const rz = sz - cz;
        const q: Ponto2 = [cx + rx * Math.cos(a) - rz * Math.sin(a), cz + rx * Math.sin(a) + rz * Math.cos(a)];
        if (proibidos.some((r) => dentro(r, q[0], q[1]))) cabe = false;
        arco.push(q);
      }
      if (cabe || raio <= raioMinimo + 1e-6) break;
      raio = Math.max(raioMinimo, raio * 0.7);
    }
    menor = Math.min(menor, raio);
    for (const q of arco) if (dist(q, pontos[pontos.length - 1]!) > 0.05) pontos.push(q);
  }
  if (dist(v[n - 1]!, pontos[pontos.length - 1]!) > 0.05) pontos.push(v[n - 1]!);
  return { pontos, raio: Number.isFinite(menor) ? menor : 0 };
}

export function comprimentoDe(p: readonly Ponto2[]): number {
  let s = 0;
  for (let i = 0; i + 1 < p.length; i++) s += dist(p[i]!, p[i + 1]!);
  return s;
}

/** Amostra a linha em passos curtos: posição e direção, quatro números por amostra. */
export function amostrar(p: readonly Ponto2[], passo = PASSO_AMOSTRA_MM): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    const d = dist(a, b);
    if (d < 1e-6) continue;
    const tx = (b[0] - a[0]) / d;
    const tz = (b[1] - a[1]) / d;
    const n = Math.max(1, Math.ceil(d / passo));
    for (let s = 0; s < n; s++) out.push(a[0] + tx * ((s + 0.5) * d) / n, a[1] + tz * ((s + 0.5) * d) / n, tx, tz);
  }
  return out;
}

/** Menor caminho em ângulo reto entre dois bornes contornando as fileiras (grade das bordas e Dijkstra). */
export function menorEmEsquadro(a: Ponto2, b: Ponto2, fileiras: readonly RetanguloCurva[], o: Pick<OpcoesCurvas, 'xMin' | 'xMax' | 'zMin' | 'zMax'>): number {
  const blocos = fileiras.map((r) => inflar(r, 4));
  const sair = (p: Ponto2): { p: Ponto2; andou: number } => {
    const r = blocos.find((q) => dentro(q, p[0], p[1]));
    if (!r) return { p, andou: 0 };
    const z = r.z1 - p[1] < p[1] - r.z0 ? r.z1 : r.z0;
    return { p: [p[0], z], andou: Math.abs(z - p[1]) };
  };
  const de = sair(a);
  const para = sair(b);
  const unicos = (v: number[]): number[] => [...new Set(v.map((n) => Math.round(n * 100) / 100))].sort((m, n) => m - n);
  const xs = unicos([de.p[0], para.p[0], ...blocos.flatMap((r) => [r.x0, r.x1])]);
  const zs = unicos([de.p[1], para.p[1], ...blocos.flatMap((r) => [r.z0, r.z1])]);
  const nx = xs.length;
  const no = (p: Ponto2): number => zs.indexOf(Math.round(p[1] * 100) / 100) * nx + xs.indexOf(Math.round(p[0] * 100) / 100);
  const fim = no(para.p);
  const custo = new Float64Array(nx * zs.length).fill(Infinity);
  const feito = new Uint8Array(custo.length);
  custo[no(de.p)] = 0;
  for (;;) {
    let u = -1;
    let menor = Infinity;
    for (let i = 0; i < custo.length; i++) if (!feito[i] && custo[i]! < menor) { menor = custo[i]!; u = i; }
    if (u < 0 || u === fim) break;
    feito[u] = 1;
    const i = u % nx;
    const k = (u - i) / nx;
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const j = i + di;
      const l = k + dk;
      if (j < 0 || l < 0 || j >= nx || l >= zs.length) continue;
      const mx = (xs[i]! + xs[j]!) / 2;
      const mz = (zs[k]! + zs[l]!) / 2;
      if (mx < o.xMin || mx > o.xMax || blocos.some((r) => dentro(r, mx, mz))) continue;
      const q = menor + Math.abs(xs[j]! - xs[i]!) + Math.abs(zs[l]! - zs[k]!);
      if (q < custo[l * nx + j]!) custo[l * nx + j] = q;
    }
  }
  const total = custo[fim]!;
  return Number.isFinite(total) ? total + de.andou + para.andou : dist(a, b);
}
