import { isComponent, levelElevation, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { atravessaDeTraves, noPrisma, pilaresEVigas, type PrismaEstrutural } from './estruturaDaRota.ts';
import { lajesEstruturais, paredesComVaos, pontoNaLaje } from './lajeSobre.ts';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * Onde um eletroduto de raio dado pode passar (cotas absolutas): dentro do concreto da laje com cobrimento e longe da borda dos
 * furos, dentro de parede sem vão, ou no contrapiso do pavimento mais baixo; fora dos pilares, das outras caixas e sem encostar nos
 * eletrodutos já lançados; nas vigas, só de passagem.
 */

/** Cobrimento mínimo (m) entre o tubo e a face da laje ou da parede. */
export const COBRIMENTO_DA_ROTA_M = 0.012;
/** Altura (m) das entradas laterais da caixa de teto sobre a face inferior do concreto: o tubo pode correr nessa cota. */
const EIXO_NA_CAIXA_DE_TETO_M = 0.02;
/** Distância mínima (m) do tubo à borda de um furo da laje (escada, claraboia). */
export const DISTANCIA_DO_VAO_M = 0.05;
const FOLGA_ENTRE_TUBOS_M = 0.003;
/** Custo extra por metro dentro do corpo da viga abaixo da laje: alto, para qualquer contorno razoável ser preferido. */
const CUSTO_NA_VIGA = 40;
const CUSTO_NA_VIGA_DA_LAJE = 1.5;

export interface Capsula { a: V3; b: V3; r: number }

interface Caixote { min: V3; max: V3 }

const CONDUTO = /^fam_(eletrica_(tubo|curva|luva)|eletroduto)/;
const CELULA = 0.25;

export interface OpcoesEspaco {
  /** Modelo com os pilares e vigas, quando não estão no próprio projeto. */
  estrutura?: Project;
  /** Proíbe o corpo da viga abaixo da laje (para provar se há outro caminho). */
  semViga?: boolean;
}

export class EspacoDaRota {
  readonly lajes;
  readonly paredes;
  /** Caixas em planta [x0, x1, y0, y1] de cada parede e laje, para descartar depressa o que está longe. */
  private readonly emParede: number[][];
  private readonly emLaje: number[][];
  readonly pilares: PrismaEstrutural[];
  readonly vigas: PrismaEstrutural[];
  private readonly grade = new Map<number, Capsula[]>();
  private readonly caixotes = new Map<number, Caixote[]>();
  private readonly piso: number;
  private readonly semViga: boolean;

  constructor(p: Project, readonly raio: number, op: OpcoesEspaco = {}) {
    this.lajes = lajesEstruturais(p);
    this.paredes = paredesComVaos(p);
    const est = pilaresEVigas(op.estrutura ?? p);
    this.pilares = est.pilares;
    this.vigas = est.vigas;
    const caixa = (pts: readonly { x: number; y: number }[], folga: number): number[] => [Math.min(...pts.map((q) => q.x)) - folga, Math.max(...pts.map((q) => q.x)) + folga, Math.min(...pts.map((q) => q.y)) - folga, Math.max(...pts.map((q) => q.y)) + folga];
    this.emParede = this.paredes.map((w) => caixa([w.m.ponto(0, 0), w.m.ponto(w.m.comprimento, 0)], w.m.meia + 0.05));
    this.emLaje = this.lajes.map((f) => caixa(f.slab.boundary, 0));
    this.semViga = op.semViga === true;
    this.piso = Math.min(...p.levels.map((l) => l.elevation));
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e)) continue;
      const portas = (resolverComponente(p, e).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
      if (portas.length === 0) continue;
      const base = levelElevation(p, e.levelId);
      const pts = portas.map((l) => ({ m: ligacaoNoMundo(l, e).posicaoMundo, r: l.diametro / 2 }));
      if (CONDUTO.test(e.familyId)) {
        const [u, v] = pts;
        if (u && v) this.porCapsula({ a: [u.m[0]!, u.m[1]!, u.m[2]! + base], b: [v.m[0]!, v.m[1]!, v.m[2]! + base], r: u.r });
      } else if (pts.length > 1) {
        const faixa = (k: number): [number, number] => [Math.min(...pts.map((q) => q.m[k]!)), Math.max(...pts.map((q) => q.m[k]!))];
        const [x, y, z] = [faixa(0), faixa(1), faixa(2)];
        // Um pouco para dentro das entradas: o tubo encosta nelas, não no miolo da caixa.
        const enc = (f: [number, number], extra: number): [number, number] => (f[1] - f[0] > 0.03 ? [f[0] + 0.012, f[1] - 0.012] : [f[0] - extra, f[1] + extra]);
        const [ex, ey, ez] = [enc(x, 0.01), enc(y, 0.01), enc(z, 0.01)];
        this.porCaixote({ min: [ex[0], ey[0], ez[0] + base], max: [ex[1], ey[1], ez[1] + base] });
      }
    }
  }

  private chave(i: number, j: number, k: number): number {
    return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);
  }

  /** As células que o sólido (inflado do raio deste tubo) toca. */
  private celulas(min: readonly number[], max: readonly number[], folga: number, visitar: (chave: number) => void): void {
    const faixa = (k: number): [number, number] => [Math.floor((min[k]! - folga) / CELULA), Math.floor((max[k]! + folga) / CELULA)];
    const [x, y, z] = [faixa(0), faixa(1), faixa(2)];
    for (let i = x[0]; i <= x[1]; i++) for (let j = y[0]; j <= y[1]; j++) for (let k = z[0]; k <= z[1]; k++) visitar(this.chave(i, j, k));
  }

  private porCaixote(c: Caixote): void {
    this.celulas(c.min, c.max, this.raio + 0.01, (chave) => (this.caixotes.get(chave) ?? this.caixotes.set(chave, []).get(chave)!).push(c));
  }

  porCapsula(c: Capsula): void {
    // Em pedaços, para um tubo comprido em diagonal não ocupar o retângulo inteiro.
    const l = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]);
    const n = Math.max(1, Math.ceil(l / CELULA));
    const usadas = new Set<number>();
    for (let i = 0; i < n; i++) {
      const u = c.a.map((v, k) => v + (c.b[k]! - v) * (i / n));
      const w = c.a.map((v, k) => v + (c.b[k]! - v) * ((i + 1) / n));
      this.celulas([0, 1, 2].map((k) => Math.min(u[k]!, w[k]!)), [0, 1, 2].map((k) => Math.max(u[k]!, w[k]!)), c.r + this.raio + 0.01, (chave) => {
        if (usadas.has(chave)) return;
        usadas.add(chave);
        (this.grade.get(chave) ?? this.grade.set(chave, []).get(chave)!).push(c);
      });
    }
  }

  /** Cota mínima e máxima do eixo na laje de faixa estrutural `f`. */
  faixaNaLaje(f: { estruturaFundo: number; estruturaTopo: number }): [number, number] {
    const margem = this.raio + COBRIMENTO_DA_ROTA_M;
    return [f.estruturaFundo + Math.max(this.raio + 0.002, Math.min(margem, EIXO_NA_CAIXA_DE_TETO_M)), f.estruturaTopo - margem];
  }

  /** Dentro da construção com cobrimento (laje, parede ou contrapiso). */
  embutido(x: number, y: number, z: number): boolean {
    const margem = this.raio + COBRIMENTO_DA_ROTA_M;
    for (let n = 0; n < this.lajes.length; n++) {
      const f = this.lajes[n]!;
      if (fora(this.emLaje[n]!, x, y)) continue;
      const [zMin, zMax] = this.faixaNaLaje(f);
      if (z < zMin - 1e-6 || z > zMax + 1e-6 || !pontoNaLaje(f.slab, { x, y })) continue;
      if (f.slab.holes.every((h) => distanciaAoAnel(x, y, h) >= this.raio + DISTANCIA_DO_VAO_M)) return true;
    }
    let naParede = false;
    for (let n = 0; n < this.paredes.length; n++) {
      const w = this.paredes[n]!;
      if (fora(this.emParede[n]!, x, y)) continue;
      if (z < w.z0 - 0.3 || z > w.z1 + 0.4) continue;
      const { t, s } = w.m.proj({ x, y });
      if (t < -0.02 || t > w.m.comprimento + 0.02 || Math.abs(s) > w.m.meia - margem + 1e-6) continue;
      if (w.vaos.some((v) => Math.abs(t - v.s) < v.meia + this.raio && z > v.z0 - this.raio && z < v.z1 + this.raio)) return false;
      naParede = true;
    }
    if (naParede) return true;
    return z <= this.piso - margem && z >= this.piso - 0.2;
  }

  /** Livre de pilar, de outra caixa e de outro eletroduto. */
  livre(x: number, y: number, z: number): boolean {
    for (const s of this.pilares) if (noPrisma(s, x, y, z, this.raio + 0.004)) return false;
    const r = this.raio;
    const aqui = this.chave(Math.floor(x / CELULA), Math.floor(y / CELULA), Math.floor(z / CELULA));
    for (const c of this.caixotes.get(aqui) ?? []) {
      if (x > c.min[0] - r && x < c.max[0] + r && y > c.min[1] - r && y < c.max[1] + r && z > c.min[2] - r && z < c.max[2] + r) return false;
    }
    const l = this.grade.get(aqui);
    if (l) for (const c of l) if (distanciaAoSegmento(x, y, z, c.a, c.b) < c.r + r + FOLGA_ENTRE_TUBOS_M) return false;
    return true;
  }

  naViga(x: number, y: number, z: number): boolean {
    for (const v of this.vigas) if (noPrisma(v, x, y, z, this.raio)) return true;
    return false;
  }

  /** Custo extra por metro neste ponto, andando de `a` para `b`; `Infinity` quando a viga não permite. */
  custoNaViga(x: number, y: number, z: number, a: V3, b: V3): number {
    let extra = 0;
    for (const v of this.vigas) {
      if (!noPrisma(v, x, y, z, this.raio)) continue;
      if (!atravessaDeTraves(v, a, b)) return Infinity;
      const naLaje = this.lajes.some((f) => z >= f.estruturaFundo && z <= f.estruturaTopo && pontoNaLaje(f.slab, { x, y }));
      if (!naLaje && this.semViga) return Infinity;
      extra = Math.max(extra, naLaje ? CUSTO_NA_VIGA_DA_LAJE : CUSTO_NA_VIGA);
    }
    return extra;
  }

  /** Custo (comprimento + pena de viga) do trecho reto, conferido a cada 2 cm; `Infinity` se não couber. */
  custoDoTrecho(a: V3, b: V3): number {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.ceil(l / 0.02));
    let custo = l;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const z = a[2] + (b[2] - a[2]) * t;
      if (!this.embutido(x, y, z) || !this.livre(x, y, z)) return Infinity;
      const v = this.custoNaViga(x, y, z, a, b);
      if (v === Infinity) return Infinity;
      custo += (v * l) / (n + 1);
    }
    return custo;
  }
}

const fora = (c: readonly number[], x: number, y: number): boolean => x < c[0]! || x > c[1]! || y < c[2]! || y > c[3]!;

function distanciaAoAnel(x: number, y: number, anel: readonly { x: number; y: number }[]): number {
  let d = Infinity;
  for (let i = 0; i < anel.length; i++) {
    const u = anel[i]!;
    const v = anel[(i + 1) % anel.length]!;
    const dx = v.x - u.x;
    const dy = v.y - u.y;
    const t = Math.max(0, Math.min(1, ((x - u.x) * dx + (y - u.y) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(x - u.x - dx * t, y - u.y - dy * t));
  }
  return d;
}

export function distanciaAoSegmento(x: number, y: number, z: number, a: V3, b: V3): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t);
}

