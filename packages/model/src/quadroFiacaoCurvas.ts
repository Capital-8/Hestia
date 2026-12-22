/*
 * Traçado dos condutores do quadro visto de frente (ficha quadro-medidas-rotas), como num quadro montado por
 * eletricista: cada fio sai reto do borne para o vão horizontal ao lado da fileira, anda em feixe paralelo por ele,
 * muda de fileira pelas laterais e desce ou sobe reto até o outro borne, com curvas em arco de raio proporcional à
 * bitola. Diagonal só quando as duas saídas ficam quase alinhadas. A ordem dentro de cada feixe é a que menos cruza.
 * Só cálculo plano (x, z em mm), puro e determinístico.
 */

export interface RetanguloCurva {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Sentido em que o condutor deixa o terminal. */
export type SentidoPino = 'cima' | 'baixo' | 'esquerda' | 'direita';

export interface PontaCurva {
  /** Identidade do terminal: dois fios no mesmo terminal recebem pinos vizinhos. */
  terminal: string;
  x: number;
  z: number;
  sentido: SentidoPino;
  /** Quanto o pino pode se afastar do centro do terminal. */
  meiaJanela: number;
}

export interface FioCurva {
  id: string;
  a: PontaCurva;
  b: PontaCurva;
  diametro: number;
  ordem?: number;
  /** Fios do mesmo tronco (pente) saem juntos do terminal `a`: é o mesmo condutor físico. */
  tronco?: string;
  /** Corredor lateral fixado pela pessoa. */
  lado?: 'esquerda' | 'direita';
}

export interface OpcoesCurvas {
  /** Limites internos úteis. */
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** Módulos já com a margem de afastamento: nenhum condutor passa por dentro. */
  modulos: readonly RetanguloCurva[];
  /** Barras: dá para cruzar pela frente, não para correr por cima. */
  barras: readonly RetanguloCurva[];
  fios: readonly FioCurva[];
  folga: number;
}

export type Ponto2 = [number, number];

export interface TracadoDoFio {
  /** Do terminal `a` ao terminal `b`: retas entre pontos distantes e arcos amostrados nas curvas. */
  pontos: Ponto2[];
  /** Menor raio de curva usado (mm); 0 quando o condutor é reto. */
  raioMinimoMm: number;
  /** Menor comprimento possível saindo reto dos dois bornes e contornando os módulos (mm). */
  diretoMm: number;
}

/** Raio de curva mínimo de um condutor, em diâmetros externos. */
export const RAIO_MINIMO_EM_DIAMETROS = 1.5;
/** Raio do condutor mais interno de um feixe, onde há espaço; os de fora acompanham em arcos paralelos. */
const RAIO_DO_FEIXE_MM = 10;
/** Trecho reto na ponta, antes de qualquer curva (ponteira e número). */
const RETO_NA_PONTA_MM = 1.5;
const PASSO_AMOSTRA_MM = 3;
/** Vão entre dois condutores vizinhos do mesmo feixe. */
const VAO_LADO_A_LADO_MM = 0.8;
/** Num vão lotado o passo do feixe encolhe no máximo até esta fração (a profundidade separa). */
const APERTO_MINIMO = 0.3;
/** Abaixo desta fração do passo cheio a lateral usa também o lugar na frente da barra em pé. */
const APERTO_DA_RESERVA = 0.45;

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

const vertical = (s: SentidoPino): boolean => s === 'cima' || s === 'baixo';

/** Posição de cada pino: no centro do terminal quando está só; repartida na largura dele quando há vizinhos. */
function pinosDosTerminais(fios: readonly FioCurva[]): Map<string, { a: Ponto2; b: Ponto2; aLivre: boolean; bLivre: boolean }> {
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

const inflar = (r: RetanguloCurva, m: number): RetanguloCurva => ({ x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m });
const dentro = (r: RetanguloCurva, x: number, z: number): boolean => x > r.x0 + 1e-6 && x < r.x1 - 1e-6 && z > r.z0 + 1e-6 && z < r.z1 - 1e-6;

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

const livre = (a: Ponto2, b: Ponto2, blocos: readonly RetanguloCurva[]): boolean => {
  for (const r of blocos) if (corta(a, b, r)) return false;
  return true;
};
const dist = (a: Ponto2, b: Ponto2): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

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
function ajustar(vertices: readonly Ponto2[], raio: number, blocos: readonly RetanguloCurva[]): Ponto2[] {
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
function acomodacao(v: readonly Ponto2[], raio: number, blocos: readonly RetanguloCurva[]): Ponto2[] | null {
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
function arredondar(v: readonly Ponto2[], raioMinimo: number, preferidos: (p: Ponto2) => number, proibidos: readonly RetanguloCurva[]): { pontos: Ponto2[]; raio: number } {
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


/** Uma fileira de módulos: nenhum condutor passa dentro do seu envelope, a não ser para chegar ao próprio borne. */
function fileirasDe(modulos: readonly RetanguloCurva[]): RetanguloCurva[] {
  const ordem = [...modulos].sort((a, b) => b.z1 - a.z1 || a.x0 - b.x0);
  const out: RetanguloCurva[] = [];
  for (const r of ordem) {
    const u = out.find((q) => Math.min(q.z1, r.z1) - Math.max(q.z0, r.z0) > 10);
    if (u) {
      u.x0 = Math.min(u.x0, r.x0);
      u.x1 = Math.max(u.x1, r.x1);
      u.z0 = Math.min(u.z0, r.z0);
      u.z1 = Math.max(u.z1, r.z1);
    } else out.push({ ...r });
  }
  return out.sort((a, b) => b.z1 - a.z1);
}

/** Onde uma ponta entra na fiação: num vão horizontal (saindo em pé) ou numa lateral (saindo deitado). */
interface Entrada {
  p: Ponto2;
  /** Vão horizontal (0 = acima da primeira fileira) ou −1 para lateral. */
  vao: number;
  lado: 0 | 1;
}

/** Trecho de um fio num feixe: intervalo ao longo do vão e para que banda saem as duas pontas. */
interface Trecho {
  fio: number;
  /** Fios do mesmo pente dividem o lugar. */
  grupo: string;
  a: number;
  b: number;
  /** Posição (ao longo) e sentido (+1 para o lado de coordenada maior) de cada saída. */
  saidas: Array<[number, number]>;
  d: number;
  /** Jumper de borne a borne de módulo na lateral: anda rente aos módulos, por dentro dos demais. */
  junto?: boolean;
}

interface Item {
  grupo: string;
  trechos: Trecho[];
  a: number;
  b: number;
  d: number;
  saidas: Array<[number, number]>;
  junto: boolean;
}

/** Peso de um jumper ficar por fora de um condutor comprido: maior que os cruzamentos que isso evitaria. */
const PESO_FORA_DO_LUGAR = 1000;

/** Cruzamentos quando `baixo` fica em coordenada menor que `alto` no mesmo vão. */
function custoDaOrdem(baixo: Item, alto: Item, modulos?: 'alto' | 'baixo'): number {
  let n = 0;
  if (modulos === 'alto' && baixo.junto && !alto.junto) n += PESO_FORA_DO_LUGAR;
  if (modulos === 'baixo' && alto.junto && !baixo.junto) n += PESO_FORA_DO_LUGAR;
  for (const [u, s] of baixo.saidas) if (s > 0 && u > alto.a + 0.2 && u < alto.b - 0.2) n += 1;
  for (const [u, s] of alto.saidas) if (s < 0 && u > baixo.a + 0.2 && u < baixo.b - 0.2) n += 1;
  return n;
}

/**
 * Ordena os trechos de um vão para cruzar o mínimo e devolve o lugar de cada um (mm a partir da primeira linha) e a
 * largura total do feixe.
 */
function ordenarFeixe(trechos: readonly Trecho[], foraNoFim: boolean, modulos?: 'alto' | 'baixo'): { lugar: Map<Trecho, number>; largura: number } {
  const porGrupo = new Map<string, Item>();
  for (const t of trechos) {
    let item = porGrupo.get(t.grupo);
    if (!item) { item = { grupo: t.grupo, trechos: [], a: t.a, b: t.b, d: t.d, saidas: [], junto: false }; porGrupo.set(t.grupo, item); }
    item.trechos.push(t);
    item.a = Math.min(item.a, t.a);
    item.b = Math.max(item.b, t.b);
    item.d = Math.max(item.d, t.d);
    item.junto ||= t.junto === true;
    for (const s of t.saidas) if (!item.saidas.some((q) => Math.abs(q[0] - s[0]) < 0.5 && q[1] === s[1])) item.saidas.push(s);
  }
  const itens = [...porGrupo.values()].sort((x, y) => x.b - x.a - (y.b - y.a) || x.a - y.a || x.grupo.localeCompare(y.grupo));
  const ordem: Item[] = [];
  const melhorLugar = (item: Item): number => {
    // custo(k) = os que ficam abaixo (0..k−1) mais os que ficam acima (k..).
    let custo = ordem.reduce((s, q) => s + custoDaOrdem(item, q, modulos), 0);
    let menor = custo;
    let lugar = 0;
    for (let k = 1; k <= ordem.length; k++) {
      custo += custoDaOrdem(ordem[k - 1]!, item, modulos) - custoDaOrdem(item, ordem[k - 1]!, modulos);
      // No empate o mais comprido fica por fora do encosto: os curtos fazem curvas baixas, junto da fileira.
      if (custo < menor || (foraNoFim && custo === menor)) { menor = custo; lugar = k; }
    }
    return lugar;
  };
  for (const item of itens) ordem.splice(melhorLugar(item), 0, item);
  for (let volta = 0; volta < 3; volta++) {
    for (const item of itens) {
      ordem.splice(ordem.indexOf(item), 1);
      ordem.splice(melhorLugar(item), 0, item);
    }
  }
  const lugar = new Map<Trecho, number>();
  const postos: Array<{ item: Item; u: number }> = [];
  let largura = 0;
  for (const item of ordem) {
    let u = 0;
    for (const q of postos) {
      if (q.item.a < item.b + item.d && item.a < q.item.b + item.d) u = Math.max(u, q.u + (q.item.d + item.d) / 2 + VAO_LADO_A_LADO_MM);
    }
    postos.push({ item, u });
    largura = Math.max(largura, u);
    for (const t of item.trechos) lugar.set(t, u);
  }
  return { lugar, largura };
}

/** Traça todos os fios. Puro: a mesma entrada devolve sempre o mesmo desenho. */
export function tracarCurvas(o: OpcoesCurvas): Map<string, TracadoDoFio> {
  const fileiras = fileirasDe(o.modulos);
  const pinos = pinosDosTerminais(o.fios);
  const esquerda = fileiras.length > 0 ? Math.min(...fileiras.map((r) => r.x0)) : (o.xMin + o.xMax) / 2;
  const direita = fileiras.length > 0 ? Math.max(...fileiras.map((r) => r.x1)) : (o.xMin + o.xMax) / 2;
  const meioX = (o.xMin + o.xMax) / 2;

  // Vãos horizontais de cima para baixo e as duas laterais (as barras em pé encurtam a lateral).
  const vaos: Array<[number, number]> = [];
  for (let i = 0; i <= fileiras.length; i++) {
    const alto = i === 0 ? o.zMax : fileiras[i - 1]!.z0;
    const baixo = i === fileiras.length ? o.zMin : fileiras[i]!.z1;
    vaos.push([Math.min(baixo, alto), alto]);
  }
  const deitadas = o.barras.filter((r) => r.x1 - r.x0 >= r.z1 - r.z0);
  for (const r of deitadas) {
    if (fileiras.length === 0) break;
    if (r.z0 > fileiras[0]!.z1) vaos[0]![1] = Math.min(vaos[0]![1], Math.max(vaos[0]![0] + 8, r.z0));
    const ultima = fileiras[fileiras.length - 1]!;
    if (r.z1 < ultima.z0) vaos[fileiras.length]![0] = Math.max(vaos[fileiras.length]![0], Math.min(vaos[fileiras.length]![1] - 8, r.z1));
  }
  const laterais: Array<[number, number]> = [[o.xMin, esquerda], [direita, o.xMax]];
  const semBarraEmPe = deitadas.length === o.barras.length;
  for (const r of o.barras) {
    if (r.x1 - r.x0 >= r.z1 - r.z0) continue;
    if (r.x1 <= esquerda) laterais[0]![0] = Math.max(laterais[0]![0], Math.min(r.x1, esquerda - 8));
    if (r.x0 >= direita) laterais[1]![1] = Math.min(laterais[1]![1], Math.max(r.x0, direita + 8));
  }

  const prenderX = (x: number): number => Math.min(o.xMax, Math.max(o.xMin, x));
  const prenderZ = (z: number): number => Math.min(o.zMax, Math.max(o.zMin, z));
  const fileiraDe = (p: Ponto2): number => fileiras.findIndex((r) => p[1] > r.z0 - 3 && p[1] < r.z1 + 3 && p[0] > r.x0 - 3 && p[0] < r.x1 + 3);
  const entradaDe = (ponta: PontaCurva, p: Ponto2, outro: Ponto2): Entrada => {
    const s = ponta.sentido;
    const f = fileiraDe(p);
    if (f >= 0) {
      const r = fileiras[f]!;
      const paraCima = vertical(s) ? s === 'cima' : p[1] > (r.z0 + r.z1) / 2;
      return { p, vao: paraCima ? f : f + 1, lado: p[0] < meioX ? 0 : 1 };
    }
    if (!vertical(s)) return { p, vao: -1, lado: s === 'direita' ? 0 : 1 };
    // Boca ou barra deitada: o vão do lado para onde a ponta sai (ou o da outra ponta, se a barra permite os dois).
    let z = p[1] + (s === 'cima' ? 6 : -6);
    if (Math.abs(outro[1] - p[1]) < 1) z = p[1];
    let melhor = 0;
    let menor = Infinity;
    vaos.forEach(([a, b], i) => {
      const d = z < a ? a - z : z > b ? z - b : 0;
      if (d < menor - 1e-6) { menor = d; melhor = i; }
    });
    return { p, vao: melhor, lado: p[0] < meioX ? 0 : 1 };
  };

  /** Plano de um fio: a ordem dos feixes que percorre. */
  interface Plano {
    fio: FioCurva;
    d: number;
    raio: number;
    de: Entrada;
    para: Entrada;
    /** Vãos e lateral usados. */
    v1: number;
    v2: number;
    lado: 0 | 1 | -1;
    zA?: number;
    zB?: number;
    xL?: number;
    /** Faixa externa usada (índice do vão extra) ou −1. */
    fora: number;
    cotovelo?: Ponto2;
  }

  // Faixas externas: entre as bocas e as barras deitadas, além da primeira e da última fileira. Um fio com as duas
  // pontas ali não precisa subir ao vão: segue direto pela faixa.
  const teto = fileiras.length > 0 ? fileiras[0]!.z1 : Infinity;
  const piso = fileiras.length > 0 ? fileiras[fileiras.length - 1]!.z0 : -Infinity;
  const externa = (a: Ponto2, b: Ponto2, fio: FioCurva): number => {
    if (!vertical(fio.a.sentido) || !vertical(fio.b.sentido) || Math.abs(a[1] - b[1]) < 8) return -1;
    if (a[1] > teto && b[1] > teto) return vaos.length;
    return a[1] < piso && b[1] < piso ? vaos.length + 1 : -1;
  };

  const emL = (p: Ponto2, ponta: PontaCurva, q: Ponto2, outra: PontaCurva): Ponto2 | undefined => {
    if (!vertical(ponta.sentido) || vertical(outra.sentido)) return undefined;
    const fora = (p[0] >= direita && q[0] >= direita - 1) || (p[0] <= esquerda && q[0] <= esquerda + 1);
    const adiante = ponta.sentido === 'cima' ? q[1] - p[1] : p[1] - q[1];
    return fora && adiante > 8 && Math.abs(q[0] - p[0]) > 8 ? [p[0], q[1]] : undefined;
  };

  const carga = [0, 0];
  const nominal = [Math.max(o.xMin, esquerda - 12), Math.min(o.xMax, direita + 12)];
  const planos: Plano[] = o.fios.map((fio) => {
    const reg = pinos.get(fio.id)!;
    const de = entradaDe(fio.a, reg.a, reg.b);
    const para = entradaDe(fio.b, reg.b, reg.a);
    const d = Math.max(0.5, fio.diametro);
    const fora = externa(reg.a, reg.b, fio);
    if (fora >= 0) return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1: fora, v2: fora, lado: -1, fora };
    // Ponta em pé que já está do mesmo lado de fora que o borne deitado: um canto só, sem dar a volta.
    const cotovelo = emL(reg.a, fio.a, reg.b, fio.b) ?? emL(reg.b, fio.b, reg.a, fio.a);
    if (cotovelo) return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1: -1, v2: -1, lado: -1, fora: -1, cotovelo };
    let lado: 0 | 1 | -1 = -1;
    let v1 = de.vao;
    let v2 = para.vao;
    if (de.vao >= 0 && para.vao >= 0) {
      if (de.vao !== para.vao) {
        const custo = (s: 0 | 1): number => Math.abs(de.p[0] - nominal[s]!) + Math.abs(para.p[0] - nominal[s]!) + carga[s]! * 5;
        lado = fio.lado ? (fio.lado === 'esquerda' ? 0 : 1) : custo(0) <= custo(1) ? 0 : 1;
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (de.lado === para.lado) lado = de.lado;
      else {
        // De uma lateral à outra: pelo vão mais perto do meio do caminho.
        const z = (de.p[1] + para.p[1]) / 2;
        let melhor = 0;
        let menor = Infinity;
        vaos.forEach(([a, b], i) => {
          const q = Math.abs((a + b) / 2 - z);
          if (q < menor) { menor = q; melhor = i; }
        });
        v1 = melhor;
        v2 = melhor;
      }
    } else lado = de.vao < 0 ? de.lado : para.lado;
    if (lado >= 0) carga[lado as 0 | 1]! += 1;
    return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1, v2, lado, fora: -1 };
  });

  // Trechos de cada feixe.
  const emVao: Trecho[][] = [...vaos.map(() => [] as Trecho[]), [], []];
  const emLado: Trecho[][] = [[], []];
  interface Ref { a?: Trecho; b?: Trecho; l?: Trecho }
  const refs: Ref[] = planos.map(() => ({}));
  const grupoDe = (f: Plano, sufixo: string): string => (f.fio.tronco !== undefined ? `t:${f.fio.tronco}:${sufixo}` : `${f.fio.id}:${sufixo}`);
  const novo = (i: number, sufixo: string, pontas: Array<[number, number]>, d: number): Trecho => ({
    fio: i, grupo: grupoDe(planos[i]!, sufixo), a: Math.min(...pontas.map((q) => q[0])), b: Math.max(...pontas.map((q) => q[0])), saidas: pontas, d,
  });
  planos.forEach((f, i) => {
    const { de, para } = f;
    const xLado = (s: number): number => nominal[s]!;
    // Sentido da saída de um vão: para o borne (em z) ou para a lateral por onde continua.
    const paraBorne = (vao: number, e: Entrada): number => (e.p[1] >= (vaos[vao]![0] + vaos[vao]![1]) / 2 ? 1 : -1);
    const paraVao = (vao: number, z: number): number => (z >= (vaos[vao]![0] + vaos[vao]![1]) / 2 ? 1 : -1);
    const zVao = (vao: number): number => (vaos[vao]![0] + vaos[vao]![1]) / 2;
    const dentroDaLateral = (s: number): number => (s === 0 ? 1 : -1);
    const paraLateral = (e: Entrada, s: number): number => (e.p[0] < (laterais[s]![0] + laterais[s]![1]) / 2 ? -1 : 1);
    if (f.cotovelo) return;
    if (f.fora >= 0) {
      const [baixo, alto] = de.p[1] < para.p[1] ? [de, para] : [para, de];
      const t = novo(i, 'e', [[baixo.p[0], -1], [alto.p[0], 1]], f.d);
      emVao[f.fora]!.push(t);
      refs[i]!.a = t;
    } else if (de.vao >= 0 && para.vao >= 0) {
      if (f.lado < 0) {
        const t = novo(i, `h${f.v1}`, [[de.p[0], paraBorne(f.v1, de)], [para.p[0], paraBorne(f.v1, para)]], f.d);
        emVao[f.v1]!.push(t);
        refs[i]!.a = t;
      } else {
        const s = f.lado;
        const t1 = novo(i, `h${f.v1}`, [[de.p[0], paraBorne(f.v1, de)], [xLado(s), paraVao(f.v1, zVao(f.v2))]], f.d);
        const t2 = novo(i, `h${f.v2}`, [[para.p[0], paraBorne(f.v2, para)], [xLado(s), paraVao(f.v2, zVao(f.v1))]], f.d);
        const l = novo(i, `l${s}`, [[zVao(f.v1), dentroDaLateral(s)], [zVao(f.v2), dentroDaLateral(s)]], f.d);
        emVao[f.v1]!.push(t1);
        emVao[f.v2]!.push(t2);
        emLado[s]!.push(l);
        refs[i] = { a: t1, b: t2, l };
        // Com barra em pé a lateral já é apertada e a ordem só por cruzamentos é a que não os empurra para cima dela.
        if (semBarraEmPe && fileiraDe(de.p) >= 0 && fileiraDe(para.p) >= 0) {
          l.junto = true;
          if (fileiras.length === 1 && f.v1 === 0) t1.junto = true;
          if (fileiras.length === 1 && f.v2 === 0) t2.junto = true;
        }
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (f.lado >= 0) {
        const s = f.lado;
        const l = novo(i, `l${s}`, [[de.p[1], paraLateral(de, s)], [para.p[1], paraLateral(para, s)]], f.d);
        emLado[s]!.push(l);
        refs[i]!.l = l;
      } else {
        const t = novo(i, `h${f.v1}`, [[xLado(de.lado), paraVao(f.v1, de.p[1])], [xLado(para.lado), paraVao(f.v1, para.p[1])]], f.d);
        const l1 = novo(i, `l${de.lado}`, [[de.p[1], paraLateral(de, de.lado)], [zVao(f.v1), dentroDaLateral(de.lado)]], f.d);
        const l2 = novo(i, `l${para.lado}`, [[para.p[1], paraLateral(para, para.lado)], [zVao(f.v1), dentroDaLateral(para.lado)]], f.d);
        emVao[f.v1]!.push(t);
        emLado[de.lado]!.push(l1);
        emLado[para.lado]!.push(l2);
        refs[i] = { a: t, l: l1, b: l2 };
      }
    } else {
      const noVao = de.vao >= 0 ? de : para;
      const noLado = de.vao >= 0 ? para : de;
      const s = f.lado as 0 | 1;
      const t = novo(i, `h${noVao.vao}`, [[noVao.p[0], paraBorne(noVao.vao, noVao)], [xLado(s), paraVao(noVao.vao, noLado.p[1])]], f.d);
      const l = novo(i, `l${s}`, [[zVao(noVao.vao), dentroDaLateral(s)], [noLado.p[1], paraLateral(noLado, s)]], f.d);
      emVao[noVao.vao]!.push(t);
      emLado[s]!.push(l);
      refs[i] = { a: t, l };
    }
  });

  // Lugar de cada trecho: o feixe encosta na fileira (curvas baixas) e encolhe o passo quando o vão é estreito.
  const folgaDaFileira = (d: number): number => d * RAIO_MINIMO_EM_DIAMETROS + RETO_NA_PONTA_MM + 1;
  const maiorD = Math.max(1, ...planos.map((f) => f.d));
  const margem = folgaDaFileira(Math.min(4.5, maiorD));
  const coordenada = new Map<Trecho, number>();
  const nivel = new Map<Trecho, number>();
  const assentar = (trechos: Trecho[], dada: [number, number], encosto: 'baixo' | 'alto' | 'meio', lateral = false, reserva?: [number, number], rente = false): void => {
    if (trechos.length === 0) return;
    const { lugar, largura } = ordenarFeixe(trechos, encosto !== 'alto', lateral || rente ? (encosto === 'alto' ? 'alto' : 'baixo') : undefined);
    // Lateral lotada (caixa menor que o padrão): o feixe passa também na frente da barra em pé, mais fundo ou mais raso.
    const faixa = reserva && largura * APERTO_DA_RESERVA > dada[1] - dada[0] ? reserva : dada;
    const livre = faixa[1] - faixa[0];
    // Nas laterais nada sobe rente à fileira: o feixe pode encostar mais.
    const m = Math.min(lateral ? maiorD / 2 + 1.5 : margem, Math.max(2, livre / 3));
    const util = Math.max(1, livre - (encosto === 'meio' ? 2 * m : m + 2));
    const k = largura > util ? Math.max(APERTO_MINIMO, util / largura) : 1;
    let total = largura * k;
    let inicio = encosto === 'baixo' ? faixa[0] + m : encosto === 'alto' ? faixa[1] - m - total : (faixa[0] + faixa[1] - total) / 2;
    // Não cabe nem apertado: reparte o vão inteiro, sem amontoar ninguém na borda (a profundidade separa).
    let aperto = k;
    if (inicio < faixa[0] || inicio + total > faixa[1]) {
      total = Math.min(total, Math.max(0, livre - 1));
      aperto = largura > 0 ? total / largura : 0;
      inicio = Math.min(faixa[1] - total - 0.5, Math.max(faixa[0] + 0.5, inicio));
    }
    for (const t of trechos) {
      const u = lugar.get(t)! * aperto;
      coordenada.set(t, Math.min(faixa[1], Math.max(faixa[0], inicio + u)));
      // Quanto mais por fora do encosto, maior o arco (curvas paralelas).
      nivel.set(t, encosto === 'alto' ? total - u : u);
    }
  };
  for (const k of [vaos.length, vaos.length + 1]) {
    const usados = emVao[k]!;
    if (usados.length === 0) continue;
    const zs = usados.map((t) => [planos[t.fio]!.de.p[1], planos[t.fio]!.para.p[1]] as const);
    // A faixa comum a todos vai da ponta de baixo mais alta à ponta de cima mais baixa.
    const lo = Math.max(...zs.map(([a, b]) => Math.min(a, b)));
    const hi = Math.min(...zs.map(([a, b]) => Math.max(a, b)));
    assentar(usados, lo < hi ? [lo, hi] : [hi, lo], 'meio');
  }
  vaos.forEach((faixa, i) => assentar(emVao[i]!, faixa, fileiras.length === 0 ? 'meio' : i === 0 ? 'baixo' : i === vaos.length - 1 ? 'alto' : 'meio', false, undefined, i === 0 && fileiras.length === 1));
  assentar(emLado[0]!, laterais[0]!, 'alto', true, [o.xMin, esquerda]);
  assentar(emLado[1]!, laterais[1]!, 'baixo', true, [direita, o.xMax]);

  const inflados = (d: number, pontas: Ponto2[]): RetanguloCurva[] => fileiras.map((r) => inflar(r, d / 2 + 0.3)).filter((r) => !pontas.some((p) => dentro(r, p[0], p[1])));

  const out = new Map<string, TracadoDoFio>();
  planos.forEach((f, i) => {
    const { de, para } = f;
    const ref = refs[i]!;
    // A raia de cada fio guarda das pontas dele o trecho reto e o raio mínimo.
    const folga = f.raio + RETO_NA_PONTA_MM + 0.3;
    const h = (t: Trecho, vao: number): number => {
      let z = prenderZ(coordenada.get(t)!);
      for (const e of [de, para]) {
        // Só a ponta que sai deste vão: a outra pode estar no mesmo x, em outro vão.
        if (e.vao !== vao || e.p[0] < t.a - 0.5 || e.p[0] > t.b + 0.5 || !t.saidas.some(([u]) => Math.abs(u - e.p[0]) < 0.5)) continue;
        // A ponta de cima desce até a raia; a de baixo sobe.
        const [lo, hi] = vaos[e.vao]!;
        const acima = f.fora >= 0 ? e.p[1] >= Math.max(de.p[1], para.p[1]) : e.p[1] >= (lo + hi) / 2;
        if (acima) z = Math.min(z, e.p[1] - folga);
        else z = Math.max(z, e.p[1] + folga);
      }
      return prenderZ(z);
    };
    const v = (t: Trecho): number => {
      let x = prenderX(coordenada.get(t)!);
      for (const e of [de, para]) {
        const afastado = Math.abs(x - e.p[0]);
        if (e.vao >= 0 || afastado >= 2 * folga) continue;
        // Afasta do borne sem juntar as raias: quem estava mais longe continua mais longe.
        x = e.p[0] + (x >= e.p[0] ? 1 : -1) * (folga + afastado / 2);
      }
      return prenderX(x);
    };
    const niveis: Array<{ p: Ponto2; n: number }> = [];
    const canto = (x: number, z: number, ...t: Trecho[]): Ponto2 => {
      const p: Ponto2 = [x, z];
      niveis.push({ p, n: Math.min(...t.map((q) => nivel.get(q) ?? 0)) });
      return p;
    };
    let meio: Ponto2[];
    if (f.cotovelo) meio = [f.cotovelo];
    else if (f.fora >= 0) {
      const lo = Math.min(de.p[1], para.p[1]);
      const hi = Math.max(de.p[1], para.p[1]);
      const reto = Math.min((hi - lo) / 2, f.raio + RETO_NA_PONTA_MM);
      const z = Math.min(hi - reto, Math.max(lo + reto, coordenada.get(ref.a!)!));
      meio = [canto(de.p[0], z, ref.a!), canto(para.p[0], z, ref.a!)];
    } else if (de.vao >= 0 && para.vao >= 0) {
      if (f.lado < 0) meio = [canto(de.p[0], h(ref.a!, f.v1), ref.a!), canto(para.p[0], h(ref.a!, f.v1), ref.a!)];
      else {
        const x = v(ref.l!);
        const za = h(ref.a!, f.v1);
        const zb = h(ref.b!, f.v2);
        meio = [canto(de.p[0], za, ref.a!), canto(x, za, ref.a!, ref.l!), canto(x, zb, ref.b!, ref.l!), canto(para.p[0], zb, ref.b!)];
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (f.lado >= 0) {
        const x = v(ref.l!);
        meio = [canto(x, de.p[1], ref.l!), canto(x, para.p[1], ref.l!)];
      } else {
        const x1 = v(ref.l!);
        const x2 = v(ref.b!);
        const z = h(ref.a!, f.v1);
        meio = [canto(x1, de.p[1], ref.l!), canto(x1, z, ref.l!, ref.a!), canto(x2, z, ref.b!, ref.a!), canto(x2, para.p[1], ref.b!)];
      }
    } else {
      const noVao = de.vao >= 0 ? de : para;
      const noLado = de.vao >= 0 ? para : de;
      const x = v(ref.l!);
      const z = h(ref.a!, noVao.vao);
      meio = [canto(noVao.p[0], z, ref.a!), canto(x, z, ref.a!, ref.l!), canto(x, noLado.p[1], ref.l!)];
      if (de.vao < 0) meio.reverse();
    }
    const vertices: Ponto2[] = [de.p, ...meio, para.p];
    const proibidos = inflados(f.d, [de.p, para.p]);
    const preferido = (p: Ponto2): number => {
      let melhor = 0;
      let menor = Infinity;
      for (const q of niveis) {
        const d = dist(p, q.p);
        if (d < menor) { menor = d; melhor = q.n; }
      }
      return RAIO_DO_FEIXE_MM + Math.min(20, melhor * 0.6);
    };
    const emS = acomodacao(vertices, f.raio, proibidos);
    const desenho = arredondar(emS ?? ajustar(vertices, f.raio, proibidos), f.raio, emS ? () => 60 : preferido, proibidos);
    out.set(f.fio.id, { pontos: desenho.pontos, raioMinimoMm: desenho.raio, diretoMm: menorEmEsquadro(de.p, para.p, fileiras, o) });
  });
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
