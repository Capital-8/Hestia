import { ligacoesDoComponenteNoMundo, type ResolucaoFamilia } from '@hestia/engine';
import type { Component } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { StrokeOp } from './types.ts';
import { faixasDosParalelos, PASSO_PARALELOS_MM } from './planEletrodutoParalelos.ts';

/*
 * Eletroduto da planta elétrica: uma linha só, de cor própria, que vai de ligação a ligação de cada peça. Como as peças
 * vizinhas compartilham a ligação, a linha sai sem falha nem degrau (curvas em plano vertical, luvas e emendas inclusive).
 */

export const COR_ELETRODUTO = '#d9730d';
export const TRACO_ELETRODUTO_MM = 0.4;
export const PAPEL_ELETRODUTO = 'eletroduto';
/** Abaixo disto (m) as duas pontas são o mesmo ponto em planta: subida ou descida, que não vira traço. */
const MESMO_PONTO_M = 1e-3;

const dist = (a: Vec2, b: Vec2): number => Math.hypot(b.x - a.x, b.y - a.y);

/** Linhas em planta de uma peça de eletroduto; `eixo` é a curva horizontal desenhada pelo motor, quando há. */
export function linhasDaPeca(pontas: readonly Vec2[], eixo: readonly Vec2[] = []): Vec2[][] {
  if (pontas.length < 2) return eixo.length >= 2 ? [[...eixo]] : [];
  let [a, b] = [pontas[0]!, pontas[1]!];
  for (const p of pontas) for (const q of pontas) if (dist(p, q) > dist(a, b)) [a, b] = [p, q];
  const out: Vec2[][] = [];
  if (dist(a, b) >= MESMO_PONTO_M) {
    // A curva do motor só vale quando chega às duas pontas; senão a linha ficaria quebrada.
    const chega = (p: Vec2): boolean => eixo.length >= 2 && Math.min(dist(eixo[0]!, p), dist(eixo[eixo.length - 1]!, p)) < MESMO_PONTO_M;
    out.push(pontas.length === 2 && chega(a) && chega(b) ? [...eixo] : [a, b]);
  }
  // Derivações (T, cruzeta): cada ponta que sobra liga-se ao ponto mais perto da linha principal.
  const d = { x: b.x - a.x, y: b.y - a.y };
  const l2 = d.x * d.x + d.y * d.y;
  for (const p of pontas) {
    if (p === a || p === b) continue;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0;
    const pe = { x: a.x + d.x * t, y: a.y + d.y * t };
    if (dist(p, pe) >= MESMO_PONTO_M) out.push([p, pe]);
  }
  return out;
}

export function eletrodutoUnifilar(
  c: Component,
  res: Pick<ResolucaoFamilia, 'ligacoes'>,
  estilo: { dash?: [number, number]; escala?: number },
  eixo?: readonly Vec2[],
): StrokeOp[] {
  const pontas = ligacoesDoComponenteNoMundo(res as ResolucaoFamilia, c)
    .filter((l) => l.dominio === 'eletroduto')
    .map((l) => ({ x: l.posicaoMundo[0], y: l.posicaoMundo[1] }));
  return linhasDaPeca(pontas, eixo).map((pts) => ({
    pts,
    closed: false,
    widthPx: 1,
    color: COR_ELETRODUTO,
    alpha: 1,
    role: PAPEL_ELETRODUTO,
    ...(estilo.dash ? { dash: estilo.dash } : {}),
    ...(estilo.escala === undefined ? {} : { papel: { mm: TRACO_ELETRODUTO_MM, escala: estilo.escala } }),
  }));
}

/** Borda do símbolo onde o eletroduto para: círculo ou retângulo, em metros. */
export type BordaDeSimbolo = { cx: number; cy: number; r: number } | { x0: number; y0: number; x1: number; y1: number };

/** Trecho [t0, t1] do segmento que fica dentro da borda, ou `null`. */
function dentro(a: Vec2, b: Vec2, s: BordaDeSimbolo): [number, number] | null {
  const d = { x: b.x - a.x, y: b.y - a.y };
  let t0 = 0;
  let t1 = 1;
  if ('r' in s) {
    const f = { x: a.x - s.cx, y: a.y - s.cy };
    const A = d.x * d.x + d.y * d.y;
    const B = 2 * (f.x * d.x + f.y * d.y);
    const delta = B * B - 4 * A * (f.x * f.x + f.y * f.y - s.r * s.r);
    if (A === 0 || delta <= 0) return null;
    t0 = Math.max(t0, (-B - Math.sqrt(delta)) / (2 * A));
    t1 = Math.min(t1, (-B + Math.sqrt(delta)) / (2 * A));
  } else {
    for (const [p, q] of [[-d.x, a.x - s.x0], [d.x, s.x1 - a.x], [-d.y, a.y - s.y0], [d.y, s.y1 - a.y]] as const) {
      if (p === 0) {
        if (q <= 0) return null;
        continue;
      }
      if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
  }
  return t1 - t0 > 1e-9 ? [t0, t1] : null;
}

/** Partes da polilinha fora de todas as bordas. */
export function cortarNasBordas(pts: readonly Vec2[], bordas: readonly BordaDeSimbolo[]): Vec2[][] {
  const out: Vec2[][] = [];
  let atual: Vec2[] = [];
  const fechar = (): void => {
    if (atual.length >= 2) out.push(atual);
    atual = [];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const em = (t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    let livres: [number, number][] = [[0, 1]];
    for (const s of bordas) {
      const d = dentro(a, b, s);
      if (!d) continue;
      livres = livres.flatMap(([u, v]): [number, number][] => [[u, Math.min(v, d[0])], [Math.max(u, d[1]), v]]).filter(([u, v]) => v - u > 1e-9);
    }
    if (livres.length === 0) fechar();
    for (const [u, v] of livres) {
      if (u > 1e-9 || atual.length === 0) {
        fechar();
        atual.push(em(u));
      }
      atual.push(em(v));
      if (v < 1 - 1e-9) fechar();
    }
  }
  fechar();
  return out;
}

/** Folga (m) até a qual a ponta de um eletroduto é levada ao símbolo do quadro (a ligação fica na lateral do corpo). */
const FOLGA_QUADRO_M = 0.16;

type CaixaDoQuadro = { minX: number; minY: number; maxX: number; maxY: number };

/** Segmento que falta entre a ponta do eletroduto e o símbolo do quadro, quando ela para a um palmo dele. */
export function encostoNoQuadro(ponta: Vec2, quadros: readonly CaixaDoQuadro[]): Vec2 | null {
  for (const q of quadros) {
    const alvo = { x: Math.max(q.minX, Math.min(q.maxX, ponta.x)), y: Math.max(q.minY, Math.min(q.maxY, ponta.y)) };
    const d = dist(ponta, alvo);
    if (d >= MESMO_PONTO_M && d <= FOLGA_QUADRO_M) return alvo;
  }
  return null;
}

/** Desvio (m) que a rota pode trazer entre duas profundidades de parede: em planta vira trecho torto, e é desfeito. */
const DESVIO_MAX_M = 0.1;
const TRECHO_LONGO_M = 0.15;

/** Deixa ortogonal o trecho quase reto, levando junto as pontas vizinhas; a ponta presa ao quadro é a que se move. */
export function alinharQuaseRetos(strokes: StrokeOp[], quadros: readonly CaixaDoQuadro[] = []): void {
  const dutos = strokes.filter((s) => s.role === PAPEL_ELETRODUTO);
  const noQuadro = (p: Vec2): boolean => quadros.some((q) => dist(p, { x: Math.max(q.minX, Math.min(q.maxX, p.x)), y: Math.max(q.minY, Math.min(q.maxY, p.y)) }) <= FOLGA_QUADRO_M);
  for (const s of dutos) {
    if (s.pts.length !== 2) continue;
    const [a, b] = [s.pts[0]!, s.pts[1]!];
    const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
    const eixo = dx >= dy ? 'y' : 'x';
    const desvio = Math.min(dx, dy);
    if (desvio < 1e-6 || desvio > DESVIO_MAX_M || Math.max(dx, dy) < TRECHO_LONGO_M) continue;
    const [fixa, movel] = noQuadro(a) && !noQuadro(b) ? [b, a] : [a, b];
    const antes = { x: movel.x, y: movel.y };
    const depois = { ...antes, [eixo]: fixa[eixo] };
    for (const outro of dutos) outro.pts = outro.pts.map((p) => (dist(p, antes) < MESMO_PONTO_M ? depois : p));
  }
}

/** Sobra: até quanto (m) além do símbolo um retorno de eletroduto ainda é escondido, e a folga para duas pontas se tocarem. */
const SOBRA_MAX_M = 0.3;
const TOQUE_M = 0.03;

const centroERaio = (b: BordaDeSimbolo): { c: Vec2; r: number } =>
  'r' in b ? { c: { x: b.cx, y: b.cy }, r: b.r } : { c: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, r: Math.min(b.x1 - b.x0, b.y1 - b.y0) / 2 };

function ateOSegmento(p: Vec2, a: Vec2, b: Vec2): number {
  const d = { x: b.x - a.x, y: b.y - a.y };
  const l2 = d.x * d.x + d.y * d.y;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0;
  return dist(p, { x: a.x + d.x * t, y: a.y + d.y * t });
}

/** Distância da ponta à linha de contorno do símbolo. */
function ateOContorno(p: Vec2, b: BordaDeSimbolo): number {
  if ('r' in b) return Math.abs(Math.hypot(p.x - b.cx, p.y - b.cy) - b.r);
  const fora = Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
  return fora > 0 ? fora : Math.min(p.x - b.x0, b.x1 - p.x, p.y - b.y0, b.y1 - p.y);
}

/**
 * Tira o retorno curto que sai de um símbolo e não chega a lugar nenhum (o eletroduto passa um palmo além da caixa e volta por
 * outra cota): em planta é só uma ponta solta. Um trecho que liga dois símbolos, ou que vai longe, fica.
 */
export function semSobras(linhas: readonly StrokeOp[], bordas: readonly BordaDeSimbolo[], ancoras: readonly Vec2[] = []): StrokeOp[] {
  const pontas = linhas.map((s) => [s.pts[0]!, s.pts[s.pts.length - 1]!] as const);
  const pai = linhas.map((_, i) => i);
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i]!)));
  const noContorno = pontas.map((ps) => ps.flatMap((p) => bordas.flatMap((b, k) => (ateOContorno(p, b) < 1e-3 ? [k] : []))));
  for (let i = 0; i < linhas.length; i++) {
    for (let j = i + 1; j < linhas.length; j++) {
      // Duas pontas no contorno de um símbolo só se tocam se forem o mesmo ponto: cada lado dele é um ramo.
      if (pontas[i]!.some((a) => pontas[j]!.some((b) => dist(a, b) < TOQUE_M))) pai[raiz(i)] = raiz(j);
    }
  }
  const grupos = new Map<number, number[]>();
  linhas.forEach((_, i) => grupos.set(raiz(i), [...(grupos.get(raiz(i)) ?? []), i]));
  const soltos = new Set<number>();
  for (const membros of grupos.values()) {
    const tocados = new Set(membros.flatMap((i) => noContorno[i]!));
    if (tocados.size !== 1) continue;
    // Com chamada apontada para ele, o retorno fica: a chamada não pode apontar para o vazio.
    if (membros.some((i) => ancoras.some((a) => linhas[i]!.pts.slice(1).some((b, k) => ateOSegmento(a, linhas[i]!.pts[k]!, b) < TOQUE_M)))) continue;
    const { c, r } = centroERaio(bordas[[...tocados][0]!]!);
    if (membros.every((i) => linhas[i]!.pts.every((p) => dist(p, c) <= r + SOBRA_MAX_M))) for (const i of membros) soltos.add(i);
  }
  return linhas.filter((_, i) => !soltos.has(i));
}

/**
 * O trecho que ainda saiu inclinado (as duas pontas presas a alturas diferentes) vira reta com um degrau curto na ponta de
 * longe do quadro: em planta não há eletroduto torto.
 */
export function semInclinados(strokes: readonly StrokeOp[]): void {
  for (const s of strokes) {
    if (s.role !== PAPEL_ELETRODUTO || s.pts.length !== 2) continue;
    const [a, b] = [s.pts[0]!, s.pts[1]!];
    const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
    const desvio = Math.min(dx, dy);
    if (desvio < 1e-6 || desvio > DESVIO_MAX_M || Math.max(dx, dy) < TRECHO_LONGO_M) continue;
    s.pts = [a, dx >= dy ? { x: b.x, y: a.y } : { x: a.x, y: b.y }, b];
  }
}

/** Separa no papel os eletrodutos paralelos; devolve as chamadas com a âncora ainda sobre a sua linha. */
export function separarParalelos(strokes: StrokeOp[], chamadas: readonly StrokeOp[] = []): StrokeOp[] {
  const dutos = strokes.filter((s) => s.role === PAPEL_ELETRODUTO);
  const escala = dutos.find((s) => s.papel)?.papel?.escala;
  if (escala === undefined) return [...chamadas];
  const { linhas, mover } = faixasDosParalelos(dutos.map((s) => s.pts), (PASSO_PARALELOS_MM * escala) / 1000);
  dutos.forEach((s, i) => (s.pts = linhas[i]!));
  // A chamada vem do leiaute guardado em cache: a âncora movida vai numa cópia.
  return chamadas.map((c) => (c.role === 'chamada' ? { ...c, pts: [mover(c.pts[0]!), ...c.pts.slice(1)] } : c));
}

/**
 * Apara, na própria lista, os traços de eletroduto na borda dos símbolos e os leva até o quadro. Devolve as chamadas
 * ajustadas aos eletrodutos.
 */
export function apararEletrodutos(strokes: StrokeOp[], bordas: readonly BordaDeSimbolo[], quadros: readonly CaixaDoQuadro[] = [], chamadas: readonly StrokeOp[] = []): StrokeOp[] {
  alinharQuaseRetos(strokes, quadros);
  semInclinados(strokes);
  const ajustadas = separarParalelos(strokes, chamadas);
  if (bordas.length === 0 && quadros.length === 0) return ajustadas;
  const out: StrokeOp[] = [];
  const dutos: StrokeOp[] = [];
  // O eletroduto também para na borda do quadro, sem riscar o símbolo cheio dele.
  const todas = [...bordas, ...quadros.map((q) => ({ x0: q.minX, y0: q.minY, x1: q.maxX, y1: q.maxY }))];
  for (const s of strokes) {
    if (s.role !== PAPEL_ELETRODUTO) {
      out.push(s);
      continue;
    }
    for (const pts of cortarNasBordas(s.pts, todas)) dutos.push({ ...s, pts });
    for (const ponta of [s.pts[0]!, s.pts[s.pts.length - 1]!]) {
      const alvo = encostoNoQuadro(ponta, quadros);
      if (alvo) dutos.push({ ...s, pts: [ponta, alvo] });
    }
  }
  strokes.length = 0;
  for (const s of [...out, ...semSobras(dutos, todas, ajustadas.filter((c) => c.role === 'chamada').map((c) => c.pts[0]!))]) strokes.push(s);
  return ajustadas;
}
