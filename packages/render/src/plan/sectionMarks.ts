import { dist, norm, sub, type Vec2 } from '@hestia/geom';
import {
  sectionLabelOf,
  sectionMarkGeometry,
  sectionMarkLookOf,
  sectionSheetNumberOf,
  sectionPath,
  type Id,
  type Project,
  type SectionMarkGeometry,
  type SectionMarkStyle,
  type SectionView,
} from '@hestia/model';
import { espessuraDeCorte, type PlanPaint } from './style.ts';
import type { Espessura, FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { findMarkerShift, movingMarkOf, obstacleOf, type MarkObstacle, type MovingMark } from './markAvoidance.ts';

/** Marca de corte ou elevação. `dashed` é a pré-visualização da ferramenta. */
export interface MarkSpec {
  a: Vec2;
  b: Vec2;
  /** Vértices intermediários da linha segmentada; ausente = linha reta. */
  vertices?: readonly Vec2[];
  label?: string;
  /** Número da prancha onde a vista está publicada; ausente = "-" dentro da bolha. */
  sheetLabel?: string;
  dashed?: boolean;
  elevation?: boolean;
  /** Desenha a linha da vista (padrão true). `false` = só a marca/pino, sem o traço que liga as pontas. */
  showLine?: boolean;
  /** Aparência configurada na vista; ausente = padrão. */
  mark?: SectionMarkStyle;
  selected?: boolean;
  /** Deslocamento do marcador ao longo da linha (m), calculado só no desenho; nunca gravado no projeto. */
  markerShift?: number;
}

export interface MarkOps {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

export interface MarkLook {
  color: string;
  /** Espessura do traço: em papel (a GPU aplica o zoom) ou em px. Ausente = 1,5 px (prévia), 1 px (elevação) ou 1,2 px. */
  espessura: Espessura;
  /**
   * Espessura do trecho do MEIO da linha, quando a tabela de penas separa as pontas (`espessura`) do meio (marca de corte:
   * pontas grossas, meio fino). Ausente = a linha toda com `espessura`.
   */
  espessuraMeio?: Espessura;
  /** Espessura da bolha e do texto (anotação) quando a tabela de penas separa as pontas da bolha. Ausente = `espessura`. */
  espessuraBolha?: Espessura;
  /** Corpo do texto em mm de papel. Ausente = o padrão do tipo de vista (`sectionMarkLookOf`). */
  fontMm: number;
  selectColor: string;
  /** Denominador da escala da vista (1:100 → 100). */
  scale: number;
}

const EMPTY: MarkOps = { fills: [], strokes: [], labels: [] };

const BOLHA_LADOS = 32;
const circulo = (c: Vec2, r: number): Vec2[] =>
  Array.from({ length: BOLHA_LADOS }, (_, i) => {
    const a = (i * 2 * Math.PI) / BOLHA_LADOS;
    return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
  });

/** Geometria da marca a partir do spec, sem os estilos de pintura. */
function geometryOf(m: MarkSpec, mPerMm: number): SectionMarkGeometry {
  const label = m.dashed ? undefined : m.label;
  return sectionMarkGeometry(
    m.a,
    m.b,
    m.elevation ? 'elevation' : 'section',
    label,
    mPerMm,
    m.mark,
    m.dashed,
    m.dashed ? undefined : m.sheetLabel,
    m.vertices,
    m.showLine !== false,
    m.markerShift ?? 0,
  );
}

/** Converte a geometria da marca em preenchimentos, traços e rótulos no estilo pedido. */
function opsFromGeometry(m: MarkSpec, g: SectionMarkGeometry, theme: PlanTheme, look?: Partial<MarkLook>): MarkOps {
  if (dist(m.a, m.b) < 1e-9) return EMPTY;
  const scale = look?.scale ?? 100;
  const mPerMm = scale / 1000;
  const color = m.dashed ? theme.accent : m.selected ? look?.selectColor ?? theme.select : look?.color ?? theme.ink;
  const espessura: Espessura = look?.espessura ?? { widthPx: m.dashed ? 1.5 : m.elevation ? 1 : 1.2 };
  const fontMm = look?.fontMm ?? sectionMarkLookOf(m.elevation ? 'elevation' : 'section', m.mark).textMm;
  const out: MarkOps = { fills: [], strokes: [], labels: [] };
  // Pontas: setas, hastes e o trecho de linha perto de cada extremidade (e vértice); o resto é o meio.
  const pontasMm = 12 * mPerMm;
  const extremos = [m.a, m.b, ...(m.vertices ?? [])];
  const ehPonta = (a: Vec2, b: Vec2): boolean => extremos.some((q) => dist(q, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) < pontasMm);
  for (const [a, b] of g.segments) {
    const esp = look?.espessuraMeio && !ehPonta(a, b) ? look.espessuraMeio : espessura;
    out.strokes.push({ pts: [a, b], closed: false, ...esp, color, alpha: m.dashed ? 0.95 : 1 });
  }
  for (const ring of g.flags) out.fills.push({ polygons: [[ring]], color, alpha: 1 });
  for (const bub of g.bubbles) out.strokes.push({ pts: circulo(bub.at, bub.r), closed: true, ...(look?.espessuraBolha ?? espessura), color, alpha: m.dashed ? 0.95 : 1 });
  for (const l of g.labels) out.labels.push({ at: l.at, text: l.text, papel: { escala: scale, fontMm }, rotation: l.rotation, center: true, tone: m.elevation ? 'info' : 'accent' });
  return out;
}

/**
 * Linha de corte/elevação em planta: traço-ponto (corte) ou contínua (elevação), com seta curta em cada extremidade
 * apontando para o lado de visão (esquerda de a→b) e o rótulo nas pontas. A geometria nasce em mm de papel
 * (`sectionMarkGeometry`), então a marca tem o mesmo tamanho na tela e na prancha.
 */
export function sectionMarkOps(m: MarkSpec, theme: PlanTheme, look?: Partial<MarkLook>): MarkOps {
  if (dist(m.a, m.b) < 1e-9) return EMPTY;
  const scale = look?.scale ?? 100;
  const g = geometryOf(m, scale / 1000);
  return opsFromGeometry(m, g, theme, look);
}

/** Comprimento do caminho da vista, para limitar o deslocamento do marcador à própria linha. */
function pathLengthOf(a: Vec2, b: Vec2, vertices?: readonly Vec2[]): number {
  const pts = [a, ...(vertices ?? []), b];
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  return total;
}

/** Desvios guardados (o mais antigo sai primeiro): uma casa tem quatro elevações; sobra para várias plantas. */
const TETO_DESVIOS = 64;
const desvios = new Map<string, number>();

/**
 * `findMarkerShift` testa a colisão a cada passo ao longo da linha e só depende do que está na chave. As marcas quase
 * nunca mudam, mas a planta é remontada a cada edição e a cada faixa de zoom: o resultado fica guardado.
 */
function desvioGuardado(mark: MovingMark, obstacles: readonly MarkObstacle[], assinaturaDosObstaculos: string, u: Vec2, maxShift: number, mPerMm: number): number {
  const chave = `${JSON.stringify(mark)}|${assinaturaDosObstaculos}|${u.x}|${u.y}|${maxShift}|${mPerMm}`;
  const pronto = desvios.get(chave);
  if (pronto !== undefined) return pronto;
  const desvio = findMarkerShift(mark, obstacles, u, maxShift, mPerMm);
  desvios.set(chave, desvio);
  if (desvios.size > TETO_DESVIOS) desvios.delete(desvios.keys().next().value!);
  return desvio;
}

interface MarkItem {
  view: SectionView;
  spec: MarkSpec;
  geometry: SectionMarkGeometry;
  look: Partial<MarkLook>;
}

/**
 * Todas as marcas de cortes e elevações do projeto, para a planta. A categoria `annotation` manda na visibilidade,
 * cor e espessura; a vista selecionada sai na cor de seleção. O marcador de elevação que cai sobre um marcador ou uma
 * linha de corte desliza ao longo da própria linha de elevação (determinístico, só no desenho): a mesma geometria vale
 * para a tela, a prancha e o PDF, e o projeto não é alterado.
 */
export function sectionMarksOf(
  p: Pick<Project, 'views' | 'elements' | 'sheets'>,
  theme: PlanTheme,
  paint: PlanPaint,
  scale: number,
  selection: Id[] = [],
  opts: { elevationLines?: boolean } = {},
): MarkOps {
  const out: MarkOps = { fills: [], strokes: [], labels: [] };
  if (!paint.visible) return out;
  const mPerMm = scale / 1000;
  const items: MarkItem[] = [];
  for (const view of p.views) {
    if (view.mark?.visible === false) continue;
    const path = sectionPath(p, view);
    const a = path[0]!, b = path[path.length - 1]!;
    const vertices = path.slice(1, -1);
    const elevation = view.kind === 'elevation';
    const spec: MarkSpec = {
      a,
      b,
      ...(vertices.length > 0 ? { vertices } : {}),
      label: sectionLabelOf(view),
      sheetLabel: sectionSheetNumberOf(p, view.id),
      elevation,
      showLine: !elevation || opts.elevationLines !== false,
      mark: view.mark,
      selected: selection.includes(view.id),
    };
    const look: Partial<MarkLook> = {
      color: paint.color ?? theme.ink,
      espessura: paint.pen ? paint.pen['cutMark.ends'] : espessuraDeCorte(paint),
      ...(paint.pen ? { espessuraMeio: paint.pen['cutMark.mid'], espessuraBolha: paint.pen.dim } : {}),
      fontMm: sectionMarkLookOf(view.kind, view.mark).textMm,
      selectColor: theme.select,
      scale,
    };
    items.push({ view, spec, geometry: geometryOf(spec, mPerMm), look });
  }
  const obstacles: MarkObstacle[] = [];
  for (const it of items) {
    if (it.view.kind === 'elevation') continue;
    const obs = obstacleOf(it.geometry);
    if (it.spec.showLine) {
      // A linha de corte conta inteira (tracejado e vãos): o marcador não fica no vão de um traço-ponto por acaso.
      // Os pedaços tracejados já não importam: o caminho inteiro os substitui.
      obs.segments = [];
      const pts = [it.spec.a, ...(it.spec.vertices ?? []), it.spec.b];
      for (let i = 1; i < pts.length; i++) obs.segments.push([pts[i - 1]!, pts[i]!] as const);
    }
    obstacles.push(obs);
  }
  const assinaturaDosObstaculos = JSON.stringify(obstacles);
  for (const item of items) {
    if (item.view.kind !== 'elevation') continue;
    const look = item.spec.mark;
    if (sectionMarkLookOf('elevation', look).placement !== 'middle') continue;
    const marker = movingMarkOf(item.geometry);
    if (marker.circles.length === 0 && marker.polygons.length === 0) continue;
    const len = pathLengthOf(item.spec.a, item.spec.b, item.spec.vertices);
    const u = norm(sub(item.spec.b, item.spec.a));
    const shift = desvioGuardado(marker, obstacles, assinaturaDosObstaculos, u, len / 2, mPerMm);
    if (shift !== 0) {
      item.spec = { ...item.spec, markerShift: shift };
      item.geometry = geometryOf(item.spec, mPerMm);
    }
  }
  for (const item of items) {
    const o = opsFromGeometry(item.spec, item.geometry, theme, item.look);
    out.fills.push(...o.fills);
    out.strokes.push(...o.strokes);
    out.labels.push(...o.labels);
  }
  return out;
}
