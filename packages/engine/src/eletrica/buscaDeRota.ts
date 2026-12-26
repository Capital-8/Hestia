import { levelElevation, type Id, type Project } from '@hestia/model';
import { faltaDeRaio, ajustarAoRaio } from './raioNaLaje.ts';
import { COBRIMENTO_DA_ROTA_M, EspacoDaRota, type OpcoesEspaco } from './espacoDaRota.ts';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * Caminho do eletroduto FLEXÍVEL por dentro da construção: busca A* numa malha que inclui as cotas das camadas da laje e as entradas
 * das duas peças (qualquer entrada livre de cada uma), depois esticada em trechos retos e conferida contra o raio de curvatura.
 * Função pura e determinística; `null` quando não há caminho.
 */

export interface EntradaLivre {
  ligacaoId: string;
  /** Posição no sistema do pavimento (z sem a cota do nível). */
  xyz: readonly number[];
  direcao: readonly number[];
}

export interface PedidoDeBusca extends OpcoesEspaco {
  levelId: Id;
  de: readonly EntradaLivre[];
  para: readonly EntradaLivre[];
  /** Raio do tubo e raio mínimo de curvatura (m). */
  raio: number;
  curva: number;
}

export interface CaminhoAchado {
  de: string;
  para: string;
  /** Pontos no sistema do pavimento, das entradas inclusive. */
  pontos: V3[];
}

const PASSO = 0.05;
/** Pena (m equivalentes) por mudar de rumo 45°: trechos longos e poucas curvas. */
const PENA_45 = 0.06;
const PAGINA = 4096;

/** Custo e antecessor por estado, alocados por página só onde a busca passa. */
class Marcas {
  private readonly c = new Map<number, Float64Array>();
  private readonly p = new Map<number, Int32Array>();
  private readonly f = new Map<number, Uint8Array>();
  private pagina(n: number): number {
    const k = Math.floor(n / PAGINA);
    if (!this.c.has(k)) {
      this.c.set(k, new Float64Array(PAGINA).fill(Infinity));
      this.p.set(k, new Int32Array(PAGINA).fill(-1));
      this.f.set(k, new Uint8Array(PAGINA));
    }
    return k;
  }
  custo(n: number): number { return this.c.get(Math.floor(n / PAGINA))?.[n % PAGINA] ?? Infinity; }
  pai(n: number): number { return this.p.get(Math.floor(n / PAGINA))?.[n % PAGINA] ?? -1; }
  por(n: number, custo: number, pai: number): void {
    const k = this.pagina(n);
    this.c.get(k)![n % PAGINA] = custo;
    this.p.get(k)![n % PAGINA] = pai;
  }
  /** Fecha o estado; `false` se já estava fechado. */
  fechar(n: number): boolean {
    const l = this.f.get(this.pagina(n))!;
    if (l[n % PAGINA]) return false;
    l[n % PAGINA] = 1;
    return true;
  }
}

/** Rumos em planta (8) e a prumo (2). */
const RUMOS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [1, 1, 0], [0, 1, 0], [-1, 1, 0], [-1, 0, 0], [-1, -1, 0], [0, -1, 0], [1, -1, 0], [0, 0, 1], [0, 0, -1],
];

/** Quantos passos de 45° entre dois rumos (8 ou 9 = a prumo); mais de 2 não se faz numa curva só. */
function giro(a: number, b: number): number {
  if (a === b) return 0;
  if (a >= 8 || b >= 8) return a >= 8 && b >= 8 ? 9 : 2;
  const d = Math.abs(a - b);
  return Math.min(d, 8 - d);
}

function eixo(min: number, max: number, fixos: readonly number[]): number[] {
  const out = [...fixos].sort((a, b) => a - b).filter((v, i, l) => i === 0 || v - l[i - 1]! > 1e-4);
  for (let k = Math.ceil(min / PASSO); k <= Math.floor(max / PASSO); k++) {
    const v = k * PASSO;
    if (out.every((u) => Math.abs(u - v) > 0.018)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

function cotas(e: EspacoDaRota, piso: number, min: number, max: number, fixas: readonly number[]): number[] {
  const margem = e.raio + COBRIMENTO_DA_ROTA_M;
  const fx = [...fixas, piso - margem - 0.005, piso - margem - 0.05];
  for (const f of e.lajes) {
    const [a, b] = e.faixaNaLaje(f);
    if (b < a) continue;
    // Camadas: o quanto couber de tubos um sobre o outro.
    const n = Math.min(5, Math.floor((b - a) / (2 * e.raio + 0.004)));
    for (let i = 0; i <= n; i++) fx.push(n === 0 ? (a + b) / 2 : a + ((b - a) * i) / n);
  }
  const dentro = fx.filter((v) => v >= min - 1e-6 && v <= max + 1e-6).sort((a, b) => a - b);
  const out = dentro.filter((v, i) => i === 0 || v - dentro[i - 1]! > 0.008);
  for (let v = Math.ceil(min / 0.1) * 0.1; v <= max; v += 0.1) if (out.every((u) => Math.abs(u - v) > 0.04)) out.push(v);
  return out.sort((a, b) => a - b);
}

/** Fila de prioridade mínima. */
class Fila {
  private k: number[] = [];
  private v: number[] = [];
  get tamanho(): number { return this.k.length; }
  por(chave: number, valor: number): void {
    let i = this.k.length;
    this.k.push(chave);
    this.v.push(valor);
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (this.k[pai]! <= chave) break;
      this.k[i] = this.k[pai]!;
      this.v[i] = this.v[pai]!;
      i = pai;
    }
    this.k[i] = chave;
    this.v[i] = valor;
  }
  tirar(): number {
    const topo = this.v[0]!;
    const chave = this.k.pop()!;
    const valor = this.v.pop()!;
    const n = this.k.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let f = 2 * i + 1;
        if (f >= n) break;
        if (f + 1 < n && this.k[f + 1]! < this.k[f]!) f++;
        if (this.k[f]! >= chave) break;
        this.k[i] = this.k[f]!;
        this.v[i] = this.v[f]!;
        i = f;
      }
      this.k[i] = chave;
      this.v[i] = valor;
    }
    return topo;
  }
}

interface Saida { id: string; porta: V3; ponta: V3; rumo: number }

/** Trecho reto de saída de cada entrada, na direção dela, com o maior comprimento que couber. */
function saidas(e: EspacoDaRota, entradas: readonly EntradaLivre[], elev: number, curva: number): Saida[] {
  const out: Saida[] = [];
  for (const q of entradas) {
    const porta: V3 = [q.xyz[0]!, q.xyz[1]!, q.xyz[2]! + elev];
    const d = q.direcao;
    const rumo = Math.abs(d[2]!) > 0.7 ? (d[2]! > 0 ? 8 : 9) : (Math.round(Math.atan2(d[1]!, d[0]!) / (Math.PI / 4)) + 8) % 8;
    const u = RUMOS[rumo]!;
    const n = Math.hypot(u[0], u[1], u[2]);
    for (const comp of [curva * 1.05, curva * 0.75, curva * 0.5, curva * 0.3]) {
      const ponta: V3 = [porta[0] + (u[0] / n) * comp, porta[1] + (u[1] / n) * comp, porta[2] + (u[2] / n) * comp];
      // Junto da entrada o tubo está no corpo da própria peça: confere do 6º centímetro em diante.
      const ini = porta.map((v, k) => v + (ponta[k]! - v) * Math.min(0.9, 0.06 / comp)) as V3;
      if (e.custoDoTrecho(ini, ponta) < Infinity) {
        out.push({ id: q.ligacaoId, porta, ponta, rumo });
        break;
      }
    }
  }
  return out;
}

interface Achado { pontos: V3[]; de: Saida; para: Saida }

function buscarNaMalha(e: EspacoDaRota, A: readonly Saida[], B: readonly Saida[], piso: number, margem: number, peso: number, teto: number): Achado | null {
  const todas = [...A, ...B].map((s) => s.ponta);
  const faixa = (k: number): [number, number] => [Math.min(...todas.map((q) => q[k]!)), Math.max(...todas.map((q) => q[k]!))];
  const [fx, fy, fz] = [faixa(0), faixa(1), faixa(2)];
  const xs = eixo(fx[0] - margem, fx[1] + margem, todas.map((q) => q[0]));
  const ys = eixo(fy[0] - margem, fy[1] + margem, todas.map((q) => q[1]));
  const zs = cotas(e, piso, Math.min(fz[0] - 0.4, piso - 0.15), fz[1] + 0.5 + margem / 4, todas.map((q) => q[2]));
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  const no = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const perto = (l: readonly number[], v: number): number => l.reduce((m, u, i) => (Math.abs(u - v) < Math.abs(l[m]! - v) ? i : m), 0);
  const indice = (q: V3): number => no(perto(xs, q[0]), perto(ys, q[1]), perto(zs, q[2]));
  // 0 = ainda não visto; -1 = não cabe; 1 = livre; 2 = livre, mas dentro de uma viga.
  const valido = new Int8Array(nx * ny * nz);
  const tipoDoNo = (i: number, j: number, k: number): number => {
    const n = no(i, j, k);
    if (valido[n] === 0) {
      const [x, y, z] = [xs[i]!, ys[j]!, zs[k]!];
      valido[n] = e.embutido(x, y, z) && e.livre(x, y, z) ? (e.naViga(x, y, z) ? 2 : 1) : -1;
    }
    return valido[n]!;
  };
  const alvos = new Map<number, Saida[]>();
  for (const s of B) {
    const n = indice(s.ponta);
    (alvos.get(n) ?? alvos.set(n, []).get(n)!).push(s);
  }
  const h = (x: number, y: number, z: number): number => Math.min(...B.map((s) => Math.hypot(s.ponta[0] - x, s.ponta[1] - y, s.ponta[2] - z)));
  const marcas = new Marcas();
  const origem = new Map<number, Saida>();
  const fila = new Fila();
  for (const s of A) {
    const estado = indice(s.ponta) * 10 + s.rumo;
    marcas.por(estado, 0, -1);
    origem.set(estado, s);
    fila.por(h(...s.ponta) * peso, estado);
  }
  let fechados = 0;
  let chegada: { estado: number; saida: Saida } | null = null;
  while (fila.tamanho > 0 && fechados < teto) {
    const estado = fila.tirar();
    if (!marcas.fechar(estado)) continue;
    fechados++;
    const n = Math.floor(estado / 10);
    const rumo = estado % 10;
    const i = n % nx;
    const j = Math.floor(n / nx) % ny;
    const k = Math.floor(n / (nx * ny));
    // Chega ao destino sem dar meia-volta para entrar.
    const fim = alvos.get(n)?.find((s) => giro(rumo, s.rumo >= 8 ? (s.rumo === 8 ? 9 : 8) : (s.rumo + 4) % 8) <= 2);
    if (fim) { chegada = { estado, saida: fim }; break; }
    const a: V3 = [xs[i]!, ys[j]!, zs[k]!];
    for (let r = 0; r < 10; r++) {
      const g = giro(rumo, r);
      if (g > 2) continue;
      const [di, dj, dk] = RUMOS[r]!;
      const [i2, j2, k2] = [i + di, j + dj, k + dk];
      if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= nx || j2 >= ny || k2 >= nz) continue;
      const tipo = tipoDoNo(i2, j2, k2);
      if (tipo < 0) continue;
      const b: V3 = [xs[i2]!, ys[j2]!, zs[k2]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (l > 0.25) continue;
      // Entre os nós também: a 2,5 cm, um tubo vizinho não passa despercebido.
      if (!meioLivre(e, a, b, l)) continue;
      let extra = 0;
      if (tipo === 2 || tipoDoNo(i, j, k) === 2) {
        const v = e.custoNaViga((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, a, b);
        const w = e.custoNaViga(b[0], b[1], b[2], a, b);
        if (v === Infinity || w === Infinity) continue;
        extra = v * l;
      }
      const novo = marcas.custo(estado) + l + extra + g * PENA_45;
      const prox = no(i2, j2, k2) * 10 + r;
      if (novo < marcas.custo(prox) - 1e-9) {
        marcas.por(prox, novo, estado);
        fila.por(novo + h(...b) * peso, prox);
      }
    }
  }
  if (!chegada) return null;
  const pontos: V3[] = [];
  let s = chegada.estado;
  for (;;) {
    const n = Math.floor(s / 10);
    pontos.push([xs[n % nx]!, ys[Math.floor(n / nx) % ny]!, zs[Math.floor(n / (nx * ny))]!]);
    const ant = marcas.pai(s);
    if (ant < 0) break;
    s = ant;
  }
  pontos.reverse();
  const de = origem.get(s)!;
  return { pontos: [de.porta, ...pontos, chegada.saida.porta], de, para: chegada.saida };
}

function meioLivre(e: EspacoDaRota, a: V3, b: V3, l: number): boolean {
  const n = Math.ceil(l / 0.025);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = a[0] + (b[0] - a[0]) * t;
    const y = a[1] + (b[1] - a[1]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    if (!e.embutido(x, y, z) || !e.livre(x, y, z)) return false;
  }
  return true;
}

const colineares = (a: V3, b: V3, c: V3): boolean => {
  const u = b.map((v, k) => v - a[k]!);
  const v = c.map((x, k) => x - b[k]!);
  return (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(...u) * Math.hypot(...v) || 1) > 0.99995;
};

/** Estica o caminho em trechos retos (sem piorar o custo) e faz os cantos caberem no raio. */
function esticar(e: EspacoDaRota, bruto: readonly V3[], curva: number): V3[] {
  const semDup = bruto.filter((q, i) => i === 0 || Math.hypot(q[0] - bruto[i - 1]![0], q[1] - bruto[i - 1]![1], q[2] - bruto[i - 1]![2]) > 0.004);
  const base: V3[] = [];
  semDup.forEach((q, i) => {
    const ant = base[base.length - 1];
    const prox = semDup[i + 1];
    if (ant && prox && colineares(ant, q, prox)) return;
    base.push(q);
  });
  const acum = [0, 0];
  for (let i = 1; i + 2 < base.length; i++) acum[i + 1] = acum[i]! + e.custoDoTrecho(base[i]!, base[i + 1]!);
  const out: V3[] = [base[0]!];
  // As duas saídas (primeiro e último trechos) ficam como estão.
  let i = 1;
  while (i < base.length - 1) {
    out.push(base[i]!);
    let j = base.length - 2;
    for (; j > i + 1; j--) {
      const c = e.custoDoTrecho(base[i]!, base[j]!);
      if (c < Infinity && !(c > acum[j]! - acum[i]! + 1e-6) && faltaDeRaio([out[out.length - 2]!, base[i]!, base[j]!, base[j + 1]!], curva).total <= 0) break;
    }
    if (j <= i) break;
    i = j;
  }
  out.push(base[base.length - 1]!);
  return out.filter((q, k) => k === 0 || k === out.length - 1 || !colineares(out[k - 1]!, q, out[k + 1]!));
}

export function buscarRota(p: Project, pedido: PedidoDeBusca): CaminhoAchado | null {
  const espaco = new EspacoDaRota(p, pedido.raio, pedido);
  const elev = levelElevation(p, pedido.levelId);
  const piso = Math.min(...p.levels.map((l) => l.elevation));
  const A = saidas(espaco, pedido.de, elev, pedido.curva);
  const B = saidas(espaco, pedido.para, elev, pedido.curva);
  if (A.length === 0 || B.length === 0) return null;
  // Primeiro perto das duas pontas; depois longe, com estimativa mais gulosa (prumada que só sobe por uma parede distante).
  for (const [margem, peso, teto] of [[1.5, 1.3, 800_000], [6, 2.5, 3_000_000]] as const) {
    const achado = buscarNaMalha(espaco, A, B, piso, margem, peso, teto);
    if (!achado) continue;
    // O primeiro e o último trechos já foram conferidos a partir da entrada.
    const valida = (r: readonly V3[]): boolean => r.slice(1, -2).every((q, i) => espaco.custoDoTrecho(q, r[i + 2]!) < Infinity);
    let rota = esticar(espaco, achado.pontos, pedido.curva);
    if (faltaDeRaio(rota, pedido.curva).total > 0) rota = ajustarAoRaio(rota, pedido.curva, valida);
    if (process.env.ROTA_DBG && !valida(rota)) console.error('rota com trecho inválido', rota.slice(1).map((b, i) => (i === 0 || i === rota.length - 2 ? '' : espaco.custoDoTrecho(rota[i]!, b) < Infinity ? '' : `${i}/${rota.length - 2}:${rota[i]!.map((v) => v.toFixed(3))}>${b.map((v) => v.toFixed(3))}`)).join(' '));
    return { de: achado.de.id, para: achado.para.id, pontos: rota.map((q): V3 => [q[0], q[1], q[2] - elev]) };
  }
  return null;
}
