/**
 * Espaço de um cômodo para receber móveis: faces de parede com o lado de dentro, zonas de porta e escada que ficam
 * livres, teste de encaixe de uma caixa e teste de passagem (de qualquer porta se chega às outras com 60 cm livres).
 */

import { comprimento, type GeometriaPavimento, type Trecho } from '../geometria.ts';
import type { Comodo, Ret } from '../tipos.ts';

/** Para onde a frente do móvel (ou o lado de dentro da parede) aponta: N = fundos do lote, S = rua. */
export type Frente = 'N' | 'S' | 'L' | 'O';
export const OPOSTA: Record<Frente, Frente> = { N: 'S', S: 'N', L: 'O', O: 'L' };

/** Meia espessura das paredes, do eixo à face acabada (m). */
export const MEIA_EXTERNA = 0.095;
export const MEIA_INTERNA = 0.065;
/** Metade da passagem mínima (m). */
const MEIA_PASSAGEM = 0.3;
const MALHA = 0.1;

export interface Movel {
  readonly familia: string;
  readonly ambiente: string;
  /** Centro em planta (m). */
  readonly x: number;
  readonly y: number;
  readonly frente: Frente;
  readonly L: number;
  readonly P: number;
  readonly valores?: Readonly<Record<string, number | string | boolean>>;
  /** Altura da base (m); `doTeto`: medida do teto para baixo até o topo da peça. */
  readonly z?: number;
  readonly doTeto?: number;
  /** Atrás dele não vai janela (TV, sofá, armário alto, cabeceira). */
  readonly cega?: boolean;
  /** Não ocupa o piso: tapete, luminária, espelho, armário aéreo, TV. */
  readonly solto?: boolean;
}

export interface Face {
  /** Lado de dentro. */
  readonly n: Frente;
  /** Coordenada da face acabada. */
  readonly fixo: number;
  de: number;
  ate: number;
  readonly externa: boolean;
  /** Na fachada da rua. */
  readonly daRua: boolean;
}

export const cruza = (a: Ret, b: Ret, folga = 0.004): boolean => a.x0 < b.x1 - folga && b.x0 < a.x1 - folga && a.y0 < b.y1 - folga && b.y0 < a.y1 - folga;
export const crescer = (r: Ret, f: number): Ret => ({ x0: r.x0 - f, y0: r.y0 - f, x1: r.x1 + f, y1: r.y1 + f });
const deitada = (f: Pick<Face, 'n'>): boolean => f.n === 'N' || f.n === 'S';

/** Caixa encostada na face: centro `s` ao longo dela, `L` de largura, `P` para dentro, a `afasta` da parede. */
export function naFace(f: Face, s: number, L: number, P: number, afasta = 0): Ret {
  const [a, b] = f.n === 'N' || f.n === 'L' ? [f.fixo + afasta, f.fixo + afasta + P] : [f.fixo - afasta - P, f.fixo - afasta];
  return deitada(f) ? { x0: s - L / 2, y0: a, x1: s + L / 2, y1: b } : { x0: a, y0: s - L / 2, x1: b, y1: s + L / 2 };
}

export function movel(ambiente: string, familia: string, r: Ret, frente: Frente, extra: Partial<Movel> = {}): Movel {
  const emPe = frente === 'L' || frente === 'O';
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  return { familia, ambiente, x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, frente, L: emPe ? h : w, P: emPe ? w : h, ...extra };
}

export const caixaDoMovel = (m: Movel): Ret => {
  const emPe = m.frente === 'L' || m.frente === 'O';
  const [w, h] = emPe ? [m.P, m.L] : [m.L, m.P];
  return { x0: m.x - w / 2, y0: m.y - h / 2, x1: m.x + w / 2, y1: m.y + h / 2 };
};

export class Espaco {
  readonly chave: string;
  readonly rets: readonly Ret[];
  readonly faces: Face[] = [];
  /** Zonas que ficam livres de móvel: giro das portas e um passo diante dos vãos. */
  readonly zonas: Ret[] = [];
  /** Centro da passagem diante de cada porta ou trecho aberto. */
  private readonly entradas: { x: number; y: number }[] = [];
  private readonly paredes: Ret[] = [];
  readonly moveis: Movel[] = [];
  private ocupado: Ret[] = [];

  constructor(
    readonly comodo: Comodo,
    g: Pick<GeometriaPavimento, 'trechos' | 'portas'>,
    abertos: ReadonlySet<string>,
    garagens: ReadonlySet<string>,
    vaoEscada: Ret | undefined,
    frenteRua: number,
  ) {
    this.chave = comodo.chave;
    this.rets = comodo.rets;
    const dentro = (x: number, y: number): boolean => this.rets.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);
    const doComodo = (t: Trecho): boolean => t.entre[0] === comodo.chave || t.entre[1] === comodo.chave;
    for (const t of g.trechos) {
      const h = Math.abs(t.a.y - t.b.y) < 1e-6;
      const meia = t.tipo === 'externa' ? MEIA_EXTERNA : MEIA_INTERNA;
      if (t.tipo !== 'aberta') {
        const faixa = h ? { x0: t.a.x - 0.04, y0: t.a.y - meia, x1: t.b.x + 0.04, y1: t.a.y + meia } : { x0: t.a.x - meia, y0: t.a.y - 0.04, x1: t.a.x + meia, y1: t.b.y + 0.04 };
        if (this.rets.some((r) => cruza(r, faixa))) this.paredes.push(faixa);
      }
      if (!doComodo(t)) continue;
      const mx = (t.a.x + t.b.x) / 2;
      const my = (t.a.y + t.b.y) / 2;
      const n: Frente = h ? (dentro(mx, my + 0.05) ? 'N' : 'S') : dentro(mx + 0.05, my) ? 'L' : 'O';
      const s = n === 'N' || n === 'L' ? 1 : -1;
      if (t.tipo === 'aberta') {
        if (t.entre.includes('exterior') && !abertos.has(comodo.chave)) continue;
        // Basta um ponto da abertura ficar livre: entra o meio.
        if (comprimento(t) >= 0.8) this.entradas.push(h ? { x: mx, y: my + s * 0.35 } : { x: mx + s * 0.35, y: my });
        continue;
      }
      const fixo = (h ? t.a.y : t.a.x) + s * meia;
      const [de, ate] = h ? [t.a.x, t.b.x] : [t.a.y, t.b.y];
      // Parede da garagem não recebe janela: para os móveis vale como parede interna.
      const outro = t.entre[0] === comodo.chave ? t.entre[1] : t.entre[0];
      const externa = t.tipo === 'externa' && !garagens.has(outro);
      const daRua = externa && h && n === 'N' && t.a.y <= frenteRua + 0.05;
      const igual = this.faces.find((f) => f.n === n && Math.abs(f.fixo - fixo) < 0.04 && f.externa === externa && (Math.abs(f.ate - de) < 0.01 || Math.abs(f.de - ate) < 0.01));
      if (igual) {
        igual.de = Math.min(igual.de, de);
        igual.ate = Math.max(igual.ate, ate);
      } else this.faces.push({ n, fixo, de, ate, externa, daRua });
    }
    for (const p of g.portas) {
      if (!doComodo(p.trecho)) continue;
      const t = p.trecho;
      const h = Math.abs(t.a.y - t.b.y) < 1e-6;
      const c = h ? { x: t.a.x + p.posicao, y: t.a.y } : { x: t.a.x, y: t.a.y + p.posicao };
      const s = h ? (dentro(c.x, c.y + 0.05) ? 1 : -1) : dentro(c.x + 0.05, c.y) ? 1 : -1;
      const outro = t.entre[0] === comodo.chave ? t.entre[1] : t.entre[0];
      const giraAqui = (p.tipo === 'interna' || p.tipo === 'banho') && p.destino === comodo.chave && !abertos.has(outro);
      const fundo = giraAqui ? p.largura + 0.12 : p.tipo === 'entrada' && comodo.uso !== 'servico' && comodo.uso !== 'cozinha' ? 1.0 : 0.75;
      const m = p.largura / 2 + 0.02;
      this.zonas.push(h ? { x0: c.x - m, x1: c.x + m, y0: s > 0 ? c.y : c.y - fundo, y1: s > 0 ? c.y + fundo : c.y } : { y0: c.y - m, y1: c.y + m, x0: s > 0 ? c.x : c.x - fundo, x1: s > 0 ? c.x + fundo : c.x });
      this.entradas.push(h ? { x: c.x, y: c.y + s * 0.45 } : { x: c.x + s * 0.45, y: c.y });
    }
    if (vaoEscada && this.rets.some((r) => cruza(r, vaoEscada, 0.05))) {
      this.paredes.push(vaoEscada);
      this.zonas.push({ x0: vaoEscada.x0, x1: vaoEscada.x1, y0: vaoEscada.y1, y1: vaoEscada.y1 + 1.0 });
      // O ponto de acesso à escada precisa cair dentro deste cômodo: salas em L contornam o vão só de um lado.
      const acesso = [vaoEscada.y1 + 0.4, vaoEscada.y1 + 0.25, vaoEscada.y1 + 0.55]
        .map((y) => {
          const faixas = this.rets
            .filter((r) => y > r.y0 && y < r.y1)
            .map((r): [number, number] => [Math.max(vaoEscada.x0, r.x0), Math.min(vaoEscada.x1, r.x1)])
            .filter(([a, b]) => b - a > 0.05)
            .sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
          return faixas[0] ? { x: (faixas[0][0] + faixas[0][1]) / 2, y } : null;
        })
        .find((p): p is { x: number; y: number } => p !== null);
      if (acesso) this.entradas.push(acesso);
    } else if (vaoEscada) {
      // O pé da escada pode cair no cômodo vizinho.
      const pe = { x0: vaoEscada.x0, x1: vaoEscada.x1, y0: vaoEscada.y1, y1: vaoEscada.y1 + 1.0 };
      if (this.rets.some((r) => cruza(r, pe, 0.05))) this.zonas.push(pe);
    }
  }

  /** Área do cômodo dentro da caixa cobre a caixa toda. */
  private contem(r: Ret): boolean {
    const alvo = (r.x1 - r.x0) * (r.y1 - r.y0);
    let soma = 0;
    for (const q of this.rets) soma += Math.max(0, Math.min(r.x1, q.x1) - Math.max(r.x0, q.x0)) * Math.max(0, Math.min(r.y1, q.y1) - Math.max(r.y0, q.y0));
    return soma >= alvo - 1e-4;
  }

  /** A caixa está no cômodo, fora das paredes, das zonas de porta e dos outros móveis. */
  cabe(r: Ret, o: { zonas?: boolean; moveis?: boolean } = {}): boolean {
    return (
      this.contem(r) &&
      !this.paredes.some((p) => cruza(p, r)) &&
      (o.zonas === false || !this.zonas.some((z) => cruza(z, r))) &&
      (o.moveis === false || !this.ocupado.some((m) => cruza(m, r)))
    );
  }

  /** Sem parede nem móvel na caixa, mesmo que ela passe para o cômodo aberto ao lado. */
  desimpedido(r: Ret): boolean {
    return !this.paredes.some((p) => cruza(p, r)) && !this.ocupado.some((m) => cruza(m, r));
  }

  por(...ms: Movel[]): void {
    for (const m of ms) {
      this.moveis.push(m);
      if (!m.solto) this.ocupado.push(caixaDoMovel(m));
    }
  }

  marca(): number {
    return this.moveis.length;
  }

  desfazer(ate: number): void {
    this.moveis.length = ate;
    this.ocupado = this.moveis.filter((m) => !m.solto).map(caixaDoMovel);
  }

  /** Põe as peças se todas couberem e a passagem continuar; senão, não muda nada. */
  tentar(...ms: Movel[]): boolean {
    const antes = this.marca();
    for (const m of ms) {
      if (!m.solto && !this.cabe(caixaDoMovel(m))) {
        this.desfazer(antes);
        return false;
      }
      this.por(m);
    }
    if (this.passa()) return true;
    this.desfazer(antes);
    return false;
  }

  /** De uma entrada do cômodo se chega a todas as outras. */
  passa(alvos: readonly { x: number; y: number }[] = []): boolean {
    const pontos = [...this.entradas, ...alvos];
    if (pontos.length < 2) return true;
    const x0 = Math.min(...this.rets.map((r) => r.x0));
    const y0 = Math.min(...this.rets.map((r) => r.y0));
    const nx = Math.ceil((Math.max(...this.rets.map((r) => r.x1)) - x0) / MALHA) + 1;
    const ny = Math.ceil((Math.max(...this.rets.map((r) => r.y1)) - y0) / MALHA) + 1;
    const livre = new Uint8Array(nx * ny);
    for (const r of this.rets) {
      for (let i = Math.max(0, Math.floor((r.x0 - x0) / MALHA)); i <= Math.min(nx - 1, Math.ceil((r.x1 - x0) / MALHA)); i++) {
        for (let j = Math.max(0, Math.floor((r.y0 - y0) / MALHA)); j <= Math.min(ny - 1, Math.ceil((r.y1 - y0) / MALHA)); j++) livre[j * nx + i] = 1;
      }
    }
    const fechar = (r: Ret, f: number): void => {
      const i0 = Math.max(0, Math.ceil((r.x0 - f - x0) / MALHA));
      const i1 = Math.min(nx - 1, Math.floor((r.x1 + f - x0) / MALHA));
      const j0 = Math.max(0, Math.ceil((r.y0 - f - y0) / MALHA));
      const j1 = Math.min(ny - 1, Math.floor((r.y1 + f - y0) / MALHA));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) livre[j * nx + i] = 0;
    };
    const acharCelula = (q: { x: number; y: number }): number => {
      const ci = Math.round((q.x - x0) / MALHA);
      const cj = Math.round((q.y - y0) / MALHA);
      let melhor = -1;
      let dist = 4.6;
      for (let j = Math.max(0, cj - 4); j <= Math.min(ny - 1, cj + 4); j++) {
        for (let i = Math.max(0, ci - 4); i <= Math.min(nx - 1, ci + 4); i++) {
          const d = Math.hypot(i - ci, j - cj);
          if (livre[j * nx + i] && d < dist) {
            dist = d;
            melhor = j * nx + i;
          }
        }
      }
      return melhor;
    };
    for (const p of this.paredes) fechar(p, MEIA_PASSAGEM - 0.02);
    // Componentes já separados pela própria planta (escada, lavabo, hall aberto no meio) não são grudados por móvel:
    // cada um mantém as suas entradas ligadas entre si.
    const celBase = pontos.map(acharCelula);
    const vistosBase = new Uint8Array(livre.length);
    const agrupado = new Array<boolean>(pontos.length).fill(false);
    const grupos: number[][] = [];
    for (let i = 0; i < pontos.length; i++) {
      if (agrupado[i]) continue;
      const inicio = celBase[i]!;
      if (inicio >= 0 && !vistosBase[inicio]) {
        const fila = [inicio];
        vistosBase[inicio] = 1;
        while (fila.length) {
          const c = fila.pop()!;
          const ci = c % nx;
          for (const v of [ci > 0 ? c - 1 : -1, ci < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
            if (v >= 0 && v < livre.length && livre[v] === 1 && !vistosBase[v]) {
              vistosBase[v] = 1;
              fila.push(v);
            }
          }
        }
      }
      const grupo: number[] = [];
      for (let j = 0; j < pontos.length; j++) {
        if (agrupado[j]) continue;
        if (celBase[j] === inicio || (inicio >= 0 && celBase[j]! >= 0 && vistosBase[celBase[j]!])) {
          agrupado[j] = true;
          grupo.push(j);
        }
      }
      grupos.push(grupo);
    }
    for (const m of this.ocupado) fechar(m, MEIA_PASSAGEM - 0.02);
    const cel = pontos.map(acharCelula);
    if (cel.some((c) => c < 0)) return false;
    for (const grupo of grupos) {
      if (grupo.length < 2) continue;
      const vistos = new Uint8Array(livre.length);
      const fila = [cel[grupo[0]!]!];
      vistos[cel[grupo[0]!]!] = 1;
      while (fila.length) {
        const c = fila.pop()!;
        const ci = c % nx;
        for (const v of [ci > 0 ? c - 1 : -1, ci < nx - 1 ? c + 1 : -1, c - nx, c + nx]) {
          if (v >= 0 && v < livre.length && livre[v] === 1 && !vistos[v]) {
            vistos[v] = 1;
            fila.push(v);
          }
        }
      }
      if (grupo.some((k) => !vistos[cel[k]!])) return false;
    }
    return true;
  }

  /** Intervalos da face em que uma caixa de `P` de fundo encosta sem conflito. */
  livres(f: Face, P: number, minimo: number): [number, number][] {
    const passo = 0.05;
    const out: [number, number][] = [];
    let ini: number | null = null;
    const n = Math.floor((f.ate - f.de) / passo + 1e-6);
    for (let k = 0; k <= n; k++) {
      const s = f.de + (k + 0.5) * passo;
      const ok = k < n && this.cabe(naFace(f, s, passo - 0.002, P));
      if (ok && ini === null) ini = f.de + k * passo;
      if (!ok && ini !== null) {
        out.push([ini, f.de + k * passo]);
        ini = null;
      }
    }
    return out.filter(([a, b]) => b - a >= minimo - 1e-6);
  }

  /** Distância livre da face até a parede oposta, na posição `s`. */
  fundoAte(f: Face, s: number): number {
    const max = 12;
    let d = 0.5;
    while (d < max && this.contemPonto(f, s, d) && !this.paredes.some((p) => cruza(p, naFace(f, s, 0.1, 0.05, d)))) d += 0.05;
    return d;
  }

  private contemPonto(f: Face, s: number, d: number): boolean {
    const r = naFace(f, s, 0.02, 0.02, d);
    const x = (r.x0 + r.x1) / 2;
    const y = (r.y0 + r.y1) / 2;
    return this.rets.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1);
  }

  /** Sobra parede externa de pelo menos `largura` sem móvel alto encostado: há onde abrir a janela. */
  temOndeAbrir(largura: number): boolean {
    const cegos = this.moveis.filter((m) => m.cega).map(caixaDoMovel);
    return this.faces
      .filter((f) => f.externa)
      .some((f) => {
        const cortes = [
          ...cegos.filter((c) => cruza(c, naFace(f, (f.de + f.ate) / 2, f.ate - f.de, 0.2))).map((c) => (deitada(f) ? [c.x0, c.x1] : [c.y0, c.y1])),
          ...this.zonas.filter((c) => cruza(c, naFace(f, (f.de + f.ate) / 2, f.ate - f.de, 0.1))).map((c) => (deitada(f) ? [c.x0, c.x1] : [c.y0, c.y1])),
        ].sort((a, b) => a[0]! - b[0]!);
        let cursor = f.de + 0.15;
        for (const [a, b] of [...cortes, [f.ate - 0.15, f.ate]] as [number, number][]) {
          if (a - cursor >= largura) return true;
          cursor = Math.max(cursor, b);
        }
        return false;
      });
  }

  /** Área do maior retângulo do cômodo sem nenhum móvel no piso (m²). */
  maiorVazio(): number {
    const passo = 0.3;
    const x0 = Math.min(...this.rets.map((r) => r.x0));
    const y0 = Math.min(...this.rets.map((r) => r.y0));
    const nx = Math.floor((Math.max(...this.rets.map((r) => r.x1)) - x0) / passo);
    const ny = Math.floor((Math.max(...this.rets.map((r) => r.y1)) - y0) / passo);
    const altura = new Array<number>(nx).fill(0);
    let maior = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const q = { x0: x0 + i * passo, x1: x0 + (i + 1) * passo, y0: y0 + j * passo, y1: y0 + (j + 1) * passo };
        altura[i] = this.contem(q) && !this.ocupado.some((m) => cruza(m, q, 0.05)) ? altura[i]! + 1 : 0;
      }
      for (let i = 0; i < nx; i++) {
        let h = altura[i]!;
        for (let k = i; k < nx && h > 0; k++) {
          h = Math.min(h, altura[k]!);
          // Faixa estreita é passagem, não vazio.
          if (Math.min(h, k - i + 1) * passo >= 1.7) maior = Math.max(maior, h * (k - i + 1) * passo * passo);
        }
      }
    }
    return maior;
  }

  /** Maior retângulo do cômodo (entre os dele e as uniões de dois vizinhos do mesmo lado). */
  principal(): Ret {
    const xs = [...new Set(this.rets.flatMap((r) => [r.x0, r.x1]))];
    const ys = [...new Set(this.rets.flatMap((r) => [r.y0, r.y1]))];
    let melhor = this.rets[0]!;
    let area = 0;
    for (const x0 of xs) for (const x1 of xs) for (const y0 of ys) for (const y1 of ys) {
      const a = (x1 - x0) * (y1 - y0);
      if (x1 <= x0 || y1 <= y0 || a <= area) continue;
      if (this.contem({ x0, y0, x1, y1 })) {
        area = a;
        melhor = { x0, y0, x1, y1 };
      }
    }
    return melhor;
  }
}
