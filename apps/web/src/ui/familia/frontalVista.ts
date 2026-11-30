import type { PecaResolvida } from '@hestia/engine';
import type { Caixaria, FrenteModulo, RetanguloMm, VaoResolvido } from '@hestia/model';
import { cortesDaFachada, retanguloDaParteMm, retanguloFinalDaFrente } from '@hestia/model';
import type { GradeFachadaMm } from './fachadaDesenho.ts';
import type { MedidasDaFachada } from './fachadaGestoNucleo.ts';

/*
 * VISTA FRONTAL 2D editável: geometria pura (sem React). Tudo em mm no plano da frente do móvel: x da esquerda para a
 * direita e z do chão para cima (o mesmo plano de `fachada.ts` e do 3D). A tela usa pixels com y para baixo; o quadro
 * converte nos dois sentidos. As peças vêm do motor em metros e são convertidas aqui, uma vez.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Conversão tela ↔ mm

export interface QuadroFrontal {
  /** Pixels por mm. */
  k: number;
  /** Pixel x do mm 0 e pixel y do mm z = 0 (o y da tela cresce para baixo). */
  tx: number;
  ty: number;
  larg: number;
  alt: number;
}

export interface MargensFrontal {
  esq: number;
  dir: number;
  topo: number;
  base: number;
}

/** Margens que deixam lugar para as cotas (esquerda e embaixo) e para as alturas do chão (direita). */
export const MARGENS_FRONTAL: MargensFrontal = { esq: 72, dir: 96, topo: 44, base: 64 };

/** Menor escala (px/mm) e maior: nem um ponto de quadro vazio nem um zoom absurdo em móvel minúsculo. */
const K_MIN = 0.02;
const K_MAX = 4;

/** Enquadra `lim` (mm) numa área de `larg` × `alt` px, centrado, com as margens. */
export function quadroDoFrontal(lim: RetanguloMm, larg: number, alt: number, m: MargensFrontal = MARGENS_FRONTAL): QuadroFrontal {
  const w = Math.max(1, lim.x1 - lim.x0);
  const h = Math.max(1, lim.z1 - lim.z0);
  const dispW = Math.max(1, larg - m.esq - m.dir);
  const dispH = Math.max(1, alt - m.topo - m.base);
  const k = Math.min(K_MAX, Math.max(K_MIN, Math.min(dispW / w, dispH / h)));
  const sobraX = dispW - w * k;
  const sobraY = dispH - h * k;
  return {
    k,
    tx: m.esq + sobraX / 2 - lim.x0 * k,
    // Base do desenho: topo + sobra/2 + altura; z = lim.z0 cai no pixel de baixo.
    ty: m.topo + sobraY / 2 + h * k + lim.z0 * k,
    larg,
    alt,
  };
}

/** Pixel de um ponto (mm) do plano da frente. */
export function mmParaTela(q: QuadroFrontal, xMm: number, zMm: number): { x: number; y: number } {
  return { x: xMm * q.k + q.tx, y: q.ty - zMm * q.k };
}

/** Ponto (mm) do plano da frente sob um pixel. */
export function telaParaMm(q: QuadroFrontal, x: number, y: number): { xMm: number; zMm: number } {
  return { xMm: (x - q.tx) / q.k, zMm: (q.ty - y) / q.k };
}

export interface RetanguloTela {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Retângulo (mm) como retângulo de tela (canto de cima à esquerda e tamanho). */
export function retanguloEmTela(q: QuadroFrontal, r: RetanguloMm): RetanguloTela {
  const a = mmParaTela(q, r.x0, r.z1);
  return { x: a.x, y: a.y, w: (r.x1 - r.x0) * q.k, h: (r.z1 - r.z0) * q.k };
}

/** Tolerância (mm) equivalente a `px` pixels: para pegar linhas e peças finas com o mouse em qualquer zoom. */
export function toleranciaEmMm(q: QuadroFrontal, px: number): number {
  return px / q.k;
}

// ---------------------------------------------------------------------------------------------------------------------
// Peças

export type ClasseFrontal = 'caixa' | 'interior' | 'fachada';

/** Peça no plano da frente, em mm, com a classe que decide como se desenha e se seleciona. */
export interface PecaFrontal {
  id: string;
  nome: string;
  papel: PecaResolvida['papel'];
  classe: ClasseFrontal;
  ret: RetanguloMm;
  /** Profundidade (mm) da face da frente da peça: menor = mais perto de quem olha (a frente do móvel é y negativo). */
  yMm: number;
  deAninhado: string | null;
  grupo: string | null;
}

const PAPEIS_DA_CAIXA = new Set<PecaResolvida['papel']>(['lateral', 'base', 'topo', 'travessa', 'fundo', 'tampo', 'rodape', 'painel']);

/** A que camada a peça pertence na vista frontal: fachada (portas e frentes), caixa (a casca) ou interior (o resto). */
export function classeDaPeca(p: Pick<PecaResolvida, 'papel' | 'id'>): ClasseFrontal {
  if (p.papel === 'porta' || p.papel === 'frente_gaveta') return 'fachada';
  if (p.papel === 'prateleira' || p.papel === 'divisoria' || p.id.startsWith('cx_prat_') || p.id.startsWith('cx_div_')) return 'interior';
  return PAPEIS_DA_CAIXA.has(p.papel) ? 'caixa' : 'interior';
}

/** Metros do motor em mm, sem ruído de ponto flutuante. */
export const metrosParaMm = (m: number): number => {
  const v = Math.round(m * 1e6) / 1e3;
  return v === 0 ? 0 : v;
};

/** Peças não vazias no plano da frente (x, z), das mais ao fundo para as mais à frente (a ordem de desenho). */
export function pecasDoFrontal(pecas: readonly PecaResolvida[]): PecaFrontal[] {
  const lista: PecaFrontal[] = [];
  for (const p of pecas) {
    if (p.vazio) continue;
    const x0 = metrosParaMm(p.origem[0]);
    const z0 = metrosParaMm(p.origem[2]);
    lista.push({
      id: p.id,
      nome: p.nome,
      papel: p.papel,
      classe: classeDaPeca(p),
      ret: { x0, x1: x0 + metrosParaMm(p.extensao[0]), z0, z1: z0 + metrosParaMm(p.extensao[2]) },
      yMm: metrosParaMm(p.origem[1]),
      deAninhado: p.deAninhado,
      grupo: p.grupo,
    });
  }
  return lista.sort((a, b) => b.yMm - a.yMm);
}

/** Caixa que envolve as peças (mm); `null` sem peças. É o que o quadro enquadra. */
export function limitesDoFrontal(pecas: readonly PecaFrontal[]): RetanguloMm | null {
  if (pecas.length === 0) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of pecas) {
    x0 = Math.min(x0, p.ret.x0);
    x1 = Math.max(x1, p.ret.x1);
    z0 = Math.min(z0, p.ret.z0);
    z1 = Math.max(z1, p.ret.z1);
  }
  return { x0, x1, z0, z1 };
}

/** O ponto (mm) está dentro do retângulo, com `tolMm` de folga em cada lado? */
export function pontoNoRetangulo(r: RetanguloMm, xMm: number, zMm: number, tolMm = 0): boolean {
  return xMm >= r.x0 - tolMm && xMm <= r.x1 + tolMm && zMm >= r.z0 - tolMm && zMm <= r.z1 + tolMm;
}

/** Peças das `classes` sob o ponto (com tolerância), da mais à frente para a mais ao fundo. */
export function pecasSobOPonto(pecas: readonly PecaFrontal[], classes: readonly ClasseFrontal[], xMm: number, zMm: number, tolMm: number): PecaFrontal[] {
  return pecas
    .filter((p) => classes.includes(p.classe) && pontoNoRetangulo(p.ret, xMm, zMm, tolMm))
    .sort((a, b) => a.yMm - b.yMm);
}

// ---------------------------------------------------------------------------------------------------------------------
// Espaços

/** Retângulo (mm) de um espaço resolvido (metros) no plano da frente. */
export function retanguloDoVao(v: Pick<VaoResolvido, 'min' | 'max'>): RetanguloMm {
  const mm = (m: number): number => Math.round(m * 1e6) / 1e3;
  return { x0: mm(v.min[0]), x1: mm(v.max[0]), z0: mm(v.min[2]), z1: mm(v.max[2]) };
}

/** Espaço folha (sem divisão) sob o ponto; o menor se houver sobreposição. */
export function vaoFolhaNoPonto(vaos: readonly VaoResolvido[], xMm: number, zMm: number): VaoResolvido | null {
  let melhor: VaoResolvido | null = null;
  let area = Infinity;
  for (const v of vaos) {
    if (!v.folha) continue;
    const r = retanguloDoVao(v);
    if (!pontoNoRetangulo(r, xMm, zMm)) continue;
    const a = (r.x1 - r.x0) * (r.z1 - r.z0);
    if (a < area) {
      melhor = v;
      area = a;
    }
  }
  return melhor;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fachada

export interface ParteFrontal {
  id: string;
  tipo: FrenteModulo['tipo'];
  folhas: number;
  quantidade: number;
  /** Células inteiras da parte (destaque e seleção). */
  celulas: RetanguloMm;
  /** O que a frente ocupa de fato, com folga e sobreposição; `null` se a área saiu da grade. */
  final: RetanguloMm | null;
}

/** As frentes do registro com os retângulos em mm, na ordem do registro. */
export function partesDoFrontal(cx: Caixaria | undefined, medidas: MedidasDaFachada): ParteFrontal[] {
  if (cx?.frentes === undefined) return [];
  const partes: ParteFrontal[] = [];
  for (const f of cx.frentes.frentes) {
    const celulas = retanguloDaParteMm(cx, f.area, medidas);
    if (celulas === null) continue;
    partes.push({
      id: f.id,
      tipo: f.tipo,
      folhas: f.folhas ?? 1,
      quantidade: f.quantidade ?? 1,
      celulas,
      final: retanguloFinalDaFrente(cx, f, medidas),
    });
  }
  return partes;
}

/** Retângulo (mm) da parte da fachada pelo id da frente ou da célula aberta (`area-cC-rR`); `null` se não existe. */
export function retanguloDaParteSelecionada(cx: Caixaria | undefined, parteSel: string | null, medidas: MedidasDaFachada): RetanguloMm | null {
  if (cx === undefined || parteSel === null) return null;
  const celula = /^area-c(\d+)-r(\d+)$/.exec(parteSel);
  const area = cx.frentes?.frentes.find((f) => f.id === parteSel)?.area
    ?? (celula === null ? null : { id: parteSel, c0: Number(celula[1]), c1: Number(celula[1]), r0: Number(celula[2]), r1: Number(celula[2]) });
  return area === null ? null : retanguloDaParteMm(cx, area, medidas);
}

/** Linhas de corte da fachada (mm), separadas por eixo. */
export function cortesDoFrontal(cx: Caixaria | undefined, medidas: MedidasDaFachada): { x: number[]; z: number[] } {
  if (cx === undefined) return { x: [], z: [] };
  const cortes = cortesDaFachada(cx, medidas);
  return { x: cortes.filter((c) => c.eixo === 'x').map((c) => c.posMm), z: cortes.filter((c) => c.eixo === 'z').map((c) => c.posMm) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cotas

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Alturas (mm do chão) distintas, ordenadas, sem repetir valores a menos de 0,5 mm uma da outra. */
export function alturasDistintas(valores: readonly number[]): number[] {
  const ordenado = [...valores].sort((a, b) => a - b);
  const saida: number[] = [];
  for (const v of ordenado) {
    const ultimo = saida[saida.length - 1];
    if (ultimo === undefined || v - ultimo > 0.5) saida.push(r1(v));
  }
  return saida;
}

/**
 * Cotas "do chão" mostradas à direita: a face de cima de cada prateleira (referência do interior) e, se houver, a base e o
 * topo da parte da fachada selecionada.
 */
export function cotasDoChao(pecas: readonly PecaFrontal[], parte: RetanguloMm | null): number[] {
  const alturas: number[] = pecas.filter((p) => p.papel === 'prateleira' || p.id.startsWith('cx_prat_')).map((p) => p.ret.z1);
  if (parte !== null) alturas.push(parte.z0, parte.z1);
  return alturasDistintas(alturas);
}

/** Cotas totais do móvel (largura e altura) a partir da grade da frente. */
export function cotasTotais(g: GradeFachadaMm): { larguraMm: number; alturaMm: number } {
  const xs = g.xs;
  const zs = g.zs;
  return {
    larguraMm: r1((xs[xs.length - 1] ?? 0) - (xs[0] ?? 0)),
    alturaMm: r1((zs[zs.length - 1] ?? 0) - (zs[0] ?? 0)),
  };
}
