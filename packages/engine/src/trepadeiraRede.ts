/**
 * Rede de ramos da trepadeira no plano da face: coordenadas (u ao longo do eixo da parede, z a partir da base).
 * Os ramos são uma floresta de caminhos mais curtos num reticulado irregular: nascem no pé, sobem com sinuosidade,
 * dividem-se, afinam para a ponta e contornam os vãos (nenhum trecho atravessa uma abertura com a sua folga).
 * Tudo sai da semente: o mesmo pedido dá sempre a mesma rede, e a cobertura de folhas não a altera.
 */

export interface VaoDaFace {
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

export interface TrechoRamo {
  u0: number;
  z0: number;
  u1: number;
  z1: number;
  /** Raio no começo (lado do pé) e na ponta (m). */
  r0: number;
  r1: number;
}

export interface PedidoRede {
  l0: number;
  l1: number;
  altura: number;
  vaos: readonly VaoDaFace[];
  semente: number;
  /** Passo do reticulado e lado do quadro que ganha uma ponta (m). */
  passo: number;
  quadroDaPonta: number;
}

/** Sorteio estável em [0, 1) a partir de inteiros: não depende da ordem em que é chamado. */
export function sorteio(semente: number, a: number, b = 0): number {
  let h = Math.imul((semente | 0) ^ 0x2545f491, 0x9e3779b1) ^ Math.imul((a | 0) + 0x7f4a7c15, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae3d) ^ Math.imul((b | 0) + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 13), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 16), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function suave(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Ruído suave em [0, 1]. */
export function ruido(semente: number, x: number, y = 0): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = suave(x - i);
  const fy = suave(y - j);
  const a = sorteio(semente, i, j);
  const b = sorteio(semente, i + 1, j);
  const c = sorteio(semente, i, j + 1);
  const d = sorteio(semente, i + 1, j + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/** Altura até onde a folhagem cheia chega em cada ponto: a borda de cima é irregular, nunca uma reta. */
export function topoIrregular(semente: number, u: number, altura: number): number {
  const amp = Math.min(0.45, altura * 0.16);
  return altura - amp * (0.7 * ruido(semente ^ 0x51a7, u * 1.4) + 0.3 * ruido(semente ^ 0x9d13, u * 4.5));
}

/** Quanto a folhagem recua de uma borda lateral (fim da faixa ou quina de vão) numa dada altura: franja irregular. */
export function recuoLateral(semente: number, lado: number, z: number, largura: number): number {
  const amp = Math.min(0.26, largura * 0.07);
  const n = 0.65 * ruido(semente ^ 0x6b21, lado * 17, z * 2.6) + 0.35 * ruido(semente ^ 0x1c4f, lado * 29, z * 8);
  return amp * Math.max(0, n - 0.2) * 1.5;
}

export function dentroDoVao(vaos: readonly VaoDaFace[], u: number, z: number, folga: number): boolean {
  for (const v of vaos) if (u > v.u0 - folga && u < v.u1 + folga && z > v.z0 - folga && z < v.z1 + folga) return true;
  return false;
}

/** O segmento passa por dentro de algum vão aumentado de `folga`? (recorte de segmento contra retângulo) */
export function cruzaVao(vaos: readonly VaoDaFace[], u0: number, z0: number, u1: number, z1: number, folga: number): boolean {
  const du = u1 - u0;
  const dz = z1 - z0;
  for (const v of vaos) {
    let t0 = 0;
    let t1 = 1;
    let fora = false;
    const lados: Array<[number, number]> = [
      [-du, u0 - (v.u0 - folga)],
      [du, v.u1 + folga - u0],
      [-dz, z0 - (v.z0 - folga)],
      [dz, v.z1 + folga - z0],
    ];
    for (const [p, q] of lados) {
      if (Math.abs(p) < 1e-12) {
        if (q <= 0) fora = true;
        continue;
      }
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
    if (!fora && t1 - t0 > 1e-9) return true;
  }
  return false;
}

/** Fila de prioridade mínima (custo, nó). */
class Fila {
  private c: number[] = [];
  private n: number[] = [];
  get vazia(): boolean {
    return this.c.length === 0;
  }
  por(custo: number, no: number): void {
    let i = this.c.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.c[p]! <= custo) break;
      this.c[i] = this.c[p]!;
      this.n[i] = this.n[p]!;
      i = p;
    }
    this.c[i] = custo;
    this.n[i] = no;
  }
  tirar(): number {
    const topo = this.n[0]!;
    const custo = this.c.pop()!;
    const no = this.n.pop()!;
    const len = this.c.length;
    if (len > 0) {
      let i = 0;
      for (;;) {
        let f = 2 * i + 1;
        if (f >= len) break;
        if (f + 1 < len && this.c[f + 1]! < this.c[f]!) f += 1;
        if (this.c[f]! >= custo) break;
        this.c[i] = this.c[f]!;
        this.n[i] = this.n[f]!;
        i = f;
      }
      this.c[i] = custo;
      this.n[i] = no;
    }
    return topo;
  }
}

export function redeDeRamos(q: PedidoRede, folga: number): TrechoRamo[] {
  const { l0, l1, altura, vaos, semente, passo } = q;
  const largura = l1 - l0;
  if (largura <= 1e-3 || altura <= 1e-3) return [];
  const nx = Math.max(1, Math.ceil(largura / passo)) + 1;
  const nz = Math.max(1, Math.ceil(altura / passo)) + 1;
  const total = nx * nz;
  const hu = largura / (nx - 1);
  const hz = altura / (nz - 1);
  const margem = folga + 0.012;
  const U = new Float64Array(total);
  const Z = new Float64Array(total);
  const vale = new Uint8Array(total);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const u = Math.min(l1 - 0.015, Math.max(l0 + 0.015, l0 + (i + (sorteio(semente, k, 1) - 0.5) * 0.75) * hu));
      const z = j === 0 ? 0 : Math.min(altura - 0.015, (j + (sorteio(semente, k, 2) - 0.5) * 0.75) * hz);
      U[k] = u;
      Z[k] = z;
      vale[k] = dentroDoVao(vaos, u, z, margem) ? 0 : 1;
    }
  }

  // Pés: um caule a cada ~0,8 m no rodapé. // units-ok: comentário do código, não é texto de interface
  const custo = new Float64Array(total).fill(Infinity);
  const pai = new Int32Array(total).fill(-1);
  const fila = new Fila();
  const cadaPe = Math.max(1, Math.round(0.8 / hu));
  const desloc = Math.floor(sorteio(semente, 7, 3) * cadaPe);
  for (let i = 0; i < nx; i++) {
    if ((i + desloc) % cadaPe !== 0 && nx > cadaPe) continue;
    if (!vale[i]) continue;
    custo[i] = sorteio(semente, i, 4) * passo;
    fila.por(custo[i]!, i);
  }
  const ordem: number[] = [];
  const feito = new Uint8Array(total);
  while (!fila.vazia) {
    const a = fila.tirar();
    if (feito[a]) continue;
    feito[a] = 1;
    ordem.push(a);
    const ai = a % nx;
    const aj = (a - ai) / nx;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const i = ai + di;
        const j = aj + dj;
        if ((!di && !dj) || i < 0 || j < 0 || i >= nx || j >= nz || j === 0) continue;
        const b = j * nx + i;
        if (!vale[b] || feito[b]) continue;
        const du = U[b]! - U[a]!;
        const dz = Z[b]! - Z[a]!;
        const comp = Math.hypot(du, dz);
        // Subir custa pouco, andar de lado custa mais e descer muito mais: os caules crescem para cima.
        const rumo = dj > 0 ? (di ? 1.12 : 1) : dj === 0 ? 1.75 : 3.6;
        const c = custo[a]! + comp * rumo * (1 + 2.2 * sorteio(semente, Math.min(a, b), Math.max(a, b)));
        if (c >= custo[b]! || cruzaVao(vaos, U[a]!, Z[a]!, U[b]!, Z[b]!, folga + 0.004)) continue;
        custo[b] = c;
        pai[b] = a;
        fila.por(c, b);
      }
    }
  }

  // Uma ponta por quadro da face, abaixo da borda irregular.
  const lado = q.quadroDaPonta;
  const pontas = new Map<number, { no: number; p: number }>();
  for (const k of ordem) {
    // As pontas param um pouco acima da borda cheia: o resto da altura fica ao alcance dos cabinhos.
    if (Z[k]! > (altura + topoIrregular(semente, U[k]!, altura)) / 2) continue;
    const chave = Math.floor((U[k]! - l0) / lado) * 4096 + Math.floor(Z[k]! / lado);
    const p = sorteio(semente, k, 5);
    const atual = pontas.get(chave);
    if (!atual || p > atual.p) pontas.set(chave, { no: k, p });
  }
  const usado = new Uint8Array(total);
  const fluxo = new Float64Array(total);
  for (const { no } of pontas.values()) {
    fluxo[no]! += 1;
    for (let k = no; k >= 0 && !usado[k]; k = pai[k]!) usado[k] = 1;
  }
  for (let o = ordem.length - 1; o >= 0; o--) {
    const k = ordem[o]!;
    if (usado[k] && pai[k]! >= 0) fluxo[pai[k]!]! += fluxo[k]!;
  }

  // Alisamento: cada nó interno puxa para o pai e para o filho mais grosso, sem entrar em vão.
  const filho = new Int32Array(total).fill(-1);
  for (const k of ordem) {
    const p = pai[k]!;
    if (usado[k] && p >= 0 && (filho[p]! < 0 || fluxo[k]! > fluxo[filho[p]!]!)) filho[p] = k;
  }
  const su = Float64Array.from(U);
  const sz = Float64Array.from(Z);
  for (const k of ordem) {
    const p = pai[k]!;
    const f = filho[k]!;
    if (!usado[k] || p < 0 || f < 0) continue;
    const u = 0.5 * U[k]! + 0.25 * (U[p]! + U[f]!);
    const z = 0.5 * Z[k]! + 0.25 * (Z[p]! + Z[f]!);
    if (dentroDoVao(vaos, u, z, margem)) continue;
    su[k] = u;
    sz[k] = z;
  }

  const raio = (k: number): number => Math.min(0.022, 0.0028 * Math.sqrt(Math.max(1, fluxo[k]!)));
  const out: TrechoRamo[] = [];
  for (const k of ordem) {
    const p = pai[k]!;
    if (!usado[k] || p < 0) continue;
    let au = su[p]!;
    let az = sz[p]!;
    let bu = su[k]!;
    let bz = sz[k]!;
    // O alisamento de dois vizinhos pode fazer a corda raspar a quina do vão: nesse caso vale o traçado original.
    if (cruzaVao(vaos, au, az, bu, bz, folga)) {
      au = U[p]!;
      az = Z[p]!;
      bu = U[k]!;
      bz = Z[k]!;
      su[k] = bu;
      sz[k] = bz;
    }
    const r1 = filho[k]! >= 0 ? raio(k) : 0.0018;
    out.push({ u0: au, z0: az, u1: bu, z1: bz, r0: Math.min(raio(p), raio(k) * 1.25), r1 });
  }
  return out;
}
