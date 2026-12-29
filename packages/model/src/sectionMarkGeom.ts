import { add, dist, mul, norm, perp, sub, type Vec2 } from '@hestia/geom';
import type { SectionMarkLineStyle, SectionMarkPlacement, SectionMarkStyle, SectionView } from './types.ts';

/** Medidas padrão da marca, em mm de papel. */
export const SECTION_ARROW_MM = 3;
export const SECTION_TEXT_MM = 2.5;
/**
 * Marca de CORTE (não a de elevação): o símbolo inteiro (bolha, bandeira de direção, seta e tracejado da linha) tem
 * 70% do tamanho original (decisão do dono, 2026-12-14). O texto não cai pela metade (ficaria ilegível): o corpo
 * padrão é `SECTION_CUT_TEXT_MM`, proporcional ao símbolo e ainda legível impresso.
 */
export const SECTION_CUT_SCALE = 0.7;
export const SECTION_CUT_TEXT_MM = 2.1;
export const SECTION_CUT_ARROW_MM = SECTION_ARROW_MM * SECTION_CUT_SCALE;
export const SECTION_LABEL_OFFSET_MM = { x: 0, y: 0 } as const;
/** Traço-ponto e tracejado da marca, em mm de papel. */
export const SECTION_DASH_DOT_MM = [4, 1, 0.3, 1] as const;
export const SECTION_DASHED_MM = [3, 1.5] as const;
/** Traço curto que marca a mudança de direção nos vértices da linha segmentada, em mm de papel. */
export const SECTION_VERTEX_TICK_MM = 3;
/** Folga do diâmetro da bolha do rótulo (mm de papel) além da altura do texto. */
const SECTION_BUBBLE_PAD_MM = 4.5;
const FLAG_ARC_STEPS = 8;
/** Pino da elevação: diâmetro mínimo do círculo e distância da ponta ao centro, em raios; mm de papel. */
export const ELEVATION_PIN_MIN_DIAMETER_MM = 9;
export const ELEVATION_PIN_TIP_RADII = 1.6;
const PIN_ARC_STEPS = 12;
const MAX_SEGMENTS = 2000;

const clean = (text: string | undefined): string => text?.trim() ?? '';

export interface SectionMarkLook {
  lineStyle: SectionMarkLineStyle;
  placement: SectionMarkPlacement;
  showArrow: boolean;
  showLabel: boolean;
  arrowMm: number;
  textMm: number;
  labelOffsetMm: Vec2;
}

/** Estilo efetivo da marca, com os padrões do Hestia por tipo de vista. `dashed` força a prévia tracejada. */
export function sectionMarkLookOf(kind: SectionView['kind'], mark?: SectionMarkStyle, dashed = false): SectionMarkLook {
  return {
    lineStyle: dashed ? 'dashed' : mark?.lineStyle ?? (kind === 'elevation' ? 'continuous' : 'dash-dot'),
    // A elevação tem um único pino no meio da linha; o corte leva uma bolha em cada ponta.
    placement: mark?.placement ?? (kind === 'elevation' ? 'middle' : 'both'),
    showArrow: mark?.showArrow ?? true,
    showLabel: mark?.showLabel ?? true,
    arrowMm: mark?.arrowMm ?? (kind === 'elevation' ? SECTION_ARROW_MM : SECTION_CUT_ARROW_MM),
    textMm: mark?.textMm ?? (kind === 'elevation' ? SECTION_TEXT_MM : SECTION_CUT_TEXT_MM),
    labelOffsetMm: mark?.labelOffsetMm ?? { ...SECTION_LABEL_OFFSET_MM },
  };
}

export interface SectionMarkLabel {
  at: Vec2;
  text: string;
  /** Graus, anti-horário, sempre legível pela esquerda ou por baixo. */
  rotation: number;
}

export interface SectionMarkBubble {
  at: Vec2;
  /** Raio da bolha, em metros. */
  r: number;
}

export interface SectionMarkGeometry {
  /** Traços da linha, das hastes das setas e das marcas de vértice, em metros. */
  segments: Array<[Vec2, Vec2]>;
  /** Triângulos das setas, em metros (o primeiro ponto é a base de um lado, o segundo a ponta): contorno e seleção. */
  arrows: Vec2[][];
  /** Polígonos a preencher das setas, em metros: com bolha, o triângulo menos o círculo (duas asas e a ponta). */
  flags: Vec2[][];
  labels: SectionMarkLabel[];
  /** Bolha por trás de cada rótulo (convenção de marca de corte/elevação), em metros. */
  bubbles: SectionMarkBubble[];
}

/** Traço-ponto ao longo de a→b. `null` quando o padrão não cabe no limite (a linha sai contínua). */
function dashSegments(a: Vec2, u: Vec2, length: number, pattern: readonly number[], mPerMm: number): Array<[Vec2, Vec2]> | null {
  const total = pattern.reduce((s, v) => s + v, 0) * mPerMm;
  if (!(total > 0) || length / total > MAX_SEGMENTS) return null;
  const out: Array<[Vec2, Vec2]> = [];
  let t = 0;
  let i = 0;
  while (t < length) {
    const step = pattern[i % pattern.length]! * mPerMm;
    const end = Math.min(length, t + step);
    if (i % 2 === 0) out.push([add(a, mul(u, t)), add(a, mul(u, end))]);
    t += step;
    i++;
  }
  return out;
}

/** Ângulo do texto ao longo de `u`, legível pela esquerda ou por baixo. */
function textRotation(u: Vec2): number {
  const angle = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  let out = angle;
  if (out > 90) out -= 180;
  if (out <= -90) out += 180;
  return out;
}

export interface ElevationPinShape {
  /** Vértice onde as duas retas se encontram, do lado de visão (`n`). */
  tip: Vec2;
  /** Pontos de tangência das duas retas no círculo (o primeiro do lado de `u`, o segundo do lado oposto). */
  tangents: [Vec2, Vec2];
  /** Polígono preenchido: ponta, tangente, arco do círculo do lado da ponta, tangente. */
  fill: Vec2[];
}

/**
 * Pino da elevação: círculo de raio `r` centrado em `c` e ponta a `ELEVATION_PIN_TIP_RADII`·r do centro, na direção
 * `n` (para onde a vista olha). As retas da ponta tocam o círculo em ângulo ±acos(r/d) em relação a `n`, então o
 * raio é perpendicular à reta nos pontos de tangência. `u` é a direção da linha da vista (a→b).
 */
export function elevationPinShape(c: Vec2, u: Vec2, n: Vec2, r: number): ElevationPinShape {
  const d = r * ELEVATION_PIN_TIP_RADII;
  const theta = Math.acos(r / d);
  const at = (ang: number): Vec2 => add(c, add(mul(n, r * Math.cos(ang)), mul(u, r * Math.sin(ang))));
  const tip = add(c, mul(n, d));
  const t1 = at(theta);
  const t2 = at(-theta);
  const arc = Array.from({ length: PIN_ARC_STEPS + 1 }, (_, i) => (i === 0 ? t1 : i === PIN_ARC_STEPS ? t2 : at(theta - (2 * theta * i) / PIN_ARC_STEPS)));
  return { tip, tangents: [t1, t2], fill: [tip, ...arc] };
}

interface BubbleSize {
  bubbleRMm: number;
  k: number;
  sheetText: string;
  splitMm: number;
}

function bubbleSizeOf(kind: SectionView['kind'], look: SectionMarkLook, text: string, sheetLabel: string | undefined): BubbleSize {
  const sheetText = clean(sheetLabel) || '-';
  const splitMm = look.textMm * 0.55;
  const isCut = kind !== 'elevation';
  const k = isCut ? SECTION_CUT_SCALE : 1;
  const fitMm = isCut ? look.textMm * (SECTION_TEXT_MM / SECTION_CUT_TEXT_MM) : look.textMm;
  const fitSplitMm = fitMm * 0.55;
  const minBubbleRMm = (fitMm + SECTION_BUBBLE_PAD_MM) / 2;
  const lineFitRMm = (s: string): number => Math.hypot((s.length * fitMm * 0.58) / 2, fitSplitMm + fitMm / 2) + 0.5;
  const baseBubbleRMm = k * Math.max(minBubbleRMm, lineFitRMm(text), lineFitRMm(sheetText));
  const bubbleRMm = kind === 'elevation' ? Math.max(baseBubbleRMm, ELEVATION_PIN_MIN_DIAMETER_MM / 2) : baseBubbleRMm;
  return { bubbleRMm, k, sheetText, splitMm };
}

interface MarkerSpec {
  at: Vec2;
  arrow: boolean;
  u: Vec2;
  n: Vec2;
}

function drawMarkers(
  out: SectionMarkGeometry,
  markers: readonly MarkerSpec[],
  kind: SectionView['kind'],
  look: SectionMarkLook,
  text: string,
  bubbleShown: boolean,
  size: BubbleSize,
  mPerMm: number,
): void {
  const { bubbleRMm, sheetText, splitMm } = size;
  for (const { at: e, arrow, u, n } of markers) {
    if (bubbleShown) {
      const center = add(e, mul(n, look.labelOffsetMm.y * mPerMm));
      out.bubbles.push({ at: center, r: bubbleRMm * mPerMm });
      // Divisória da bolha: número do corte em cima, número da prancha embaixo ("-" se não publicada).
      out.segments.push([sub(center, mul(u, bubbleRMm * mPerMm)), add(center, mul(u, bubbleRMm * mPerMm))]);
      out.labels.push({ at: add(center, mul(n, -splitMm * mPerMm)), text: sheetText, rotation: textRotation(u) });
      out.labels.push({ at: add(center, mul(n, splitMm * mPerMm)), text, rotation: textRotation(u) });
      if (arrow && kind === 'elevation') {
        const pin = elevationPinShape(center, u, n, bubbleRMm * mPerMm);
        out.arrows.push([pin.tip, pin.tangents[0], pin.tangents[1]]);
        out.flags.push(pin.fill);
      } else if (arrow) {
        // Bandeira de direção: triângulo de 90° no vértice cuja base é o diâmetro da bolha e os lados tangenciam o círculo.
        const r = bubbleRMm * mPerMm;
        const w = r * Math.SQRT2;
        const pt = (x: number, y: number): Vec2 => add(center, add(mul(u, x), mul(n, y)));
        const arc = (from: number, to: number): Vec2[] =>
          Array.from({ length: FLAG_ARC_STEPS + 1 }, (_, i) => {
            const ang = from + ((to - from) * i) / FLAG_ARC_STEPS;
            return pt(r * Math.cos(ang), r * Math.sin(ang));
          });
        const q = Math.PI / 4;
        out.arrows.push([pt(w, 0), pt(0, w), pt(-w, 0)]);
        out.flags.push([pt(w, 0), ...arc(q, 0)], [pt(-w, 0), ...arc(3 * q, Math.PI)], [pt(0, w), ...arc(3 * q, q)]);
      }
    } else if (arrow) {
      const arrowLen = look.arrowMm * mPerMm;
      const half = arrowLen * 0.32;
      const stem = add(e, mul(n, arrowLen * 0.55));
      const tip = add(e, mul(n, arrowLen));
      const tri = [add(stem, mul(u, half)), tip, sub(stem, mul(u, half))];
      out.segments.push([e, stem]);
      out.arrows.push(tri);
      out.flags.push(tri);
    }
  }
}

/** Geometria da marca reta (a→b), preservando o desenho histórico. */
function straightMarkGeometry(
  a: Vec2,
  b: Vec2,
  kind: SectionView['kind'],
  label: string | undefined,
  mPerMm: number,
  mark: SectionMarkStyle | undefined,
  dashed: boolean,
  sheetLabel: string | undefined,
  showLine = true,
  middleShift = 0,
): SectionMarkGeometry {
  const out: SectionMarkGeometry = { segments: [], arrows: [], flags: [], labels: [], bubbles: [] };
  if (mark?.visible === false) return out;
  const length = dist(a, b);
  if (length < 1e-9) return out;
  const u = norm(sub(b, a));
  const n = perp(u);
  const look = sectionMarkLookOf(kind, mark, dashed);
  const ends = look.placement === 'start' ? [a] : look.placement === 'end' ? [b] : look.placement === 'middle' ? [] : [a, b];
  const text = clean(label);
  const bubbleShown = look.showLabel && text !== '';
  const size = bubbleSizeOf(kind, look, text, sheetLabel);
  const { bubbleRMm, k } = size;

  const trimA = bubbleShown && ends.includes(a) ? bubbleRMm * mPerMm : 0;
  const trimB = bubbleShown && ends.includes(b) ? bubbleRMm * mPerMm : 0;
  const lineA = trimA + trimB < length ? add(a, mul(u, trimA)) : a;
  const lineB = trimA + trimB < length ? sub(b, mul(u, trimB)) : b;
  const lineLen = dist(lineA, lineB);
  if (showLine) {
    if (look.lineStyle === 'continuous') out.segments.push([lineA, lineB]);
    else {
      const pattern = look.lineStyle === 'dashed' ? SECTION_DASHED_MM : SECTION_DASH_DOT_MM;
      const segs = dashSegments(lineA, u, lineLen, pattern, mPerMm * k) ?? [[lineA, lineB] as [Vec2, Vec2]];
      out.segments.push(...segs);
    }
  }
  const markers: MarkerSpec[] = (look.placement === 'middle'
    ? [{ at: add(a, mul(u, length / 2 + middleShift)), arrow: look.showArrow && kind === 'elevation', u, n }]
    : ends.map((e) => ({ at: e, arrow: look.showArrow, u, n })));
  drawMarkers(out, markers, kind, look, text, bubbleShown, size, mPerMm);
  return out;
}

/** Geometria da marca segmentada: traços em todo o caminho, marca nos vértices e cabeças só nas pontas. */
function pathMarkGeometry(
  a: Vec2,
  b: Vec2,
  kind: SectionView['kind'],
  label: string | undefined,
  mPerMm: number,
  mark: SectionMarkStyle | undefined,
  dashed: boolean,
  sheetLabel: string | undefined,
  vertices: readonly Vec2[],
  showLine = true,
  middleShift = 0,
): SectionMarkGeometry {
  const out: SectionMarkGeometry = { segments: [], arrows: [], flags: [], labels: [], bubbles: [] };
  if (mark?.visible === false) return out;
  const pts = [{ ...a }, ...vertices.map((v) => ({ ...v })), { ...b }];
  const lens = pts.slice(1).map((q, i) => dist(pts[i]!, q));
  const total = lens.reduce((s, v) => s + v, 0);
  if (total < 1e-9) return out;
  const dirs = lens.map((l, i) => (l > 1e-9 ? mul(sub(pts[i + 1]!, pts[i]!), 1 / l) : null));
  const firstDir = dirs.find((u): u is Vec2 => u !== null);
  const lastDir = [...dirs].reverse().find((u): u is Vec2 => u !== null);
  if (!firstDir || !lastDir) return out;
  const look = sectionMarkLookOf(kind, mark, dashed);
  const text = clean(label);
  const bubbleShown = look.showLabel && text !== '';
  const size = bubbleSizeOf(kind, look, text, sheetLabel);
  const { bubbleRMm, k } = size;

  const ends = look.placement === 'start' ? [a] : look.placement === 'end' ? [b] : look.placement === 'middle' ? [] : [a, b];
  const trimA = bubbleShown && ends.includes(a) ? bubbleRMm * mPerMm : 0;
  const trimB = bubbleShown && ends.includes(b) ? bubbleRMm * mPerMm : 0;
  const from = trimA + trimB < total ? trimA : 0;
  const to = trimA + trimB < total ? total - trimB : total;
  const starts: number[] = [0];
  for (const l of lens) starts.push(starts[starts.length - 1]! + l);
  const pointAt = (s: number): Vec2 => {
    for (let i = 0; i < lens.length; i++) {
      if (s <= starts[i + 1]! || i === lens.length - 1) {
        const l = lens[i]!;
        if (l < 1e-9) return { ...pts[i]! };
        return add(pts[i]!, mul(sub(pts[i + 1]!, pts[i]!), (s - starts[i]!) / l));
      }
    }
    return { ...b };
  };
  const addPathPiece = (s0: number, s1: number): void => {
    if (s1 - s0 < 1e-12) return;
    for (let i = 0; i < lens.length; i++) {
      const lo = Math.max(s0, starts[i]!);
      const hi = Math.min(s1, starts[i + 1]!);
      if (hi - lo < 1e-12) continue;
      const l = lens[i]!;
      if (l < 1e-9) continue;
      const p = (s: number): Vec2 => add(pts[i]!, mul(sub(pts[i + 1]!, pts[i]!), (s - starts[i]!) / l));
      out.segments.push([p(lo), p(hi)]);
    }
  };
  if (showLine) {
    if (look.lineStyle === 'continuous') addPathPiece(from, to);
    else {
      const pattern = look.lineStyle === 'dashed' ? SECTION_DASHED_MM : SECTION_DASH_DOT_MM;
      const unit = pattern.reduce((s, v) => s + v, 0) * mPerMm * k;
      if (!(unit > 0) || (to - from) / unit > MAX_SEGMENTS) addPathPiece(from, to);
      else {
        let s = from;
        let idx = 0;
        while (s < to) {
          const step = pattern[idx % pattern.length]! * mPerMm * k;
          const end = Math.min(to, s + step);
          if (idx % 2 === 0) addPathPiece(s, end);
          s += step;
          idx++;
        }
      }
    }
    // Marca de mudança de direção: um traço curto perpendicular à bissetriz em cada vértice que dobra.
    const tickHalf = (SECTION_VERTEX_TICK_MM * k * mPerMm) / 2;
    for (let i = 1; i + 1 < pts.length; i++) {
      const uIn = dirs[i - 1], uOut = dirs[i];
      if (!uIn || !uOut) continue;
      if (Math.abs(uIn.x * uOut.y - uIn.y * uOut.x) < 1e-6 && uIn.x * uOut.x + uIn.y * uOut.y > 0) continue;
      let td = sub(uIn, uOut);
      const tl = Math.hypot(td.x, td.y);
      td = tl > 1e-9 ? mul(td, 1 / tl) : perp(uIn);
      const c = pts[i]!;
      out.segments.push([sub(c, mul(td, tickHalf)), add(c, mul(td, tickHalf))]);
    }
  }
  const midPos = total / 2 + middleShift;
  const midSeg = (() => {
    const target = Math.min(Math.max(midPos, 0), total);
    for (let i = 0; i < lens.length; i++) {
      if (target <= starts[i + 1]! || i === lens.length - 1) return i;
    }
    return lens.length - 1;
  })();
  const midDir = dirs[midSeg] ?? firstDir;
  const markers: MarkerSpec[] = look.placement === 'middle'
    ? [{ at: pointAt(midPos), arrow: look.showArrow && kind === 'elevation', u: midDir, n: perp(midDir) }]
    : ends.map((e) => {
        const u = e === a ? firstDir : lastDir;
        return { at: e, arrow: look.showArrow, u, n: perp(u) };
      });
  drawMarkers(out, markers, kind, look, text, bubbleShown, size, mPerMm);
  return out;
}

/**
 * Geometria da marca de corte/elevação em metros de desenho. `mPerMm` é quantos metros cabem em 1 mm de papel
 * (escala / 1000): as medidas da marca são de papel e, por isso, ficam legíveis na tela e na prancha. Com `vertices`
 * menores (linha segmentada), o traço segue o caminho, os vértices ganham a marca de mudança de direção e as cabeças
 * continuam só nas pontas.
 */
export function sectionMarkGeometry(
  a: Vec2,
  b: Vec2,
  kind: SectionView['kind'],
  label: string | undefined,
  mPerMm: number,
  mark?: SectionMarkStyle,
  dashed = false,
  sheetLabel?: string,
  vertices?: readonly Vec2[],
  showLine = true,
  middleShift = 0,
): SectionMarkGeometry {
  if (vertices && vertices.length > 0) return pathMarkGeometry(a, b, kind, label, mPerMm, mark, dashed, sheetLabel, vertices, showLine, middleShift);
  return straightMarkGeometry(a, b, kind, label, mPerMm, mark, dashed, sheetLabel, showLine, middleShift);
}
