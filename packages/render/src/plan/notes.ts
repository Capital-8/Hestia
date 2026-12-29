import { angularDimensionGeometry, dimensionFormatStyle, dimensionPoints, dimensionStyleFor, dimensionValue, DIM_TEXT_MM, formatDimension, isElementRef, levelDimensions, levelRoomSeparators, levelTexts, planAnnotationsOf, planOwnsAnnotations, planViewFor, resolveViewProfile, textFamilyFor, unitsOf, type AreaPlan, type AreaPlanAnnotations, type Dimension, type DimensionStyle, type Id, type Project, type TextNote } from '@hestia/model';
import { resolveAngularDimension } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import type { Viewport } from '../viewport.ts';
import { ALCA_PX, poligonoEm, quadradoEm, tracoEm } from './marcadores.ts';
import { revisionCloudOps, spotAnnotationOps, symbolAnnotationOps } from './extraAnnotations.ts';
import { elementTagOps, noteLabel } from './tags.ts';
import { drawDimension, layoutDimensions, type DimItem } from './dimDraw.ts';
import { espessuraDeCorte, espessuraDeProjecao, type PlanPaint } from './style.ts';
import { espessuraVezes } from './espessura.ts';
import { detailLineStyledOps } from './lineStyleOps.ts';
import { filledRegionOps } from './regionOps.ts';
import type { Lang } from '../i18n.ts';
import { type FillOp, type LabelOp, type StrokeOp } from './types.ts';

/** Cores e seleção para desenhar as anotações. */
export interface NoteLook {
  ink: string;
  select: string;
  /** Cor do realce sob o cursor (ausente usa `select`). */
  hoverColor?: string;
  paper?: string;
  selection: Id[];
  /** Estilo global de cotas (ausente usa o padrão). */
  dimStyle?: DimensionStyle;
  /** Cota sob o cursor: destacada inteira (linha, chamadas, marcadores e texto). */
  hover?: Id | null;
  /** Verdadeiro quando o chamador é uma vista de corte/elevação. */
  isSection?: boolean;
  /**
   * Cotas cujo TEXTO não sai (linha, chamadas e marcadores ficam). O canvas ao vivo passa a cota que tem o campo de valor
   * aberto (a caixa editável do overlay desenha o texto por cima); impressão e PDF não passam, então não mudam.
   */
  textoOculto?: ReadonlySet<Id>;
  /** Idioma dos textos gerados (rótulo da região preenchida); ausente = pt. */
  lang?: Lang;
  /** Visibilidade "Chamadas" da vista; `false` omite as chamadas de armadura sem esconder as demais etiquetas. */
  mostrarArmaduraChamadas?: boolean;
  /** Âncoras já resolvidas das chamadas (corte/elevação); ausente = resolve na planta. */
  armaduraAnchors?: ReadonlyMap<Id, Vec2>;
  /** Chave estável do cache de posicionamento das chamadas (ex.: anotações da vista). */
  cacheKey?: object;
}

/** Espessura relativa das linhas de separação selecionadas (um pouco maior que a normal, traço mantido). */
const SEPARATOR_SELECTED_WIDTH = 1.5;

/** Largura média de um caractere, em múltiplos do corpo da fonte (a mesma estimativa da seleção em `annotationPick`). */
const CARACTERE_EM = 0.6;
/** Entrelinha, em múltiplos do corpo (o CSS de `.plan-note` usa 1,15; aqui um pouco de folga para a caixa). */
const LINHA_EM = 1.25;
/** Folga entre o texto e a moldura da caixa (`TextNote.frame`), em mm de papel. */
const MOLDURA_MM = 0.35;
/** Folga da caixa de seleção em volta do bloco, em mm de papel. */
const SELECAO_MM = 0.8;
/** Meio lado da alça quadrada do texto, em pixels de tela (o ponto de ancoragem é `text.at`). */
const ALCA_TEXTO_PX = 4;
/** Meio lado do losango da alça de texto da cota selecionada, em pixels de tela (o quadrado de afastamento usa `ALCA_PX`). */
const ALCA_LOSANGO_PX = 6;
/** Espessura das linhas da cota em destaque (hover/seleção) em relação à normal. */
const DIM_ESTADO_FATOR = 1.5;
/** Alfa do realce leve sob o cursor (o preenchimento não esconde o desenho de trás). */
const HOVER_ALPHA = 0.12;

/**
 * Linhas do texto: as quebras de `\n` e, quando há `width` (mm de papel), a quebra por largura. A largura do caractere
 * é estimada (`CARACTERE_EM` do corpo), a mesma conta da caixa da moldura e da seleção do texto.
 */
export function linhasDoTexto(text: string, fontMm: number, widthMm?: number): string[] {
  const paragrafos = text.split('\n');
  if (!widthMm || widthMm <= 0 || fontMm <= 0) return paragrafos;
  const porLinha = Math.max(1, Math.floor(widthMm / (fontMm * CARACTERE_EM)));
  const linhas: string[] = [];
  for (const paragrafo of paragrafos) {
    let atual = '';
    for (const palavra of paragrafo.split(' ')) {
      let resto = palavra;
      while (resto.length > porLinha) {
        if (atual) {
          linhas.push(atual);
          atual = '';
        }
        linhas.push(resto.slice(0, porLinha));
        resto = resto.slice(porLinha);
      }
      const candidata = atual ? `${atual} ${resto}` : resto;
      if (candidata.length <= porLinha) atual = candidata;
      else {
        linhas.push(atual);
        atual = resto;
      }
    }
    linhas.push(atual);
  }
  return linhas;
}

/** Bloco do texto em metros: as linhas (quebradas como na tela) e a largura/altura da caixa. */
export interface TextBlockModel {
  lines: string[];
  /** Largura da caixa em metros (a de `width`, ou a estimada pelo maior verso). */
  w: number;
  /** Altura da caixa em metros (todas as linhas). */
  h: number;
}

/** Bloco de um texto em metros: `width` limita a largura e quebra as linhas; `height` é o corpo em mm de papel. */
export function textBlockModel(t: Pick<TextNote, 'text' | 'height' | 'width'>, escala: number): TextBlockModel {
  const mPerMm = escala / 1000;
  const fontMm = t.height > 0 ? t.height : DIM_TEXT_MM;
  const lines = linhasDoTexto(t.text, fontMm, t.width);
  const doVerso = Math.max(1, ...lines.map((l) => l.length)) * fontMm * CARACTERE_EM;
  const w = (t.width && t.width > 0 ? t.width : doVerso) * mPerMm;
  const h = Math.max(1, lines.length) * fontMm * LINHA_EM * mPerMm;
  return { lines, w, h };
}

/**
 * Ponto da alça de movimento: canto inferior esquerdo da caixa de seleção do texto. Fica fora do bloco (o texto é
 * desenhado por cima do canvas), para o quadradinho não sumir atrás das letras; é o mesmo ponto que `textGripAt` pega.
 */
export function alcaDoTextoEm(t: Pick<TextNote, 'at' | 'text' | 'height' | 'width' | 'rotation'>, escala: number): Vec2 {
  const b = textBlockModel(t, escala);
  const folga = (SELECAO_MM + MOLDURA_MM) * escala / 1000;
  const hw = b.w / 2 + folga;
  const hh = b.h / 2 + folga;
  const r = (t.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  // Canto inferior esquerdo no referencial do texto: x negativo, y negativo (o eixo y do modelo aponta para cima).
  return { x: t.at.x + -hw * c - -hh * s, y: t.at.y + -hw * s + -hh * c };
}

/**
 * Retângulo do bloco (polígono fechado) centrado em `at`, girado por `rotation` graus (o mesmo sentido do texto na
 * planta) e com `folga` em metros em cada lado. É a caixa da moldura, da seleção e do realce sob o cursor.
 */
export function blocoEm(at: Vec2, w: number, h: number, rotation: number, folga = 0): Vec2[] {
  const hw = w / 2 + folga;
  const hh = h / 2 + folga;
  const r = (rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: at.x + x! * c - y! * s, y: at.y + x! * s + y! * c }));
}

/**
 * Anotações que a vista desenha: as próprias da planta de área (`plan.annotations`) ou, sem elas, as do nível. O perfil
 * da vista filtra o que aparece (a mesma regra de `build.ts`), para o destaque não cercar anotação oculta. `planId` de
 * planta de disciplina (decisão 0060 §5): ela é DONA das suas anotações (ausente = vazio), nunca herda as do nível, e
 * não tem perfil de camadas (é de piso: o que a categoria `annotation` esconde já sai em `noteOps`).
 */
export function drawnAnnotations(p: Project, levelId: Id, plan?: AreaPlan, planId?: Id): AreaPlanAnnotations {
  const pv = plan ? undefined : planViewFor(p, levelId, planId);
  if (pv) return planAnnotationsOf(pv);
  const all: AreaPlanAnnotations = plan && planOwnsAnnotations(plan) ? planAnnotationsOf(plan) : annotationsOfLevel(p, levelId);
  if (!plan) return all;
  const prof = resolveViewProfile(plan).layers;
  return {
    dimensions: prof.dimensions ? all.dimensions : [],
    texts: prof.texts ? all.texts : [],
    detailLines: prof.detail ? all.detailLines : [],
    detailRegions: prof.detail ? all.detailRegions : [],
    tags: prof.tags ? all.tags : [],
    spots: prof.tags ? (all.spots ?? []) : [],
    revisionClouds: prof.detail ? (all.revisionClouds ?? []) : [],
    symbols: prof.tags ? (all.symbols ?? []) : [],
  };
}

export interface NoteOps {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
  /**
   * Regiões preenchidas "atrás do modelo": quem monta a planta desenha estas listas antes do modelo (o corte e a elevação,
   * que têm uma só camada, as somam ao começo das suas).
   */
  atras?: { fills: FillOp[]; strokes: StrokeOp[]; labels: LabelOp[] };
}

/**
 * Itens de cota prontos para o desenho (pontos medidos ou geometria angular + texto formatado com o estilo): o MESMO
 * caminho da planta, da planta de área, do corte e da elevação. A família gravada na cota (`Dimension.familyId`) entra
 * com o seu estilo e com a sua formatação; sem família, vale o estilo global da vista (comportamento antigo).
 */
export function dimensionItems(p: Project, levelId: Id, dims: readonly Dimension[], style?: DimensionStyle, lang?: Lang): DimItem[] {
  const units = unitsOf(p, lang ?? p.lang ?? 'pt');
  const familyOf = (d: Dimension): DimensionStyle | undefined => (d.familyId ? dimensionStyleFor(p.settings, d) : undefined);
  const texto = (d: Dimension): string => {
    const fixo = d.text?.trim();
    return fixo ? fixo : formatDimension(d, dimensionValue(p, d), units, dimensionFormatStyle(familyOf(d) ?? style));
  };
  const out: DimItem[] = [];
  for (const d of dims) {
    if (d.angular) {
      const rd = resolveAngularDimension(p, levelId, d);
      const ang = angularDimensionGeometry(rd);
      if (!ang) continue;
      const family = familyOf(d);
      out.push({ d, a: rd.a, b: rd.b, text: texto(rd), ang, ...(family ? { style: family } : {}) });
      continue;
    }
    const { a, b } = dimensionPoints(p, d);
    const family = familyOf(d);
    out.push({ d, a, b, text: texto(d), ...(family ? { style: family } : {}) });
  }
  return out;
}

/**
 * Anotações do nível no mesmo formato da vista (`AreaPlanAnnotations`): é o fallback da planta de área quando ela ainda
 * não tem anotações próprias. As linhas de separação continuam no nível e não entram neste conjunto.
 */
export function annotationsOfLevel(p: Project, levelId: Id): AreaPlanAnnotations {
  const level = p.levels.find((x) => x.id === levelId);
  return {
    dimensions: levelDimensions(p, levelId),
    texts: levelTexts(p, levelId),
    detailLines: level?.detailLines ?? [],
    detailRegions: level?.detailRegions ?? [],
    tags: level?.tags ?? [],
    spots: level?.spots ?? [],
    revisionClouds: level?.revisionClouds ?? [],
    symbols: level?.symbols ?? [],
  };
}

/**
 * Cotas e textos do nível na planta (decisão 0019). Só desenha com a categoria 'annotation' visível; a espessura é a de
 * corte dela. O texto do valor sai centrado acima da linha de cota, com o tamanho de `DIM_TEXT_MM` em papel.
 *
 * `annotations` (planta de área) substitui as anotações do nível: usa as cotas, textos, linhas/regiões de detalhe e
 * etiquetas de elemento DA VISTA, sem somar as do nível. Sem ele, o comportamento é o de sempre. As linhas de separação
 * de ambiente não são anotação de vista: continuam vindo do nível (com `annotations`, o chamador as desenha).
 */
export function noteOps(p: Project, levelId: Id, pt: PlanPaint, look: NoteLook, scale: number, v?: Viewport, annotations?: AreaPlanAnnotations): NoteOps {
  const out: NoteOps = { fills: [], strokes: [], labels: [] };
  if (!pt.visible) return out;
  const color = pt.color ?? look.ink;
  const picked = (id: Id): boolean => look.selection.includes(id);
  const level = p.levels.find((x) => x.id === levelId);
  const dimensions = annotations ? annotations.dimensions : levelDimensions(p, levelId);
  const texts = annotations ? annotations.texts : levelTexts(p, levelId);
  const detailLines = annotations ? annotations.detailLines : (level?.detailLines ?? []);
  const detailRegions = annotations ? annotations.detailRegions : (level?.detailRegions ?? []);
  const spots = annotations ? (annotations.spots ?? []) : (level?.spots ?? []);
  const revisionClouds = annotations ? (annotations.revisionClouds ?? []) : (level?.revisionClouds ?? []);
  const symbols = annotations ? (annotations.symbols ?? []) : (level?.symbols ?? []);
  const corte = espessuraDeCorte(pt);
  const projecao = espessuraDeProjecao(pt);
  // Disposição das cotas da vista: o texto que não cabe sai com linha de chamada e os rótulos não se sobrepõem.
  const layouts = layoutDimensions(dimensionItems(p, levelId, dimensions, look.dimStyle, look.lang ?? p.lang), { scale, style: look.dimStyle, v });
  const refTargets = (r: NonNullable<Dimension['refs']>['a'], targetId: Id): boolean =>
    !!r && (isElementRef(r) ? r.elementId === targetId : r.wallId === targetId);
  const singleSelectedId = look.selection.length === 1 ? look.selection[0]! : null;
  for (const l of layouts) {
    const id = l.item.d.id;
    const attached = singleSelectedId !== null && (refTargets(l.item.d.refs?.a, singleSelectedId) !== refTargets(l.item.d.refs?.b, singleSelectedId));
    const sel = picked(id) || attached;
    const hov = !sel && look.hover === id;
    const estado = sel || hov;
    const c = sel ? look.select : hov ? (look.hoverColor ?? look.select) : color;
    const d = drawDimension(l, scale, { color: c, fina: projecao, marcador: corte, fator: estado ? DIM_ESTADO_FATOR : 1 });
    out.fills.push(...d.fills);
    out.strokes.push(...d.strokes);
    if (!look.textoOculto?.has(id)) out.labels.push(...d.labels);
  }
  for (const t of texts) {
    const tf = textFamilyFor(p.settings, t.familyId);
    const effHeight = t.height > 0 ? t.height : tf.textMm;
    const effBold = t.bold ?? tf.bold;
    const effItalic = t.italic ?? tf.italic;
    const effUnderline = t.underline ?? tf.underline;
    const effFrame = t.frame ?? tf.frame;
    const effText = { ...t, height: effHeight };
    const selecionado = picked(t.id);
    const c = selecionado ? look.select : color;
    const mPorMm = scale / 1000;
    const bloco = textBlockModel(effText, scale);
    if (t.leader) {
      for (let i = 0; i < t.leader.length - 1; i++) out.strokes.push({ pts: [t.leader[i]!, t.leader[i + 1]!], closed: false, ...projecao, color: c, alpha: 1 });
      if (t.leader.length >= 2 && tf.leaderArrow !== 'none') {
        const tip = t.leader[0]!;
        const nxt = t.leader[1]!;
        const dx = nxt.x - tip.x;
        const dy = nxt.y - tip.y;
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          const ux = dx / len;
          const uy = dy / len;
          const sz = Math.max(1.8 * mPorMm, 0.04);
          if (tf.leaderArrow === 'arrow') {
            out.fills.push({ polygons: [[[tip, { x: tip.x + ux * sz - uy * sz * 0.38, y: tip.y + uy * sz + ux * sz * 0.38 }, { x: tip.x + ux * sz + uy * sz * 0.38, y: tip.y + uy * sz - ux * sz * 0.38 }]]], color: c, alpha: 1 });
          } else if (tf.leaderArrow === 'dot') {
            const r = sz * 0.35;
            const pts = Array.from({ length: 10 }, (_, k) => {
              const a = (k / 10) * Math.PI * 2;
              return { x: tip.x + Math.cos(a) * r, y: tip.y + Math.sin(a) * r };
            });
            out.fills.push({ polygons: [[pts]], color: c, alpha: 1 });
          } else if (tf.leaderArrow === 'slash') {
            const nx = -uy * sz * 0.5;
            const ny = ux * sz * 0.5;
            out.strokes.push({ pts: [{ x: tip.x - nx - ux * sz * 0.3, y: tip.y - ny - uy * sz * 0.3 }, { x: tip.x + nx + ux * sz * 0.3, y: tip.y + ny + uy * sz * 0.3 }], closed: false, ...corte, color: c, alpha: 1 });
          }
        }
      }
    }
    // Moldura do texto (`frame`): fundo do papel e contorno em volta do bloco, quebrado por `width` quando houver.
    if (effFrame || tf.opaqueBackground) {
      const folga = MOLDURA_MM * mPorMm;
      out.fills.push({ polygons: [[blocoEm(t.at, bloco.w, bloco.h, t.rotation, folga)]], color: look.paper ?? '#fbfbfa', alpha: 1 });
      if (effFrame) out.strokes.push({ pts: blocoEm(t.at, bloco.w, bloco.h, t.rotation, folga), closed: true, ...projecao, color: c, alpha: 1 });
    }
    // Seleção: caixa em volta do bloco e o quadradinho da alça no canto inferior esquerdo, fora do texto.
    if (selecionado) {
      out.strokes.push({ pts: blocoEm(t.at, bloco.w, bloco.h, t.rotation, (MOLDURA_MM + SELECAO_MM) * mPorMm), closed: true, widthPx: 2, color: look.select, alpha: 1 });
      const q = quadradoEm(alcaDoTextoEm(effText, scale), ALCA_TEXTO_PX);
      out.fills.push({ ...q.fill, color: '#ffffff', alpha: 1 });
      out.strokes.push({ ...q.traco, widthPx: 1.5, color: look.select, alpha: 1 });
    }
    const label = noteLabel(t.at, t.text, effHeight, scale, t.rotation);
    if (t.width) label.papel = { ...label.papel!, widthMm: t.width };
    // `whiteSpace: pre-wrap` preserva as quebras de `\n` (e as de `width`) no texto de tela; a cor de seleção tinge o texto.
    out.labels.push({ ...label, whiteSpace: 'pre-wrap', bold: effBold, italic: effItalic, underline: effUnderline, align: t.align, ...(selecionado ? { color: look.select } : {}) });
  }
  for (const line of detailLines) {
    const d = detailLineStyledOps({ p, line, scale, projecao, ink: color, select: look.select, selected: picked(line.id) });
    out.strokes.push(...d.strokes);
    out.labels.push(...d.labels);
  }
  for (const region of detailRegions) {
    const r = filledRegionOps({ p, region, scale, projecao, ink: color, select: look.select, selected: picked(region.id), paper: look.paper ?? '#fbfbfa', lang: look.lang });
    out.fills.push(...r.frente.fills);
    out.strokes.push(...r.frente.strokes);
    out.labels.push(...r.frente.labels);
    if (r.atras.fills.length || r.atras.strokes.length || r.atras.labels.length) {
      out.atras ??= { fills: [], strokes: [], labels: [] };
      out.atras.fills.push(...r.atras.fills);
      out.atras.strokes.push(...r.atras.strokes);
      out.atras.labels.push(...r.atras.labels);
    }
  }
  // Sem anotações de vista, as linhas de separação saem daqui (como sempre). Com elas (planta de área), o chamador as
  // desenha no lugar e na cor de sempre: separador não é anotação da vista.
  if (!annotations) out.strokes.push(...roomSeparatorStrokes(p, levelId, pt, color, new Set(look.selection), look.select));
  // Etiquetas de elemento da vista (planta de área): mesmo desenho das etiquetas do nível, com os hóspedes do modelo.
  // Só entram quando a vista traz as suas anotações; sem elas, `build.ts` desenha as do nível à parte (como antes).
  if (annotations) {
    const comTags: Project = { ...p, levels: p.levels.map((x) => (x.id === levelId ? { ...x, tags: annotations.tags } : x)) };
    const tags = elementTagOps(comTags, levelId, pt, scale, {
      selection: look.selection,
      selectColor: look.select,
      ...(look.paper ? { paper: look.paper } : {}),
      ...(look.mostrarArmaduraChamadas !== undefined ? { mostrarArmaduraChamadas: look.mostrarArmaduraChamadas } : {}),
      ...(look.armaduraAnchors ? { armaduraAnchors: look.armaduraAnchors } : {}),
      ...(look.cacheKey ? { cacheKey: look.cacheKey } : {}),
    });
    out.strokes.push(...tags.strokes);
    out.labels.push(...tags.labels);
  }
  if (spots.length > 0) {
    const sp = spotAnnotationOps(p, levelId, spots, { ...pt, color }, scale, { selection: look.selection, selectColor: look.select, isSection: look.isSection });
    out.fills.push(...sp.fills);
    out.strokes.push(...sp.strokes);
    out.labels.push(...sp.labels);
  }
  if (revisionClouds.length > 0) {
    const rc = revisionCloudOps(p, revisionClouds, { ...pt, color }, scale, { selection: look.selection, selectColor: look.select, isSection: look.isSection });
    out.strokes.push(...rc.strokes);
    out.labels.push(...rc.labels);
  }
  if (symbols.length > 0) {
    const sy = symbolAnnotationOps(p, symbols, { ...pt, color }, scale, { selection: look.selection, selectColor: look.select, isSection: look.isSection });
    out.fills.push(...sy.fills);
    out.strokes.push(...sy.strokes);
    out.labels.push(...sy.labels);
  }
  return out;
}

/**
 * Alças da cota selecionada (uma só, linear): quadrado no meio da linha (afastamento) e losango no texto, em pixels de
 * tela. Compartilhada pela planta (`annotationHighlightOps`) e pelo corte/elevação (`sectionAnnotationOps`), para que as
 * duas vistas desenhem a mesma alça. Os raios que pegam a alça (`DIM_GRIP_PX`, `DIM_TEXT_GRIP_PX` em tools) são maiores
 * que estes desenhos. Sem cota única linear na seleção, nada é desenhado.
 */
export function alcasDaCotaSelecionadaOps(
  p: Project,
  levelId: Id,
  scale: number,
  look: Pick<NoteLook, 'select' | 'dimStyle' | 'lang'>,
  selected: ReadonlySet<Id>,
  annotations: AreaPlanAnnotations,
  v?: Viewport,
): NoteOps {
  const out: NoteOps = { fills: [], strokes: [], labels: [] };
  const cotaUnica = selected.size === 1 ? annotations.dimensions.find((d) => selected.has(d.id) && !d.angular) : undefined;
  if (!cotaUnica) return out;
  const l = layoutDimensions(dimensionItems(p, levelId, annotations.dimensions, look.dimStyle, look.lang ?? p.lang), { scale, style: look.dimStyle, v }).find((x) => x.item.d.id === cotaUnica.id);
  if (!l?.g) return out;
  const [ini, fim] = l.g.line;
  const meio = { x: (ini!.x + fim!.x) / 2, y: (ini!.y + fim!.y) / 2 };
  const q = quadradoEm(meio, ALCA_PX);
  out.fills.push({ ...q.fill, color: '#ffffff', alpha: 1 });
  out.strokes.push({ ...q.traco, widthPx: 1.5, color: look.select, alpha: 1 });
  const losango = [{ x: 0, y: -ALCA_LOSANGO_PX }, { x: ALCA_LOSANGO_PX, y: 0 }, { x: 0, y: ALCA_LOSANGO_PX }, { x: -ALCA_LOSANGO_PX, y: 0 }];
  out.fills.push({ ...poligonoEm(l.textAt, losango), color: '#ffffff', alpha: 1 });
  out.strokes.push({ ...tracoEm(l.textAt, losango, true), widthPx: 1.5, color: look.select, alpha: 1 });
  // Cotovelo da linha de chamada (índice 1 do caminho): bolinha vazada; arrastá-la move o cotovelo.
  const cotovelo = l.leaderPath?.[1];
  if (cotovelo) {
    const r = ALCA_LOSANGO_PX * 0.8;
    const circulo = Array.from({ length: 12 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 6) * r, y: Math.sin((i * Math.PI) / 6) * r }));
    out.fills.push({ ...poligonoEm(cotovelo, circulo), color: '#ffffff', alpha: 1 });
    out.strokes.push({ ...tracoEm(cotovelo, circulo, true), widthPx: 1.5, color: look.select, alpha: 1 });
  }
  return out;
}

/** O que destacar nas anotações: a seleção (caixa e alça do texto) e o alvo sob o cursor (realce leve). */
export interface NoteTarget {
  selection?: readonly Id[];
  hover?: Id | null;
}

/**
 * Destaque de seleção e hover das anotações (textos e cotas) em camada própria: só a caixa, a alça do texto e o realce
 * leve sob o cursor. O texto e a cota continuam vindo de `noteOps` (a cor de seleção deles sai de lá, quando a geometria
 * é refeita), e aqui nada é redesenhado: a camada de hover pode ser refeita sem tocar na geometria do nível.
 *
 * A alça do texto é o quadradinho de `ALCA_TEXTO_PX` px em `text.at` — o mesmo ponto que o `selectTool` usa para pegar o
 * texto e arrastá-lo. Para cotas, a seleção continua só na cor; o hover cercar o valor com um realce leve.
 */
export function annotationHighlightOps(
  p: Project,
  levelId: Id,
  scale: number,
  look: Pick<NoteLook, 'select' | 'paper' | 'hoverColor' | 'dimStyle' | 'lang'>,
  target: NoteTarget,
  annotations?: AreaPlanAnnotations,
  v?: Viewport,
): NoteOps {
  const out: NoteOps = { fills: [], strokes: [], labels: [] };
  const selected = new Set(target.selection ?? []);
  const hover = target.hover ?? null;
  if (selected.size === 0 && hover === null) return out;
  const a = annotations ?? drawnAnnotations(p, levelId);
  const mPerMm = scale / 1000;
  const hoverColor = look.hoverColor ?? look.select;
  const folga = (MOLDURA_MM + SELECAO_MM) * mPerMm;
  for (const t of a.texts) {
    const selecionado = selected.has(t.id);
    const alvo = !selecionado && hover === t.id;
    if (!selecionado && !alvo) continue;
    const bloco = textBlockModel(t, scale);
    if (alvo) {
      out.fills.push({ polygons: [[blocoEm(t.at, bloco.w, bloco.h, t.rotation, folga)]], color: hoverColor, alpha: HOVER_ALPHA });
      out.strokes.push({ pts: blocoEm(t.at, bloco.w, bloco.h, t.rotation, folga), closed: true, widthPx: 1.2, color: hoverColor, alpha: 0.7 });
      continue;
    }
    out.strokes.push({ pts: blocoEm(t.at, bloco.w, bloco.h, t.rotation, folga), closed: true, widthPx: 2, color: look.select, alpha: 1 });
    const q = quadradoEm(alcaDoTextoEm(t, scale), ALCA_TEXTO_PX);
    out.fills.push({ ...q.fill, color: '#ffffff', alpha: 1 });
    out.strokes.push({ ...q.traco, widthPx: 1.5, color: look.select, alpha: 1 });
  }
  const alcas = alcasDaCotaSelecionadaOps(p, levelId, scale, look, selected, a, v);
  out.fills.push(...alcas.fills);
  out.strokes.push(...alcas.strokes);
  // Cotas: o hover destaca a cota INTEIRA (linha, chamadas, marcadores e texto) na cor de realce, mais grossa, e cerca o
  // valor com o realce leve; a cota selecionada já sai na cor de seleção em `noteOps`. A disposição é a de `noteOps`.
  if (a.dimensions.some((d) => hover === d.id && !selected.has(d.id))) {
    const layouts = layoutDimensions(dimensionItems(p, levelId, a.dimensions, look.dimStyle, look.lang ?? p.lang), { scale, style: look.dimStyle, v });
    const fina = { widthPx: 1.1 };
    const marcador = { widthPx: 1.6 };
    for (const l of layouts) {
      if (hover !== l.item.d.id || selected.has(l.item.d.id)) continue;
      const d = drawDimension(l, scale, { color: hoverColor, fina, marcador, fator: DIM_ESTADO_FATOR });
      out.fills.push(...d.fills);
      out.strokes.push(...d.strokes);
      out.labels.push(...d.labels);
      const bloco = blocoEm(l.textAt, l.w, l.h, l.rotation, folga);
      out.fills.push({ polygons: [[bloco]], color: hoverColor, alpha: HOVER_ALPHA });
      out.strokes.push({ pts: bloco, closed: true, widthPx: 1.2, color: hoverColor, alpha: 0.7 });
    }
  }
  return out;
}

/**
 * Linhas de separação de ambiente do nível (tracejadas e finas, como o Revit). Usam a cor e a espessura de projeção da
 * categoria 'anotação' e o traço das membranas. Só o nível pedido: a planta de outro nível não as recebe.
 */
export function roomSeparatorStrokes(p: Project, levelId: Id, pt: PlanPaint, color: string, selected: ReadonlySet<Id> = new Set(), select: string = color): StrokeOp[] {
  if (!pt.visible) return [];
  return levelRoomSeparators(p, levelId).map((r) => {
    const picked = selected.has(r.id);
    return { pts: [r.a, r.b], closed: false, ...(picked ? espessuraVezes(espessuraDeProjecao(pt), SEPARATOR_SELECTED_WIDTH) : espessuraDeProjecao(pt)), color: picked ? select : color, alpha: 1, dash: [6, 3] as [number, number] };
  });
}
