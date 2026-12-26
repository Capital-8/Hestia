import {
  DEFAULT_VIEW_GRAPHICS,
  GRAPHICS_CATEGORIES,
  defaultOverride,
  detailOf,
  graphicsOf,
  planGraphicsOf,
  planGraphicsSaved,
  lineWeightMm,
  PLAN_VISUAL_STYLES,
  apresentacaoDe,
  type Apresentacao,
  type CategoryOverride,
  type DetailLevel,
  type GraphicsCategory,
  type Id,
  type PartialStructure,
  type Project,
  type ProjectGraphics,
  type VisualStyle,
  penKeysOfCategory,
} from '@hestia/model';
import { mix } from './color.ts';
import { espessuraDePapel } from './espessura.ts';
import { penDaCategoria, penEspessuras, penTracos, type PenEspessuras, type PenTracos } from './penas.ts';
import type { Espessura, FillOp, LabelOp, StrokeOp } from './types.ts';

/** Estilo visual que a planta desenha (decisão 0015 §2.3): arame, linha oculta (o padrão) ou sombreado. */
export type PlanVisual = Extract<VisualStyle, 'wireframe' | 'hiddenLine' | 'shaded'>;

/**
 * Como uma categoria aparece na planta nesta vista: visibilidade, cor (substitui a do material), meio-tom, transparência
 * e as larguras de linha em px de tela (corte e projeção), já convertidas por `paperMmToPx`.
 */
export interface PlanPaint {
  visible: boolean;
  visual: PlanVisual;
  /** Estilo de prancha técnica ligado nesta vista (`ViewGraphics.estiloPrancha`): só vale em linha oculta. */
  prancha: boolean;
  /** Denominador da escala da vista (100 = 1:100): a hachura de prancha mede passo e linha no papel com ele. */
  escala?: number;
  /** Cor de base das superfícies desta categoria nesta vista; null = a do material. */
  color: string | null;
  /** Cor pedida nesta vista (vale sobre a cor das linhas da tabela de penas). */
  corDaVista?: string;
  halftone: boolean;
  /** 0..1 — mistura da cor com o papel (0 = cor original; 1 = papel). */
  clareamento: number;
  /** 0..1 — opacidade do preenchimento/hachura e das linhas (1 = opaco). */
  opacidade: number;
  /** Fator das alphas dos preenchimentos: 1 − transparência. */
  alpha: number;
  /** Largura do que é cortado (contornos principais), em px no zoom da vista. */
  cutPx: number;
  /** Largura do que está acima/abaixo do corte, além, e das linhas finas do elemento, em px no zoom da vista. */
  projPx: number;
  /** Espessura de corte em mm de papel (a GPU aplica o zoom): para os traços da categoria. */
  cut: Espessura;
  /** Espessura de projeção em mm de papel (a GPU aplica o zoom): para os traços da categoria. */
  proj: Espessura;
  /**
   * Tabela única de penas já na escala da vista (só em projeto com `graphics.penTable`; ausente = tabela antiga). Todas as linhas
   * da tabela por chave: estrutura e revestimento da parede, hachura, eixo, marca de corte etc.
   */
  pen?: PenEspessuras;
  /** Cor e traço próprios das linhas da tabela (junto de `pen`). */
  penTraco?: PenTracos;
  /** Linhas de dentro da categoria (tabela única): divisas internas, degraus, linhas de camada. */
  inner?: Espessura;
}

/** Gráficos da planta de um nível já resolvidos para o desenho (com o zoom corrente). */
export interface PlanStyle {
  scale: number;
  detail: DetailLevel;
  visual: PlanVisual;
  partial: PartialStructure;
  paint: Record<GraphicsCategory, PlanPaint>;
}

const isPlanVisual = (v: VisualStyle): v is PlanVisual => (PLAN_VISUAL_STYLES as readonly VisualStyle[]).includes(v);

function paintOf(gp: ProjectGraphics, c: GraphicsCategory, ov: CategoryOverride, zoom: number, scale: number, visual: PlanVisual, prancha: boolean, apresentacao?: Apresentacao, pen?: PenEspessuras, tracos?: PenTracos): PlanPaint {
  const base = gp.categories[c];
  const espessura = (weight: number): Espessura => espessuraDePapel(lineWeightMm(gp.lineWeights, weight, scale), zoom, scale);
  // Com a tabela única de penas, a linha da categoria manda; a exceção da vista (peso 1–16) continua valendo sobre ela.
  const dela = pen ? penDaCategoria(pen, c) : undefined;
  const cut = ov.cutWeight !== undefined || !dela ? espessura(ov.cutWeight ?? base.cutWeight) : dela.cut;
  const proj = ov.projectionWeight !== undefined || !dela ? espessura(ov.projectionWeight ?? base.projectionWeight) : dela.proj;
  const ap = apresentacao ? apresentacaoDe(apresentacao) : undefined;
  const halftone = ap ? ap.tone === 'halftone' || ov.halftone : ov.halftone;
  const clareamento = ap ? Math.max(ap.clareamento ?? (ap.tone === 'halftone' ? 0.5 : 0), ov.halftone ? 0.5 : 0) : halftone ? 0.5 : 0;
  return {
    visible: ov.visible && (ap ? ap.tone !== 'hidden' : true),
    visual,
    prancha,
    escala: scale,
    // A cor própria da linha da tabela (corte da categoria) vale quando a vista não pede outra.
    color: ov.color ?? (dela ? (tracos?.[penKeysOfCategory(c).cut]?.color ?? null) : null),
    ...(ov.color ? { corDaVista: ov.color } : {}),
    halftone,
    clareamento,
    opacidade: ap?.opacidade ?? 1,
    alpha: 1 - ov.transparency,
    cutPx: cut.widthPx,
    projPx: proj.widthPx,
    cut,
    proj,
    ...(pen ? { pen, ...(tracos ? { penTraco: tracos } : {}), ...(dela?.inner ? { inner: dela.inner } : {}) } : {}),
  };
}

/**
 * Gráficos da planta do nível para o desenho: escala, detalhe, estilo visual e substituições por categoria, com as
 * larguras em px de tela no `zoom` corrente. Sem gráficos salvos na planta, o detalhe é o do projeto (`settings.detail`),
 * como antes da decisão 0015; com eles, vale `detailOf` (pela escala). `planId` (decisão 0060): planta de disciplina do
 * nível; ausente, desconhecida ou de outro nível = planta padrão (`Level.graphics`), o comportamento de sempre.
 *
 * `apresentacoes` (plano de UX de 2026-11-23) é a apresentação da disciplina de trabalho por categoria (tom, clareamento e
 * opacidade). Sem o mapa, o resultado é o de hoje.
 */
export function planStyleOf(p: Project, levelId: Id, zoom: number, scaleOverride?: number, planId?: Id, apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>): PlanStyle {
  const g = planGraphicsOf(p, levelId, planId);
  const gp = graphicsOf(p);
  const visual: PlanVisual = isPlanVisual(g.style) ? g.style : 'hiddenLine';
  // Linha oculta é o visual de prancha de CAD (superfícies em papel, hachura cinza, pesos pela escala); a cor de material
  // só aparece no Sombreado. O campo antigo `estiloPrancha` das vistas é ignorado.
  const prancha = true;
  const saved = planGraphicsSaved(p, levelId, planId);
  const detail: DetailLevel = saved ? detailOf(g, gp) : (p.settings.detail ?? 'medium');
  const escala = scaleOverride && scaleOverride > 0 ? scaleOverride : g.scale;
  const paint = {} as Record<GraphicsCategory, PlanPaint>;
  const pen = gp.penTable ? penEspessuras(gp.penTable, zoom, escala) : undefined;
  const tracos = gp.penTable ? penTracos(gp.penTable) : undefined;
  for (const c of GRAPHICS_CATEGORIES) paint[c] = paintOf(gp, c, g.overrides[c], zoom, escala, visual, prancha, apresentacoes?.[c], pen, tracos);
  return { scale: escala, detail, visual, partial: g.partialStructure, paint };
}

/**
 * Espessura de corte da categoria como `Espessura` (papel + largura do zoom de construção): é o que o traço leva para a
 * GPU aplicar o zoom. Estilo montado à mão, sem `cut` (testes), cai na largura em px.
 */
export const espessuraDeCorte = (pt: Pick<PlanPaint, 'cutPx' | 'cut'>): Espessura => pt.cut ?? { widthPx: pt.cutPx };
/** Espessura de projeção da categoria como `Espessura` (ver `espessuraDeCorte`). */
export const espessuraDeProjecao = (pt: Pick<PlanPaint, 'projPx' | 'proj'>): Espessura => pt.proj ?? { widthPx: pt.projPx };

/** Estilo de uma categoria sem substituição nenhuma (padrão do Hestia) no `zoom` dado. */
export function defaultPaint(c: GraphicsCategory, zoom: number): PlanPaint {
  return paintOf(graphicsOf({}), c, defaultOverride(), zoom, DEFAULT_VIEW_GRAPHICS.scale, 'hiddenLine', true);
}

/**
 * Cor de uma superfície da categoria: a do material (ou a substituída na vista) misturada com o papel por `t`. No
 * sombreado (`shaded`) vai sem mistura, na cor do material. Em linha oculta com o estilo de prancha, é sempre o papel.
 */
export function surfaceColor(materialColor: string, paper: string, t: number, pt: PlanPaint): string {
  if (pt.visual === 'hiddenLine' && pt.prancha) return paper;
  const base = pt.color ?? materialColor;
  return pt.visual === 'shaded' ? base : mix(base, paper, t);
}

interface Ops {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}

/**
 * Aplica o estilo de uma categoria às operações dela: no arame, só as faixas de contorno; transparência nas alphas das
 * superfícies (não nos contornos); clareamento (mistura com o papel) nas cores de preenchimento, hachura e traço; e a
 * opacidade da apresentação nas alphas (as linhas nunca abaixo de 0,3, para não sumirem).
 */
export function paintOps(ops: Ops, pt: PlanPaint, paper: string): Ops {
  const wire = pt.visual === 'wireframe';
  const clareamento = pt.clareamento ?? 0;
  const op = Math.min(1, Math.max(0, pt.opacidade ?? 1));
  if (!wire && pt.alpha === 1 && !pt.halftone && clareamento === 0 && op === 1) return ops;
  const clarear = (color: string): string => (clareamento > 0 ? mix(color, paper, clareamento) : color);
  const fills: FillOp[] = [];
  for (const f of ops.fills) {
    if (wire && !f.contour) continue;
    const k = f.contour ? op : pt.alpha * op;
    const out: FillOp = { polygons: f.polygons, color: f.doPapel ? f.color : clarear(f.color), alpha: f.alpha * k };
    if (f.contour) out.contour = true;
    if (f.faixa) out.faixa = f.faixa;
    if (f.doPapel) out.doPapel = true;
    if (f.deslocamentoPx) out.deslocamentoPx = f.deslocamentoPx;
    if (f.hatch) out.hatch = { ...f.hatch, color: clarear(f.hatch.color), alpha: (f.hatch.alpha ?? 1) * k };
    fills.push(out);
  }
  let strokes = ops.strokes;
  if (pt.clareamento > 0) strokes = strokes.map((s) => ({ ...s, color: clarear(s.color) }));
  if (op < 1) {
    const linha = Math.max(0.3, op);
    strokes = strokes.map((s) => ({ ...s, alpha: (s.alpha ?? 1) * linha }));
  }
  return { fills, strokes, labels: ops.labels };
}
