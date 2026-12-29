/**
 * Confere o desenho 2D contra a silhueta do modelo 3D, na fachada (direção 0) e na planta, em três medidas: sobreposição
 * das silhuetas, traço fora da silhueta e partes soltas. Comprimentos relativos à maior dimensão da planta.
 */
import type { Vec2 } from '@hestia/geom';
import { carregarPlanta, type Planta3d } from './malha.mts';
import { fechamento, gradeVazia, lateral, morfologia, rasterizar, TOPO, type Grade } from './vista.mts';

const LADO = 300;
/** Vãos de folhagem menores que isto contam como cheios; é também a tolerância do traço fora da silhueta. */
const FOLGA = 0.03;

export interface Medida {
  /** Área comum sobre área total das duas silhuetas, de 0 a 1. */
  sobreposicao: number;
  /** Fração do comprimento de traço além da tolerância fora da silhueta. */
  fora: number;
  /** Fração do desenho que não se liga à parte principal. */
  solta: number;
}

interface VistaCrua {
  m: number[][];
  l: number[][];
  i: number[][];
}

function preencher(g: Grade, anel: Vec2[]): void {
  for (let y = 0; y < g.h; y++) {
    const xs: number[] = [];
    anel.forEach((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      if (a.y > y + 0.5 !== b.y > y + 0.5) xs.push(a.x + ((y + 0.5 - a.y) / (b.y - a.y)) * (b.x - a.x));
    });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) g.dado.fill(1, y * g.w + Math.max(0, Math.round(xs[i]!)), y * g.w + Math.min(g.w, Math.round(xs[i + 1]!)));
  }
}

const amostras = (linha: Vec2[]): Vec2[] =>
  linha.slice(1).flatMap((b, i) => {
    const a = linha[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
  });

/** Maior parte ligada (vizinhança de 8) sobre o total de pixels marcados. */
function fracaoSolta(g: Grade): number {
  const visto = new Uint8Array(g.dado.length);
  let total = 0;
  let maior = 0;
  for (let i = 0; i < g.dado.length; i++) {
    if (!g.dado[i] || visto[i]) continue;
    const pilha = [i];
    visto[i] = 1;
    let n = 0;
    while (pilha.length) {
      const j = pilha.pop()!;
      n++;
      for (const dy of [-g.w, 0, g.w]) {
        for (const dx of [-1, 0, 1]) {
          const k = j + dy + dx;
          if (k >= 0 && k < g.dado.length && g.dado[k] && !visto[k]) {
            visto[k] = 1;
            pilha.push(k);
          }
        }
      }
    }
    total += n;
    maior = Math.max(maior, n);
  }
  return total ? 1 - maior / total : 1;
}

function medirVista(p: Planta3d, d: VistaCrua, topo: boolean): Medida {
  const v = topo ? TOPO : lateral(0);
  const H = p.g.boundsMax[2];
  const R = Math.max(...[p.g.boundsMin[0], p.g.boundsMin[1], p.g.boundsMax[0], p.g.boundsMax[1]].map(Math.abs)) * 1.5;
  const k = LADO / Math.max(H, p.sp.diametroCopaM);
  const real = gradeVazia(-R, topo ? -R : -0.05 * H, R, topo ? R : H * 1.1, k);
  for (const q of p.pecas) rasterizar(p, v, real, q.tris, q.slot === 'folha' || q.slot === 'flor' ? p.texturas[q.slot] : undefined);
  // o mesmo enquadramento que o gerador usou: largura e altura (lado) ou raio máximo (planta) da própria planta
  let x0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let raio = 0;
  real.dado.forEach((on, i) => {
    if (!on) return;
    const x = (i % real.w) / k + real.x0;
    const y = Math.floor(i / real.w) / k + real.y0;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
    raio = Math.max(raio, Math.hypot(x, y));
  });
  const paraGrade = (a: number[]): Vec2[] =>
    Array.from({ length: a.length / 2 }, (_, j) => {
      const x = a[2 * j]! / 1000;
      const y = a[2 * j + 1]! / 1000;
      const m = topo ? { x: x * 2 * raio, y: y * 2 * raio } : { x: (x0 + x1) / 2 + x * (x1 - x0), y: y * y1 };
      return { x: (m.x - real.x0) * k, y: (m.y - real.y0) * k };
    });
  const r = Math.round(FOLGA * LADO);
  const desenho: Grade = { ...real, dado: new Uint8Array(real.dado.length) };
  for (const a of d.m) preencher(desenho, paraGrade(a));
  const tracos = [...d.l, ...d.i].map((a) => amostras(paraGrade(a)));
  const perto = morfologia(real, r, 1);
  let fora = 0;
  let n = 0;
  for (const linha of tracos) {
    for (const q of linha) {
      const i = Math.round(q.y) * real.w + Math.round(q.x);
      desenho.dado[i] = 1;
      n++;
      if (!perto.dado[i]) fora++;
    }
  }
  const a = fechamento(real, r);
  const b = fechamento(desenho, r);
  let comum = 0;
  let uniao = 0;
  a.dado.forEach((on, i) => {
    if (on && b.dado[i]) comum++;
    if (on || b.dado[i]) uniao++;
  });
  return { sobreposicao: comum / uniao, fora: fora / Math.max(1, n), solta: fracaoSolta(morfologia(desenho, Math.ceil(r / 2), 1)) };
}

export function medirDesenho(especieId: string, texto: string): { fachada: Medida; planta: Medida } {
  const p = carregarPlanta(especieId);
  const d = JSON.parse(texto) as { cheio: { topo: VistaCrua; lados: VistaCrua[] } };
  return { fachada: medirVista(p, d.cheio.lados[0]!, false), planta: medirVista(p, d.cheio.topo, true) };
}
