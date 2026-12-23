import type { Polygon, Vec2 } from '@hestia/geom';
import { hatchFamilies, type HatchKind, type TamanhoPeca } from '@hestia/model';
import { familyStrokes } from './hatchGen.ts';
import type { HachuraPapel } from './types.ts';

/** Espaçamento entre linhas paralelas da hachura, em metros (o mesmo passo do padrão anterior de 16 px por 0,2 m). */
export const HATCH_SPACING = 0.05;
/** Módulo de referência das tramas no tamanho real (o mesmo de `hatchPatterns.ts`). */
const REF_TRAMA_M = 0.05;
/** Mínimo em pixels entre linhas para o padrão real ainda ser desenhado (abaixo vira mancha: omite). */
export const HATCH_MIN_PITCH_PX = 3;
/** Mínimo em mm de papel entre linhas para o padrão real sair no papel (abaixo omite). */
export const HATCH_MIN_PITCH_MM = 0.8;
/** Espessura das linhas de hachura, em pixels de tela: não engrossa nem afina com o zoom. */
export const HATCH_PX = 1;
/** Espessura e comprimento do ponto do padrão `dots`. */
export const DOT_PX = 2;
export const DOT_LEN = 0.0125;

/** Diâmetro do ponto dos padrões (grãos e agregado) em fração do ponto de `dots`. */
export const POINT_FACTOR = 0.75;

/**
 * Segmento de hachura em metros. `dot` marca um ponto (traço curto de `DOT_PX`) em vez de uma linha de `HATCH_PX`; `point`
 * marca o ponto redondo dos padrões (segmento curtíssimo centrado nele).
 */
export interface HatchSegment {
  a: Vec2;
  b: Vec2;
  dot?: boolean;
  point?: boolean;
}

const cache = new WeakMap<Polygon, Map<string, HatchSegment[]>>();
/** Cache por conteúdo do contorno: um projeto resolvido de novo (mover um elemento) reusa o traço dos não alterados. */
const contentCache = new Map<string, HatchSegment[]>();
const CONTENT_CACHE_MAX = 8192;
const stats = { geracoes: 0, reusos: 0 };

/** Assinatura estável dos anéis (coordenadas em metros) para o cache por conteúdo. */
function assinaturaPoligono(poly: Polygon): string {
  let s = '';
  for (const ring of poly) {
    s += '[';
    for (const p of ring) s += `${p.x},${p.y};`;
    s += ']';
  }
  return s;
}

/** Contadores do cache de segmentos (CPU/folha): o mesmo contorno e padrão não são recalculados. */
export function estatisticasSegmentosHachura(): { geracoes: number; reusos: number } {
  return { ...stats };
}

/** Zera os contadores do cache de segmentos. */
export function zerarEstatisticasSegmentosHachura(): void {
  stats.geracoes = 0;
  stats.reusos = 0;
}

/**
 * Hachura vetorial de um contorno: segmentos recortados à região (regra par-ímpar, então furos ficam vazios), em metros.
 * `solid` não tem linhas: é só a cor de preenchimento, desenhada pelo chamador. Resultado por contorno fica em cache, com
 * a mesma identidade que o triangulado de `gpuPlan` usa. `spacing` é o passo base em metros (padrão `HATCH_SPACING`); o
 * estilo de prancha o calcula em mm de papel pela escala da vista, e o comprimento do ponto acompanha (um quarto do passo).
 */
export function hatchSegments(poly: Polygon, kind: HatchKind, spacing: number = HATCH_SPACING, angleDeg = 0, tamanho?: TamanhoPeca): HatchSegment[] {
  if (kind === 'none' || kind === 'solid') return [];
  const tk = tamanho && Number.isFinite(tamanho.larguraM) && Number.isFinite(tamanho.alturaM) && tamanho.larguraM > 0 && tamanho.alturaM > 0
    ? `@t${tamanho.larguraM}x${tamanho.alturaM}`
    : '';
  const key = `${kind}@${spacing}${tk}${angleDeg === 0 ? '' : `@${angleDeg}`}`;
  let byKind = cache.get(poly);
  if (byKind) {
    const hit = byKind.get(key);
    if (hit) { stats.reusos++; return hit; }
  }
  const ck = `${key}|${assinaturaPoligono(poly)}`;
  let out = contentCache.get(ck);
  if (out) stats.reusos++;
  else {
    stats.geracoes++;
    out = angleDeg === 0 ? build(poly, kind, spacing, tamanho) : buildRotated(poly, kind, spacing, angleDeg, tamanho);
    if (contentCache.size >= CONTENT_CACHE_MAX) contentCache.clear();
    contentCache.set(ck, out);
  }
  if (!byKind) {
    byKind = new Map();
    cache.set(poly, byKind);
  }
  byKind.set(key, out);
  return out;
}

/**
 * Hachura com o padrão girado de `angleDeg` (anti-horário) em torno da origem do mundo: gira o contorno de −ângulo, gera
 * o padrão de sempre e gira os segmentos de volta. Com ângulo 0 não passa por aqui, então as hachuras dos materiais
 * saem exatamente como antes.
 */
function buildRotated(poly: Polygon, kind: HatchKind, spacing: number, angleDeg: number, tamanho?: TamanhoPeca): HatchSegment[] {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const turn = (p: Vec2, k: number): Vec2 => ({ x: c * p.x - k * s * p.y, y: k * s * p.x + c * p.y });
  const back = poly.map((ring) => ring.map((p) => turn(p, -1)));
  return build(back, kind, spacing, tamanho).map((g) => ({ a: turn(g.a, 1), b: turn(g.b, 1), ...(g.dot ? { dot: true } : {}), ...(g.point ? { point: true } : {}) }));
}

function build(poly: Polygon, kind: HatchKind, p: number, tamanho?: TamanhoPeca): HatchSegment[] {
  const out: HatchSegment[] = [];
  const real = tamanho !== undefined && Number.isFinite(tamanho.larguraM) && Number.isFinite(tamanho.alturaM) && tamanho.larguraM > 0 && tamanho.alturaM > 0;
  const passo = real ? 1 : p;
  const pontoMeio = (real ? REF_TRAMA_M * Math.min(tamanho!.larguraM, tamanho!.alturaM) : p) / 16;
  for (const f of hatchFamilies(kind, real ? tamanho : undefined)) {
    familyStrokes(poly, f, passo, (a, b, stroke) => {
      if (stroke === 'line') out.push({ a, b });
      else if (stroke === 'thick') out.push({ a, b, dot: true });
      else out.push({ a: { x: a.x - pontoMeio, y: a.y }, b: { x: a.x + pontoMeio, y: a.y }, dot: true, point: true });
    });
  }
  return out;
}

/** Passo base da hachura em prancha, em mm de papel (o mesmo da folha: `HATCH_PITCH_MM`). */
export const PRANCHA_PITCH_MM = 1.5;
/** Espessura do ponto em prancha, em mm de papel (a mesma da folha). */
export const PRANCHA_DOT_MM = 0.3;

/** Hachura de prancha na escala 1:`escala`: linha de 0,13 mm até 1:75 e de 0,09 mm nas escalas menores. */
export function hachuraDePrancha(escala: number): HachuraPapel {
  return { pitchMm: PRANCHA_PITCH_MM, lineMm: escala <= 75 ? 0.13 : 0.09, dotMm: PRANCHA_DOT_MM, escala };
}

/** Teto da linha de hachura de prancha com "Linhas finas (tela)" ligada, em pixels: um fio. */
export const FINA_LINHA_PX = 1;
/** Teto do ponto de hachura de prancha com "Linhas finas (tela)" ligada, em pixels. */
export const FINA_PONTO_PX = 1.5;
/** Piso da linha e do ponto de hachura de prancha, em pixels (abaixo disso a cobertura parcial os deixa como um fio claro). */
export const PISO_LINHA_PX = 0.5;
export const PISO_PONTO_PX = 0.6;

/**
 * Medidas da hachura em coordenadas do mundo (metros) e em pixels para o `zoom` (px/m); sem `papel`, as de sempre. Em
 * prancha o passo e a espessura vêm do papel na escala da vista (a hachura acompanha o desenho e engrossa com o zoom, como
 * os contornos). Com `fina` ("Linhas finas (tela)"), a espessura fica limitada a um fio, como já acontece com os contornos.
 */
export function medidasDaHachura(papel: HachuraPapel | undefined, zoom: number, fina = false): { espaco: number; linhaPx: number; pontoPx: number } {
  if (!papel) return { espaco: HATCH_SPACING, linhaPx: HATCH_PX, pontoPx: DOT_PX };
  const k = papel.escala / 1000;
  const linhaPx = Math.max(PISO_LINHA_PX, papel.lineMm * k * zoom);
  const pontoPx = Math.max(PISO_PONTO_PX, papel.dotMm * k * zoom);
  return { espaco: papel.pitchMm * k, linhaPx: fina ? Math.min(FINA_LINHA_PX, linhaPx) : linhaPx, pontoPx: fina ? Math.min(FINA_PONTO_PX, pontoPx) : pontoPx };
}
