import { hatchDensity, hatchFamilies, type HatchKind } from '@hestia/model';
import { familyStrokes } from '../plan/hatchGen.ts';
import { POINT_FACTOR } from '../plan/hatch.ts';
import { emptyParts, type SheetPoint, type ViewportParts } from './types.ts';

/**
 * Hachura de padrão de superfície na folha (B6 do roteiro de pranchas). A planta desenha a hachura com um padrão de
 * tela de 8 px; no papel o mesmo desenho sai em traços vetoriais de 0,15 mm, recortados ao polígono da superfície
 * pela regra par-ímpar (furos ficam vazios). Espaçamento em mm de papel, fixo, como o padrão de tela.
 */
/** Passo entre retas paralelas de `diagonal` e `cross` (mm de papel). */
export const HATCH_PITCH_MM = 1.5;
/** Passo da malha de pontos de `dots` (mm de papel). */
export const DOT_PITCH_MM = 2.1;
/** Lado do ponto de `dots` (mm de papel). */
const DOT_MM = 0.3;
/** Espessura dos traços de hachura (mm de papel). */
const LINE_MM = 0.15;
/** Período mínimo legível da hachura na tela, em pixels: abaixo dele as linhas viram moiré/mancha e a vista usa a cor média. */
export const HATCH_MIN_PX = 3;

/** Período da hachura na tela, em pixels: passo em mm de papel × pixels de tela por mm de papel. */
export function periodoHachuraPx(pitchMm: number, zoomPxPorMm: number): number {
  return pitchMm * zoomPxPorMm;
}

/** A hachura deve cair para a cor média nesta tela? Sim quando o período em pixels fica abaixo de `HATCH_MIN_PX`. */
export function hachuraSimplificada(pitchMm: number, zoomPxPorMm: number): boolean {
  const p = periodoHachuraPx(pitchMm, zoomPxPorMm);
  return !(Number.isFinite(p) && p >= HATCH_MIN_PX);
}

/**
 * Fração média pintada pelo padrão de hachura (0..1), para a cor média da tela não cobrir o desenho de linhas. Aproxima
 * a soma de largura/passo de cada família de traços e a área dos pontos, limitada a 18 %.
 */
export function coberturaMediaHachura(kind: HatchKind, papel?: { lineMm: number; dotMm: number; pitchMm?: number }): number {
  if (kind === 'none' || kind === 'solid') return 0;
  const H = papel?.pitchMm ?? HATCH_PITCH_MM;
  const lw = papel?.lineMm ?? LINE_MM;
  const dot = papel?.dotMm ?? DOT_MM;
  if (!(H > 0)) return 0;
  // `dots` é o padrão de malha própria na folha (passo DOT_PITCH_MM).
  const d = hatchDensity(kind);
  const c = kind === 'dots' ? (dot * dot) / (DOT_PITCH_MM * DOT_PITCH_MM) : (lw / H) * d.lines + ((POINT_FACTOR * dot) / H) ** 2 * d.dots;
  return Math.max(0, Math.min(0.18, c));
}

type Poly = SheetPoint[][];

/** Ponto dentro do conjunto de anéis pela regra par-ímpar (furos ficam de fora). */
function insideRings(polys: Poly[], x: number, y: number): boolean {
  let inside = false;
  for (const poly of polys) {
    for (const ring of poly) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
      });
    }
  }
  return inside;
}

/**
 * Partes de hachura de um polígono (já em mm de papel) para o padrão `kind`, na cor `color` (já misturada ao papel).
 * `solid` cobre o polígono com a cor da hachura; `none` não desenha nada.
 */
export function hatchPartsOf(polys: Poly[], kind: HatchKind, color: string, papel?: { lineMm: number; dotMm: number; pitchMm?: number }, angleDeg = 0): ViewportParts {
  // Padrão girado: gira os anéis de −ângulo, gera o padrão de sempre e gira as partes de volta (ângulo 0 não passa por aqui).
  if (angleDeg !== 0 && kind !== 'solid' && kind !== 'none') {
    const a = (angleDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const turn = (p: SheetPoint, k: number): SheetPoint => ({ x: c * p.x - k * sn * p.y, y: k * sn * p.x + c * p.y });
    const inner = hatchPartsOf(polys.map((poly) => poly.map((ring) => ring.map((p) => turn(p, -1)))), kind, color, papel, 0);
    return {
      ...inner,
      fills: inner.fills.map((f) => ({ ...f, polygons: f.polygons.map((poly) => poly.map((ring) => ring.map((p) => turn(p, 1)))) })),
      paths: inner.paths.map((pa) => ({ ...pa, pts: pa.pts.map((p) => turn(p, 1)) })),
    };
  }
  const parts = emptyParts();
  if (kind === 'none') return parts;
  if (kind === 'solid') {
    parts.fills.push({ polygons: polys, color });
    return parts;
  }
  const H = papel?.pitchMm ?? HATCH_PITCH_MM;
  // Estilo de prancha: a espessura da linha e do ponto vem do papel na escala da vista; sem ele, as de sempre.
  const lw = papel?.lineMm ?? LINE_MM;
  const dot = papel?.dotMm ?? DOT_MM;
  const p = kind === 'dots' ? (DOT_PITCH_MM / HATCH_PITCH_MM) * H : H;
  const rings = polys.flat();
  const squares: Poly[] = [];
  const square = (q: SheetPoint, side: number): void => {
    const h = side / 2;
    const corners = [{ x: q.x - h, y: q.y - h }, { x: q.x + h, y: q.y - h }, { x: q.x + h, y: q.y + h }, { x: q.x - h, y: q.y + h }];
    // Ponto que encosta na borda sairia pela metade: só entra o quadradinho inteiro dentro do polígono.
    if (corners.every((c) => insideRings(polys, c.x, c.y))) squares.push([corners]);
  };
  for (const f of hatchFamilies(kind)) {
    familyStrokes(rings, f, p, (a, b, stroke) => {
      if (stroke === 'line') parts.paths.push({ pts: [a, b], closed: false, widthMm: lw, color });
      else if (stroke === 'point') square(a, POINT_FACTOR * dot);
      else square({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dot);
    });
  }
  if (squares.length > 0) parts.fills.push({ polygons: squares, color });
  return parts;
}
