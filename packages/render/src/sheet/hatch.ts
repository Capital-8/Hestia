import { hatchDensity, hatchFamilies, hatchMinPitch, type HatchKind, type TamanhoPeca } from '@hestia/model';
import { familyStrokes } from '../plan/hatchGen.ts';
import { HATCH_MIN_PITCH_MM, POINT_FACTOR } from '../plan/hatch.ts';
import { emptyParts, type SheetPoint, type ViewportParts } from './types.ts';

/**
 * Hachura de padrão de superfície na folha (B6 do roteiro de pranchas). A planta desenha a hachura com um padrão de
 * tela de 8 px; no papel o mesmo desenho sai em traços vetoriais de 0,15 mm, recortados ao polígono da superfície
 * pela regra par-ímpar (furos ficam vazios). Espaçamento em mm de papel, fixo, como o padrão de tela; com `tamanho`
 * real (metros) o passo vale na escala da vista e abaixo de 0,8 mm no papel o padrão é omitido.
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

/** Lado da célula da grade de caixas dos anéis, em mm de papel. */
const LADO_CELULA_MM = 32;

interface AnelComCaixa {
  ring: SheetPoint[];
  x0: number; y0: number; x1: number; y1: number;
}

/**
 * Teste de ponto dentro do conjunto de anéis pela regra par-ímpar (furos ficam de fora). As caixas dos anéis são
 * calculadas uma vez e indexadas numa grade quando há muitos anéis: um ponto só testa os anéis cuja caixa o contém,
 * em vez de varrer todos os vértices do polígono a cada quadradinho de um padrão de pontos.
 */
function criarDentro(polys: Poly[]): (x: number, y: number) => boolean {
  const aneis: AnelComCaixa[] = [];
  let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  for (const poly of polys) {
    for (const ring of poly) {
      if (ring.length === 0) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of ring) {
        if (p.x < x0) x0 = p.x;
        if (p.y < y0) y0 = p.y;
        if (p.x > x1) x1 = p.x;
        if (p.y > y1) y1 = p.y;
      }
      if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) continue;
      if (x0 < gx0) gx0 = x0;
      if (y0 < gy0) gy0 = y0;
      if (x1 > gx1) gx1 = x1;
      if (y1 > gy1) gy1 = y1;
      aneis.push({ ring, x0, y0, x1, y1 });
    }
  }
  if (aneis.length === 0 || !Number.isFinite(gx0)) return () => false;
  let grade: { nx: number; ny: number; celulas: Map<number, number[]> } | undefined;
  if (aneis.length > 8) {
    const nx = Math.max(1, Math.floor((gx1 - gx0) / LADO_CELULA_MM) + 1);
    const ny = Math.max(1, Math.floor((gy1 - gy0) / LADO_CELULA_MM) + 1);
    const celulas = new Map<number, number[]>();
    aneis.forEach((r, idx) => {
      const ix0 = Math.max(0, Math.min(nx - 1, Math.floor((r.x0 - gx0) / LADO_CELULA_MM)));
      const ix1 = Math.max(0, Math.min(nx - 1, Math.floor((r.x1 - gx0) / LADO_CELULA_MM)));
      const iy0 = Math.max(0, Math.min(ny - 1, Math.floor((r.y0 - gy0) / LADO_CELULA_MM)));
      const iy1 = Math.max(0, Math.min(ny - 1, Math.floor((r.y1 - gy0) / LADO_CELULA_MM)));
      for (let iy = iy0; iy <= iy1; iy++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const chave = ix + iy * nx;
          let lista = celulas.get(chave);
          if (!lista) {
            lista = [];
            celulas.set(chave, lista);
          }
          lista.push(idx);
        }
      }
    });
    grade = { nx, ny, celulas };
  }
  if (!grade) {
    return (x: number, y: number): boolean => {
      if (x < gx0 || x > gx1 || y < gy0 || y > gy1) return false;
      let inside = false;
      for (const r of aneis) {
        if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
        const ring = r.ring;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[i]!, b = ring[j]!;
          if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
        }
      }
      return inside;
    };
  }
  const g = grade;
  return (x: number, y: number): boolean => {
    if (x < gx0 || x > gx1 || y < gy0 || y > gy1) return false;
    const ix = Math.max(0, Math.min(g.nx - 1, Math.floor((x - gx0) / LADO_CELULA_MM)));
    const iy = Math.max(0, Math.min(g.ny - 1, Math.floor((y - gy0) / LADO_CELULA_MM)));
    const lista = g.celulas.get(ix + iy * g.nx);
    if (!lista) return false;
    let inside = false;
    for (const idx of lista) {
      const r = aneis[idx]!;
      if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
      const ring = r.ring;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!, b = ring[j]!;
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      }
    }
    return inside;
  };
}

/** Opções do padrão real na folha: peça em metros, conversão de metros para mm de papel e origem do mundo no papel. */
export interface HatchPartsOptions {
  tamanho?: TamanhoPeca;
  /** Milímetros de papel por metro do mundo (escala da vista: 1000 / escala). */
  mmPorM?: number;
  /** Denominador da escala da vista (100 = 1:100); alternativa a `mmPorM`. */
  escala?: number;
  /** Posição do ponto (0, 0) do mundo na folha (mm): ancora o alinhamento do padrão ao mover/zoom. */
  origemMm?: SheetPoint;
}

/** É um `TamanhoPeca` simples (largura/altura em metros)? */
const ehTamanho = (v: unknown): v is TamanhoPeca =>
  typeof v === 'object' && v !== null && typeof (v as TamanhoPeca).larguraM === 'number' && typeof (v as TamanhoPeca).alturaM === 'number';

/** Padrão com tamanho real (metros): passo pedido em mm de papel, ancorado ao mundo e omitido quando denso demais. */
function hatchPartsOfReal(
  polys: Poly[],
  kind: HatchKind,
  color: string,
  papel: { lineMm: number; dotMm: number; pitchMm?: number; escala?: number } | undefined,
  angleDeg: number,
  tamanho: TamanhoPeca,
  mmPorM: number,
  origemMm: SheetPoint,
): ViewportParts {
  const parts = emptyParts();
  if (kind === 'none') return parts;
  if (kind === 'solid') {
    parts.fills.push({ polygons: polys, color });
    return parts;
  }
  const pitchM = hatchMinPitch(kind, tamanho);
  if (pitchM > 0 && pitchM * mmPorM < HATCH_MIN_PITCH_MM) return parts;
  const lw = papel?.lineMm ?? LINE_MM;
  const dot = papel?.dotMm ?? DOT_MM;
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const toLocal = (p: SheetPoint): SheetPoint => {
    const dx = p.x - origemMm.x;
    const dy = p.y - origemMm.y;
    return { x: c * dx + sn * dy, y: -sn * dx + c * dy };
  };
  const back = (p: SheetPoint): SheetPoint => ({ x: c * p.x - sn * p.y + origemMm.x, y: sn * p.x + c * p.y + origemMm.y });
  const localPolys = polys.map((poly) => poly.map((ring) => ring.map(toLocal)));
  const rings = localPolys.flat();
  let dentro: ((x: number, y: number) => boolean) | undefined;
  const squares: Poly[] = [];
  const square = (q: SheetPoint, side: number): void => {
    const h = side / 2;
    const corners = [{ x: q.x - h, y: q.y - h }, { x: q.x + h, y: q.y - h }, { x: q.x + h, y: q.y + h }, { x: q.x - h, y: q.y + h }];
    // Padrão só de retas não monta a consulta de pontos: a grade só nasce no primeiro quadradinho.
    dentro ??= criarDentro(localPolys);
    if (corners.every((p) => dentro!(p.x, p.y))) squares.push([corners]);
  };
  for (const f of hatchFamilies(kind, tamanho)) {
    familyStrokes(rings, f, mmPorM, (p1, p2, stroke) => {
      if (stroke === 'line') parts.paths.push({ pts: [back(p1), back(p2)], closed: false, widthMm: lw, color });
      else if (stroke === 'point') square(p1, POINT_FACTOR * dot);
      else square({ x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, dot);
    });
  }
  if (squares.length > 0) parts.fills.push({ polygons: squares.map((poly) => poly.map((ring) => ring.map(back))), color });
  return parts;
}

/**
 * Partes de hachura de um polígono (já em mm de papel) para o padrão `kind`, na cor `color` (já misturada ao papel).
 * `solid` cobre o polígono com a cor da hachura; `none` não desenha nada. Com `tamanho` real na sexta posição (ou em
 * `options.tamanho`), o padrão sai no tamanho pedido em metros, convertido por `mmPorM`/`escala` da vista.
 */
export function hatchPartsOf(
  polys: Poly[],
  kind: HatchKind,
  color: string,
  papel?: { lineMm: number; dotMm: number; pitchMm?: number; escala?: number },
  angleDeg = 0,
  opts?: HatchPartsOptions | TamanhoPeca,
): ViewportParts {
  const options: HatchPartsOptions | undefined =
    opts === undefined ? undefined : ehTamanho(opts) ? { tamanho: opts } : (opts as HatchPartsOptions);
  const tamanho = options?.tamanho && ehTamanho(options.tamanho) && Number.isFinite(options.tamanho.larguraM) && Number.isFinite(options.tamanho.alturaM) && options.tamanho.larguraM > 0 && options.tamanho.alturaM > 0 ? options.tamanho : undefined;
  if (tamanho) {
    const mmPorM = options?.mmPorM ?? (options?.escala && options.escala > 0 ? 1000 / options.escala : 1000 / (papel?.escala && papel.escala > 0 ? papel.escala : 100));
    return hatchPartsOfReal(polys, kind, color, papel, angleDeg, tamanho, mmPorM, options?.origemMm ?? { x: 0, y: 0 });
  }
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
  let dentro: ((x: number, y: number) => boolean) | undefined;
  const squares: Poly[] = [];
  const square = (q: SheetPoint, side: number): void => {
    const h = side / 2;
    const corners = [{ x: q.x - h, y: q.y - h }, { x: q.x + h, y: q.y - h }, { x: q.x + h, y: q.y + h }, { x: q.x - h, y: q.y + h }];
    // Ponto que encosta na borda sairia pela metade: só entra o quadradinho inteiro dentro do polígono.
    dentro ??= criarDentro(polys);
    if (corners.every((c) => dentro!(c.x, c.y))) squares.push([corners]);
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
