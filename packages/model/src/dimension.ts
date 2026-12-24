import { add, len, mul, sub, type Vec2 } from '@hestia/geom';
import type { AngularDimension, AngularDimensionSide, Dimension, Project } from './types.ts';
import type { DimensionStyle } from './dimensionContract.ts';
import { resolveDimEnd } from './dimensionRefs.ts';
import { leaderStyleOf } from './dimensionStyle.ts';
import { defaultUnits, type ResolvedUnits } from './units.ts';
import { formatQuantity } from './unitsFormat.ts';

/** Espaçamentos da cota em mm de papel (multiplicados pela escala da vista no render e no DXF). */
export const DIM_GAP_MM = 1.5;
export const DIM_OVERSHOOT_MM = 2;
export const DIM_TICK_HALF_MM = 1.4;
/** Altura padrão do texto do valor, em mm de papel. */
export const DIM_TEXT_MM = 2.5;

/** Comprimento mínimo de uma cota (m): abaixo disso os dois pontos são o mesmo. */
export const DIM_MIN_LENGTH = 0.001;

/**
 * Distância, em mm de papel, do centro do texto da pista `k` até a linha de cota. Primeira pista colada na linha
 * (1,6 alturas de texto, como sempre); as seguintes usam o espaçamento de cotas empilhadas do estilo (mínimo de 1,4
 * altura de texto para os rótulos não se encostarem).
 */
export function dimensionLaneOffsetMm(k: number, textMm: number, stackSpacing: number): number {
  const first = textMm * 1.6;
  const pitch = Math.max(textMm * 1.4, stackSpacing);
  return k <= 0 ? first : first + k * pitch;
}

/** Altura da caixa do texto, em corpos da fonte (a mesma do desenho e da seleção). */
export const DIM_TEXT_BOX_EM = 1.25;

/**
 * Faixa, em mm de papel a partir da linha de cota (para fora), ocupada pelos valores puxados com linha de chamada em
 * `lanes` pistas (padrão 1): da linha até o topo da caixa do texto da última pista. A cota seguinte da pilha parte daqui
 * (mais a folga).
 */
export function dimensionLeaderBandMm(textMm: number, stackSpacing: number, lanes = 1): number {
  return dimensionLaneOffsetMm(Math.max(0, lanes - 1), textMm, stackSpacing) + (textMm * DIM_TEXT_BOX_EM) / 2;
}

/** Caixa do texto do valor que a linha de chamada alcança: centro, meia largura (ao longo do texto) e rotação em graus. */
export interface LeaderTextBox {
  c: Vec2;
  hw: number;
  rot: number;
}

/**
 * Linha de chamada do valor: da origem (meio do trecho medido) até a borda do texto, terminando num trecho reto
 * (`leaderLanding`) na direção do texto. Sem cotovelo, o traço vai da origem direto ao início do trecho reto (que sobe à
 * altura do texto quando o texto fica sobre a origem); com cotovelo do usuário, passa por ele. O índice 1 do caminho é
 * sempre o cotovelo (o do usuário ou o automático). Uma regra só para o desenho, a seleção e as alças.
 */
export function dimensionLeaderPath(
  box: LeaderTextBox,
  origin: Vec2,
  style: { textGap?: number; leaderLanding?: number },
  mPerMm: number,
  elbow?: Vec2,
): Vec2[] {
  const landing = leaderStyleOf(style).landingMm * mPerMm;
  const gap = (style.textGap ?? DIM_GAP_MM) * mPerMm * 0.5;
  const r = (box.rot * Math.PI) / 180;
  const ex: Vec2 = { x: Math.cos(r), y: Math.sin(r) };
  const d = (origin.x - box.c.x) * ex.x + (origin.y - box.c.y) * ex.y;
  const s = d >= 0 ? 1 : -1;
  const edge = add(box.c, mul(ex, s * (box.hw + gap)));
  const far = add(edge, mul(ex, s * landing));
  return elbow ? [origin, elbow, far, edge] : [origin, far, edge];
}

/** Arredonda a 1 mm, como o valor exibido pela cota. */
export const roundMm = (m: number): number => Math.round(m * 1000) / 1000;

/**
 * Pontos medidos da cota. Uma extremidade com referência a parede existente segue essa extremidade da parede
 * (decisão 0019); sem a parede, vale o ponto guardado (a cota vira livre). Com `ref.axis`, só a coordenada do
 * eixo acompanha a parede e a outra fica na linha guardada — é o que mantém reta uma cadeia de um lado da planta.
 */
export function dimensionPoints(p: Pick<Project, 'elements'>, d: Dimension): { a: Vec2; b: Vec2 } {
  if (d.angular) return { a: d.angular.center, b: add(d.angular.center, mul(d.angular.to, d.angular.radius)) };
  const a = resolveDimEnd(p as Project, d.refs?.a, d.a);
  const b = resolveDimEnd(p as Project, d.refs?.b, d.b);
  if (d.mode === 'horizontal') return { a, b: { x: b.x, y: a.y } };
  if (d.mode === 'vertical') return { a, b: { x: a.x, y: b.y } };
  return { a, b };
}

/**
 * Estilo efetivo de uma cota: o estilo global com os campos da própria cota (tickStyle, textHeight, precision,
 * prefix, suffix, unit) sobrepondo quando presentes.
 */
export function effectiveDimStyle(style: DimensionStyle, d: Pick<Dimension, 'tickStyle' | 'textHeight' | 'precision' | 'prefix' | 'suffix' | 'unit' | 'showUnit'>): DimensionStyle {
  return {
    ...style,
    ...(d.tickStyle !== undefined ? { tick: d.tickStyle } : {}),
    ...(d.textHeight !== undefined ? { textHeight: d.textHeight } : {}),
    ...(d.precision !== undefined ? { precision: d.precision } : {}),
    ...(d.prefix !== undefined ? { prefix: d.prefix } : {}),
    ...(d.suffix !== undefined ? { suffix: d.suffix } : {}),
    ...(d.unit !== undefined ? { unit: d.unit } : {}),
    ...(d.showUnit !== undefined ? { showUnit: d.showUnit } : {}),
  };
}

/** Valor da cota em metros, arredondado a 1 mm; em cota angular, o ângulo em radianos. */
export function dimensionValue(p: Pick<Project, 'elements'>, d: Dimension): number {
  if (d.angular) return d.angular.value;
  const { a, b } = dimensionPoints(p, d);
  return roundMm(len(sub(b, a)));
}

/** Texto do valor na unidade de comprimento do projeto (padrão: metros com duas casas). */
export const formatDimensionValue = (m: number, units = defaultUnits()): string => formatQuantity(units, 'length', m);

/**
 * Formatação de valor para cotas. Sem unidade (ou com a unidade project), usa a unidade e as casas do projeto; a
 * unidade explícita de arquivos antigos (m, cm ou mm) continua valendo. precision sobrepõe as casas.
 */
export function formatDimension(d: Dimension, meters: number, units = defaultUnits(), style?: Partial<Pick<DimensionStyle, 'unit' | 'precision' | 'prefix' | 'suffix' | 'showUnit'>>): string {
  // Os campos da própria cota sobrepõem o estilo global (quando dado).
  const prefix = d.prefix ?? style?.prefix ?? '';
  const suffix = d.suffix ?? style?.suffix ?? '';
  if (d.angular) {
    const text = formatQuantity(units, 'angle', d.angular.value, { decimals: d.precision ?? style?.precision ?? d.angular.precision, withUnit: !suffix });
    return `${prefix}${text}${suffix}`;
  }
  const dUnit = d.unit ?? style?.unit;
  const unit = dUnit && dUnit !== 'project' ? dUnit : undefined;
  const showUnit = d.showUnit ?? style?.showUnit;
  // `showUnit: false` tira só a unidade métrica ("3,50"); ft-in já traz ′ e ″ no próprio texto (formatQuantity ignora withUnit).
  const text = formatQuantity(units, 'length', meters, { unit, decimals: d.precision ?? style?.precision, withUnit: !suffix && showUnit !== false });
  return `${prefix}${text}${suffix}`;
}

/** Texto mostrado na cota: o texto fixo, se houver algum (sem espaços nas pontas); senão, o valor medido com a formatação da cota (e do estilo/família, quando dado). */
export function dimensionText(p: Pick<Project, 'elements'>, d: Dimension, units: ResolvedUnits, style?: Partial<Pick<DimensionStyle, 'unit' | 'precision' | 'prefix' | 'suffix' | 'showUnit'>>): string {
  const fixed = d.text?.trim();
  return fixed ? fixed : formatDimension(d, dimensionValue(p, d), units, style);
}

export interface DimensionGeometry {
  /** Linha de cota, de uma extremidade à outra. */
  line: [Vec2, Vec2];
  /** Linhas de chamada: do ponto medido até além da linha de cota. */
  extensions: [[Vec2, Vec2], [Vec2, Vec2]];
  /** Marcas a 45° nas extremidades da linha de cota. */
  ticks: [[Vec2, Vec2], [Vec2, Vec2]];
  /** Centro do texto do valor: no meio da cota, acima da linha. */
  textAt: Vec2;
  /** Ângulo do texto em graus, sempre legível pela esquerda ou por baixo (−90 < θ ≤ 90). */
  textRotation: number;
  /** Comprimento medido, em metros. */
  length: number;
}

/** Geometria de uma cota angular: arco, chamadas, marcas e posição do texto. */
export interface AngularDimensionGeometry {
  center: Vec2;
  start: Vec2;
  end: Vec2;
  arc: Vec2[];
  extensions: Array<[Vec2, Vec2]>;
  ticks: [[Vec2, Vec2], [Vec2, Vec2]];
  textAt: Vec2;
  textRotation: number;
  value: number;
}

/** Folga (graus) em torno da vertical: um ruído de cálculo na linha não pode virar o texto de cabeça para baixo. */
const FOLGA_VERTICAL = 0.5;

/** Direção de leitura do texto de uma cota: texto vertical é sempre lido pela direita da folha, em qualquer sentido da linha. */
function anguloDeLeitura(graus: number): number {
  let r = graus;
  while (r > 90 + FOLGA_VERTICAL) r -= 180;
  while (r <= -90 + FOLGA_VERTICAL) r += 180;
  return r;
}

/** Geometria da cota angular a partir do centro, das direções unitárias e do raio. */
export function angularDimensionGeometry(d: Dimension, segments = 24): AngularDimensionGeometry | null {
  const a = d.angular;
  if (!a || !(a.radius > 0)) return null;
  const angleA = Math.atan2(a.from.y, a.from.x);
  const angleB = Math.atan2(a.to.y, a.to.x);
  let delta = angleB - angleA;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  // A volta percorre o arco longo (> π), no sentido contrário ao arco curto: o desenho dos modos menor/maior não muda.
  if (a.side === 'reflex') delta = delta > 0 ? delta - Math.PI * 2 : delta + Math.PI * 2;
  const pointAt = (angle: number, radius: number): Vec2 => ({ x: a.center.x + Math.cos(angle) * radius, y: a.center.y + Math.sin(angle) * radius });
  const arc: Vec2[] = [];
  // Mais segmentos no arco longo para a curvatura não ficar angulosa.
  const steps = Math.max(segments, Math.ceil(segments * Math.abs(delta) / Math.PI));
  for (let i = 0; i <= steps; i++) arc.push(pointAt(angleA + (delta * i) / steps, a.radius));
  const start = arc[0]!;
  const end = arc[arc.length - 1]!;
  const tick = Math.max(0.04, a.radius * 0.05);
  // Marca "/" a 45° da linha de referência (radial), centrada na ponta: é a mesma marca arquitetônica das cotas lineares.
  const tickAt = (angle: number, point: Vec2): [Vec2, Vec2] => {
    const radial = { x: Math.cos(angle), y: Math.sin(angle) };
    const tangent = { x: -Math.sin(angle), y: Math.cos(angle) };
    const sum = { x: radial.x + tangent.x, y: radial.y + tangent.y };
    const k = Math.hypot(sum.x, sum.y);
    const u = { x: sum.x / k, y: sum.y / k };
    return [{ x: point.x - u.x * tick, y: point.y - u.y * tick }, { x: point.x + u.x * tick, y: point.y + u.y * tick }];
  };
  const mid = angleA + delta / 2;
  const textAt = d.textAt ?? pointAt(mid, a.radius + Math.max(0.12, a.radius * 0.12));
  const rotationRaw = (mid * 180) / Math.PI;
  const textRotation = anguloDeLeitura(rotationRaw);
  return {
    center: a.center,
    start,
    end,
    arc,
    // A cota angular não desenha chamadas radiais: elas formavam um V entre as
    // paredes e sugeriam um retorno para fora das referências escolhidas.
    extensions: a.links ?? [],
    ticks: [tickAt(angleA, start), tickAt(angleB, end)],
    textAt,
    textRotation,
    value: Math.abs(delta),
  };
}

/**
 * Cota angular pronta para virar anotação. `side` menor/maior mantém o comportamento de sempre. `reflex` é a volta:
 * complementa o lado `base` (menor ou maior, padrão menor) — 2π − valor do lado complementado — e guarda a direção
 * desse lado em `to`, para a geometria saber qual arco longo desenhar.
 */
export function angularDimensionData(center: Vec2, from: Vec2, to: Vec2, radius: number, side: AngularDimensionSide, refA: string, refB: string, base: 'minor' | 'major' = 'minor'): AngularDimension {
  const minor = Math.acos(Math.max(-1, Math.min(1, from.x * to.x + from.y * to.y)));
  if (side === 'minor') return { refA, refB, center, from, to, radius, side, value: minor };
  if (side === 'major') return { refA, refB, center, from, to: { x: -to.x, y: -to.y }, radius, side, value: Math.PI - minor };
  const complemented = base === 'major' ? { x: -to.x, y: -to.y } : to;
  return { refA, refB, center, from, to: complemented, radius, side, base, value: Math.PI * 2 - (base === 'major' ? Math.PI - minor : minor) };
}

/** Parâmetros de estilo da geometria (mm de papel). Ausentes mantêm os padrões históricos. */
export interface DimensionGeometryOptions {
  extensionGapMm?: number;
  extensionOvershootMm?: number;
  /** Meio comprimento da marca de 45°. */
  tickHalfMm?: number;
  /** Folga entre a linha e o texto 'above'. */
  textGapMm?: number;
  /** Texto centrado sobre a linha (interrompendo-a) em vez de acima. */
  centered?: boolean;
  /** Convenção de leitura: `horizontal` mantém o valor na horizontal mesmo em cota vertical. */
  readConvention?: 'aligned' | 'upright' | 'horizontal';
}

/**
 * Geometria da cota alinhada a–b, em metros. `mPerMm` é quantos metros de mundo cabem em 1 mm de papel
 * (escala da vista / 1000); assim as distâncias de papel (folga, marcas, texto) ficam legíveis em qualquer escala.
 * `offset` leva a linha de cota para o lado esquerdo de a→b (negativo, para o direito).
 */
export function dimensionGeometry(a: Vec2, b: Vec2, offset: number, mPerMm: number, textMm = DIM_TEXT_MM, textAt?: Vec2, opts: DimensionGeometryOptions = {}): DimensionGeometry {
  const d = sub(b, a);
  const length = len(d);
  const u: Vec2 = length > 0 ? { x: d.x / length, y: d.y / length } : { x: 1, y: 0 };
  const n: Vec2 = { x: -u.y, y: u.x };
  const s = offset >= 0 ? 1 : -1;
  const gap = (opts.extensionGapMm ?? DIM_GAP_MM) * mPerMm;
  const over = (opts.extensionOvershootMm ?? DIM_OVERSHOOT_MM) * mPerMm;
  const tick = (opts.tickHalfMm ?? DIM_TICK_HALF_MM) * mPerMm;
  const textGap = (opts.textGapMm ?? DIM_GAP_MM) * mPerMm;
  const ta = add(a, mul(n, offset));
  const tb = add(b, mul(n, offset));
  // Marca a 45° da linha de cota: direção u girada 45° (u + n)/√2.
  const t: Vec2 = mul({ x: u.x + n.x, y: u.y + n.y }, tick / Math.SQRT2);
  const readable = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  // Convenção de leitura 'horizontal': o valor não acompanha a inclinação da linha (comum em cota vertical de prancha).
  const textRotation = opts.readConvention === 'horizontal' ? 0 : anguloDeLeitura(readable);
  // Vetor "para cima" do texto: normal esquerda da direção legível.
  const rad = (textRotation * Math.PI) / 180;
  const up: Vec2 = { x: -Math.sin(rad), y: Math.cos(rad) };
  const mid = mul(add(ta, tb), 0.5);
  return {
    line: [ta, tb],
    extensions: [
      [add(a, mul(n, s * gap)), add(a, mul(n, offset + s * over))],
      [add(b, mul(n, s * gap)), add(b, mul(n, offset + s * over))],
    ],
    ticks: [
      [sub(ta, t), add(ta, t)],
      [sub(tb, t), add(tb, t)],
    ],
    textAt: textAt ?? (opts.centered ? mid : add(mid, mul(up, textGap + (textMm * mPerMm) / 2))),
    textRotation,
    length,
  };
}
