import { union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { guardaCorpoCorteOps } from './guardaCorpo.ts';
import { recortarSecaoAcimaDoTerreno, recorteDasPiscinasNoCorte, terrenoCorteOps, terrenoCorteRealce, terrenoElevacaoOps } from './terreno.ts';
import { recortarVistaDoCorte } from './recorteVista.ts';
import { loteCorteOps } from './lote.ts';
import { massaCorteOps } from './massa.ts';
import { CLOSED, corposNoCorte, openingLinePaths, roofDrawingsOf, semFrestas, type ProjectedRing, type SectionBeyond, type SectionOpening, type SectionOrigin, type SectionResult } from '@hestia/engine';
import { categoriaDoElemento, conjuntoSimbolosAtivo, dimensionStyleOf, GRAPHICS_CATEGORIES, SECTION_TEXT_MM, type Apresentacao, type GraphicsCategory, type HatchKind, type Id, type Material, type OpeningGlassKind, type Project, type SectionView, type TamanhoPeca, type Tone } from '@hestia/model';
import { APARENCIA_VIDRO, materialDoVidro, materialNoProjeto } from '../model3d/glassAppearance.ts';
import { mix } from '../plan/color.ts';
import { corDaHachuraPrancha, corPadraoCorte, corPadraoSuperficie, papelDaHachura } from '../plan/materialPlan.ts';
import { penasDoCorte } from './penasNoCorte.ts';
import { comPena } from '../plan/penas.ts';
import { thinHatches, thinStrokes } from '../plan/thin.ts';
import type { PlanPaint, PlanVisual } from '../plan/style.ts';
import type { Lang } from '../i18n.ts';
import type { Espessura, FillOp, LabelOp, PlanDrawList, PlanTheme, StrokeOp } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import { hasSectionAnnotations, sectionAnnotationOps } from './annotations.ts';
import { projetarComPerfis } from './perfis.ts';
import { caixasDosRotulosDeNivel, layoutDoNivel } from './rotulosDeNivel.ts';
import { pontaDaPeca, vistaInclinada } from './referencialInclinadoVista.ts';
import { simbolosDoCorte } from './sectionComponentsSimbolos.ts';
import { desenhoPlacaNoCorte } from './sectionPlacas.ts';
import { ehFamiliaPlacaParametrica, estiloDetalhamentoDaVista } from '@hestia/model';
import { ownerOf } from './pick.ts';
import { emendasDeFacetas, tracosSemEmendas } from './sectionEmendas.ts';
import { highlightOps } from './highlight.ts';
import { estiloMepNoCorte, halosLigacaoNoCorte } from './sectionMep.ts';
import { sectionStyleOf } from './style.ts';
import { desenharVegetacaoNaVista, marcarPredios } from './vegetacaoNaVista.ts';
import type { PredioNaVista } from './vegetacao.ts';
import { LEVEL_HEAD_RADIUS_MM, LEVEL_TEXT_GAP_MM, sectionLevelHeadShape } from './levelSelection.ts';
import type { SectionArmadurasOptions } from './armaduras.ts';
import { aplicarArmadurasNaSecao } from './armadurasAplicar.ts';
import { detectorDeArmadura, hatchDeCorte } from './hachuraArmada.ts';
import { buildColumnSectionDrawList } from './columnSection.ts';
import { HATCH_ZOOM_EPS, materialComponente, ringsOf, rotacaoDaCamadaDaOrigem } from './sectionHelpers.ts';
export { HACHURA_ARMADA_ALPHA, HACHURA_ARMADA_CLAREAR, HACHURA_ARMADA_LINHA_FATOR, HACHURA_ARMADA_PITCH_FATOR } from './hachuraArmada.ts';
export { buildColumnSectionDrawList } from './columnSection.ts';

export interface SectionInput {
  project: Project;
  section: SectionResult;
  viewport: Viewport;
  theme: PlanTheme;
  dark: boolean;
  showGrid: boolean;
  /** Elementos ocultos nesta vista (Hide in View + temporário). */
  hidden?: ReadonlySet<Id>;
  /** Elementos que o modo Reveal mostra com borda azul. */
  revealed?: ReadonlySet<Id>;
  /** Cotas, textos e detalhes pertencentes à vista de corte/elevação. */
  annotations?: import('@hestia/model').SectionAnnotations;
  /** Cotas cujo texto não sai nesta vista (campo de valor aberto no canvas ao vivo); impressão e PDF não passam. */
  textoCotaOculto?: ReadonlySet<Id>;
  /** Extensões 2D das linhas de nível nesta vista, em `t`. */
  /** Desenho para a folha (o corte fundo é interrompido no limite inferior da janela). */
  folha?: boolean;
  levelExtents?: Record<Id, { a: number; b: number }>;
  /** Cabeça (quebra e posição do texto) das linhas de nível nesta vista, em metros relativos à ponta da linha. */
  levelHeads?: Record<Id, { dx: number; dy: number }>;
  /** Seleção e cursor (decisão 0016): realçados por cima do desenho. Sem ele, o desenho é o de sempre. */
  highlight?: { selection: Id[]; hover: Id | null; aviso?: Id[]; ligacao?: { componentId: Id; ligacaoId: string } | null };
  /** Linhas finas só na tela (decisão 0015): todo traço do modelo sai com 1 px. Padrão desligado; a prancha não passa. */
  thinLines?: boolean;
  /** Tom por categoria da disciplina de trabalho (decisão 0060, adendo 3, decisão 4): `hidden`/`halftone`/`normal`. */
  toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
  /** Apresentação da disciplina de trabalho por categoria (tom, clareamento e opacidade); vence o tom legado. */
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
  /** Estilo visual desta lista (ausente = o do projeto). A miniatura da prévia usa `'shaded'` para levar a cor do material. */
  visual?: PlanVisual;
  /** Idioma dos textos do desenho (marca da divisa do lote); ausente = português. */
  lang?: Lang;
  /** Vista de corte/elevação desta lista (dá a linha/plano e o tipo para projetar as armaduras 2D). */
  view?: SectionView;
  /**
   * Armaduras 2D (docs/plugins/22-armaduras-cortes.md): `off`/ausente não muda nada; `sobrepor` acrescenta as barras ao
   * desenho normal; `isolar` esconde o desenho normal e deixa só as barras (com um contorno tênue da silhueta).
   */
  armaduras?: SectionArmadurasOptions;
}

/** Reserva de cor do vidro e da folha de porta quando o material não está no projeto (a cor real vem do material). */
const GLASS_FILL = '#bfe3f5', DOOR_FILL = '#e6d2ae';

/** Borda do modo Reveal (Hide in View/Reveal): azul de 2 px sobre o desenho normal. */
const REVEAL_COLOR = '#2563eb', REVEAL_WIDTH = 2;

/**
 * Zoom mínimo da hachura do corte/elevação (px/m). Abaixo dele o padrão some, como sempre: antes a decisão era tomada ao
 * montar a lista (e o zoom refazia a geometria); agora vai no `zoomMin` do preenchimento e quem esconde é o shader.
 */
export const SECTION_HATCH_ZOOM_MIN = 40;

/**
 * Categoria gráfica de uma origem do motor. Vem de `ownerOf` → `categoriaDoElemento` (a regra única do modelo): pilar,
 * viga, sapata, forro, rampa e componente têm categoria própria também no corte (adendo 2 do ADR 0060).
 */
const categoryOf = (o: SectionOrigin, p: Project): GraphicsCategory => ownerOf(o, p)?.kind ?? 'wall';

/** Concreto e argamassa: o material só tem padrão no corte; na superfície vista ele fica liso. */
const CONCRETO_IDS = new Set(['mat_concreto', 'mat_concreto_armado', 'mat_concreto_aparente', 'comp_concreto', 'mat_argamassa']);
const padraoConcretoDeMaterial = (m: Material): boolean => CONCRETO_IDS.has(m.id) || ['concrete', 'concreto', 'argamassa', 'mortar'].includes((m.category ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase());

/**
 * Lista de desenho do corte/elevação: x = distância ao longo da linha, y = cota. Os polígonos já são a parte visível
 * (linha oculta, no motor): aqui só se pinta. Segue a hierarquia de peso do Revit: o que é cortado leva hachura e
 * linha pesada; o que está além aparece mais fino e esmaecido (mais longe, mais claro); vãos são caixilho ou folha
 * opacos. A ordem de pintura é do mais longe ao mais perto, com o corte por último.
 */
export function buildSectionDrawList(input: SectionInput): PlanDrawList {
  if (input.view?.kind === 'columnSection') return buildColumnSectionDrawList({ ...input, view: input.view });
  const { project: p, theme, viewport: v } = input;
  const fills: FillOp[] = [], strokes: StrokeOp[] = [], labels: LabelOp[] = [];
  const paper = input.dark ? theme.bg : '#ffffff';
  const style = sectionStyleOf(p, v.zoom, input.toneCategories, input.apresentacoes, input.visual);
  const { detail, paint, visual, saved } = style;
  // Arame e grosso não têm superfícies: no arame só contornos; no grosso, só os contornos do modelo.
  const wire = visual === 'wireframe';
  const noFill = wire || detail === 'coarse';
  const cutWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].cut : { widthPx: 1 });
  const projWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].proj : { widthPx: 1 });
  const openingEdge = (c: GraphicsCategory, cut: boolean): Espessura => (saved ? (cut ? paint[c].cut : paint[c].proj) : { widthPx: cut ? 1.6 : 1.2 });
  const symbolWidth = (c: GraphicsCategory): Espessura => (saved ? paint[c].proj : { widthPx: 1 });
  /**
   * Espessura de um traço já com o peso de papel: `widthPx` é o valor do zoom de montagem (prancha, prévia, CPU) e `papel`
   * deixa a GPU (e o `larguraEmPx` do Canvas2D) aplicar o zoom corrente. Sem `papel`, o `zoomMin`/a largura antigos valem.
   */
  const strokeWidth = (e: Espessura): Pick<StrokeOp, 'widthPx' | 'papel'> => (e.papel ? { widthPx: e.widthPx, papel: e.papel } : { widthPx: e.widthPx });
  /**
   * Peso de linha por proximidade (hierarquia clássica de elevação): o que está junto ao plano leva a linha mais forte e o que está
   * no fundo a mais fraca; o contorno externo da obra (2,2 px) continua o mais pesado. `depth` é a distância ao plano de corte.
   */
  const NEAR_K = 1.6;
  const FAR_K = 0.55;
  // Com a tabela de penas o valor digitado é o que sai: a proximidade não engrossa nem afina a linha.
  const tabela = paint.wall.pen !== undefined;
  const byProximity = (e: Espessura, depth: number): Espessura => {
    if (tabela) return e;
    const k = NEAR_K - (NEAR_K - FAR_K) * Math.min(1, Math.max(0, depth / maxDepth));
    return e.papel ? { widthPx: e.widthPx * k, papel: { ...e.papel, mm: e.papel.mm * k } } : { widthPx: e.widthPx * k };
  };
  /** Hachura do corte/elevação: a decisão do zoom virou `zoomMin` (o shader esconde abaixo dele, sem refazer a lista). */
  const hatchZoomMin = detail === 'fine' ? 0 : SECTION_HATCH_ZOOM_MIN - HATCH_ZOOM_EPS;
  const hatchFor = (kind: HatchKind | undefined, color: string, pt?: PlanPaint, reforco = false, tamanho?: TamanhoPeca, angulo?: number): ReturnType<typeof hatchDeCorte> =>
    hatchDeCorte(kind, color, paper, hatchZoomMin, wire, pt, reforco, tamanho, angulo);
  const halftone = (color: string, pt: PlanPaint): string => ((pt.clareamento ?? 0) > 0 ? mix(color, paper, pt.clareamento!) : color);
  /** Fator de opacidade das linhas: nunca abaixo de 0,3 para o traço não sumir. */
  const linhaOpacidade = (pt: PlanPaint): number => Math.max(0.3, Math.min(1, Math.max(0, pt.opacidade ?? 1)));
  /** Cor de preenchimento: em linha oculta (visual de prancha) é sempre o papel; nos demais casos, o clareamento da disciplina. */
  const fillColor = (color: string, pt: PlanPaint): string => (pt.visual === 'hiddenLine' && pt.prancha ? paper : halftone(color, pt));
  /** Cor do contorno de peça cortada: em linha oculta, tinta cheia; nos demais casos, a cor dada. Sempre com o clareamento da disciplina. */
  const cutLineColor = (color: string, pt: PlanPaint): string => halftone(pt.visual === 'hiddenLine' && pt.prancha ? theme.ink : color, pt);
  /** Cor da hachura: em linha oculta, o cinza neutro de `corDaHachuraPrancha`; senão, a cor dada. Sempre com o clareamento da disciplina. */
  const hatchColor = (color: string, pt: PlanPaint): string => halftone(corDaHachuraPrancha(color, pt, theme.ink, paper), pt);
  // Para o contorno externo de uma vista com categoria oculta: a silhueta do motor une tudo, então ela é refeita dos itens visíveis.
  const silhouetteParts: MultiPolygon[] = [];
  // Hide in View/Reveal: o input já traz os conjuntos efetivos da vista. `hidden` não é desenhado; `revealed` só ganha contorno azul por cima do desenho normal (a vista tira os revelados de `hidden`, mas os dois são independentes aqui).
  const hidden = input.hidden;
  const revealed = input.revealed;
  const hasHidden = (hidden?.size ?? 0) > 0;
  // Categoria oculta pela vista (substituição `visible:false`): vale para cada peça, como o Hide in View por elemento.
  const hasCategoryHidden = GRAPHICS_CATEGORIES.some((c) => !paint[c].visible);
  const isHidden = (id: Id | undefined): boolean => id !== undefined && (hidden?.has(id) ?? false);
  const isRevealed = (id: Id | undefined): boolean => id !== undefined && (revealed?.has(id) ?? false);
  // Onde há armadura: a hachura do concreto fica mais clara/fina para não competir com as barras.
  const { temElemento: temArmaduraNoElemento, temOrigem: origemTemArmadura } = detectorDeArmadura(p);
  // Corpos das famílias (ficha B4): corte com furos e silhueta além do plano entram como mais um componente. Sem corpos,
  // `s` é a seção de sempre. A visibilidade por categoria (e o Hide in View) vale para eles como para os símbolos 2D:
  // o corpo de um componente oculto (cadeira, poltrona, louça) não é projetado.
  const corpoVisivel = (id: Id): boolean => { const e = p.elements[id]; return !isHidden(id) && paint[e ? categoriaDoElemento(e, p) ?? 'component' : 'component'].visible; };
  const corpos = input.section.corpos ?? (input.section.plano ? corposNoCorte(p, input.section.plano) : null);
  const corposVisiveis = corpos && { cut: corpos.cut.filter((c) => corpoVisivel(c.componentId)), beyond: corpos.beyond.filter((b) => corpoVisivel(b.componentId)) };
  const comCorpos = corposVisiveis !== null && (corposVisiveis.cut.length > 0 || corposVisiveis.beyond.length > 0);
  const sBase: SectionResult = comCorpos ? { ...input.section, cut: [...input.section.cut, ...corposVisiveis.cut.map((c) => ({ materialId: c.materialId, polygons: c.polygons, sources: [{ componentId: c.componentId }] }))], beyond: [...input.section.beyond, ...corposVisiveis.beyond.map((b) => ({ ...b, layerIndex: 0 }))] } : input.section;
  const s = recortarSecaoAcimaDoTerreno(p, sBase, input.view, hidden);
  const maxDepth = Math.max(1e-6, ...s.beyond.map((b) => b.depth), ...s.openings.map((o) => o.depth));
  /** Origem oculta: o dono (parede, piso, laje, telhado, escada, rampa) ou o próprio vão. */
  const originHidden = (o: SectionOrigin): boolean => isHidden(ownerOf(o)?.id) || isHidden(o.openingId);
  const revealStrokes: StrokeOp[] = [];
  const revealOutline = (polygons: MultiPolygon): void => {
    for (const ring of ringsOf(polygons)) revealStrokes.push({ pts: ring, closed: true, widthPx: REVEAL_WIDTH, color: REVEAL_COLOR, alpha: 1 });
  };

  // Terreno (ficha V3): do kernel, ANTES do edifício (fica atrás); a categoria `site` desligada ou o terreno oculto não saem.
  // O solo cortado não ocupa o que está dentro dele: a caixa da piscina cortada (e a água e os internos dentro dela) recorta o solo.
  // Na elevação (fachada) só sai a linha do terreno junto à fachada, recortada pelo contorno da casa; nada de solo cortado.
  const elevacao = input.view?.kind === 'elevation';
  const terrenoElevacao = elevacao
    ? terrenoElevacaoOps(p, s, input.view, theme, input.dark, hidden, paint.site, { noFill, hatchFor, halftone, fillColor, hatchColor, cutLineColor, escala: style.scale })
    : null;
  const terreno = elevacao
    ? { fills: [] as FillOp[], strokes: [] as StrokeOp[], reveal: [] as StrokeOp[] }
    : terrenoCorteOps(p, input.section, theme, input.dark, hidden, paint.site, { noFill, hatchFor, halftone, fillColor, hatchColor, cutLineColor, recorte: recorteDasPiscinasNoCorte(s), escala: style.scale, rotulos: caixasDosRotulosDeNivel(p, s, style.scale, input) }, revealed);
  fills.push(...terreno.fills); strokes.push(...terreno.strokes); revealStrokes.push(...terreno.reveal);

  // Solo e níveis: linhas finas tracejadas ao longo de todo o comprimento. O nome/cota do nível sai como texto de papel
  // (mm × escala da vista), sem a caixa do rótulo de interface: é anotação de nível, como a marca de corte na planta.
  // Quadrantes cheios dos símbolos de nível: vão por último entre os preenchimentos do modelo (ficam por cima, como os traços).
  const levelFills: FillOp[] = [];
  /** Marcadores de nível: o recorte do fim da lista não os corta. */
  const marcas = new Set<FillOp | StrokeOp>();
  for (const l of s.levels) {
    const { edge, tip, at, text } = layoutDoNivel(p, s, l, style.scale, input);
    const antes = strokes.length;
    strokes.push({ pts: edge, closed: false, ...strokeWidth(projWidth('annotation')), color: theme.inkSoft, alpha: 0.9, dash: [10, 5] });
    // Símbolo de nível no corte/elevação: o mesmo alvo P&B da cota de elevação da planta (círculo com dois quadrantes
    // opostos cheios), centrado na ponta da linha (ou da cabeça deslocada da vista). Na elevação o alvo fica apoiado
    // sobre a linha do nível: o semicírculo inferior não desce para baixo do solo. O texto fica do lado de fora.
    const head = sectionLevelHeadShape(input.view?.kind === 'elevation' ? { x: tip.x, y: tip.y + (LEVEL_HEAD_RADIUS_MM * style.scale) / 1000 } : tip, style.scale);
    const ink = { color: theme.inkSoft, alpha: 0.9 };
    for (const quadrant of head.quadrants) levelFills.push({ polygons: [[quadrant]], ...ink, simbolo: true });
    // Traços abertos (o círculo fecha no primeiro ponto; a cruz é uma polilinha só): como antes, o símbolo não conta como contorno nem linha solta do modelo.
    strokes.push({ pts: [...head.circle, head.circle[0]!], closed: false, ...strokeWidth(projWidth('annotation')), ...ink }, { pts: head.cross, closed: false, ...strokeWidth(projWidth('annotation')), ...ink });
    for (const st of strokes.slice(antes)) marcas.add(st);
    labels.push({
      at,
      text,
      papel: { escala: style.scale, fontMm: SECTION_TEXT_MM, desvio: { mm: LEVEL_HEAD_RADIUS_MM + LEVEL_TEXT_GAP_MM, ux: 1, uy: 0 } },
      // Alinhado à esquerda: o texto começa depois do símbolo e cresce para fora da linha (na altura dela).
      align: 'left',
      color: theme.inkSoft,
    });
  }

  // Telhado: os itens por água e por camada vão para `roofDrawingsOf` (motor), que devolve o que se vê de fora (a face de cima fechada,
  // as camadas de baixo só fora dela, a silhueta e uma linha por divisa); a tela e o DXF usam a mesma geometria.
  const roofItems: SectionBeyond[] = [];
  const emendasBeyond = emendasDeFacetas(s.beyond);
  const drawBeyond = (b: SectionBeyond): void => {
    const owner = ownerOf(b, p);
    if (owner && isHidden(owner.id)) return;
    const cat = categoryOf(b, p);
    const pt = paint[cat];
    if (!pt.visible) return;
    if (b.roofId !== undefined) {
      roofItems.push(b);
      if (owner && isRevealed(owner.id)) revealOutline(b.polygons);
      return;
    }
    silhouetteParts.push(b.polygons);
    const rotB = rotacaoDaCamadaDaOrigem(p, b);
    const matB = p.materials[b.materialId] ?? materialComponente(b.materialId);
    const cpB = corPadraoSuperficie(matB, { dark: input.dark, detail: 'medium', paint: pt, ...(rotB !== undefined ? { rotacaoCamada: rotB } : {}) }); if (matB && padraoConcretoDeMaterial(matB)) cpB.padrao = undefined;
    // Superfície vista (além do plano): concreto/argamassa não recebem padrão de corte; o desenho do concreto é só onde o plano corta.
    const estB = estiloMepNoCorte(p, b.componentId, cpB.fundo, theme.ink, pt.color);
    if (!noFill) {
      const fade = 0.55 + 0.35 * (b.depth / maxDepth);
      const color = pt.visual === 'shaded' ? estB.fundo : mix(mix(estB.fundo, paper, 0.55), paper, fade * 0.35);
      const hatch = cpB.padrao ? hatchFor(cpB.padrao.kind, hatchColor(cpB.padrao.color, pt), pt, owner ? temArmaduraNoElemento(owner.id) : false, cpB.padrao.tamanho, cpB.padrao.angulo) : undefined;
      fills.push({ polygons: b.polygons, color: fillColor(color, pt), alpha: pt.alpha * pt.opacidade, hatch });
    }
    const line = mix(estB.borda, paper, 0.5 * (b.depth / maxDepth));
    const grupoB = b.wallId === undefined ? '' : `${b.wallId}|${b.layerIndex}|${b.materialId}|`;
    for (const ring of ringsOf(b.polygons)) for (const tr of tracosSemEmendas(ring, grupoB, emendasBeyond.get(b))) strokes.push({ pts: tr.pts, closed: tr.closed, ...strokeWidth(byProximity(projWidth(cat), b.depth)), color: halftone(line, pt), alpha: linhaOpacidade(pt) });
    if (owner && isRevealed(owner.id)) revealOutline(b.polygons);
  };

  /**
   * Desenho do vão no corte e na elevação a partir do MODELO ÚNICO (`o.model`): o batente com rebaixo, a folha com o
   * estilo, o vidro com as divisões, a maçaneta, as bandeiras, o alizar, o peitoril e as vergas saem de `projectParts`
   * (elevação: eixo `s`; corte transversal: eixo `t`, com hachura nas peças cortadas). As linhas de abertura vêm de
   * `openingLinePaths`, com a convenção do projeto. A ordem de pintura é do mais longe ao mais perto, com o corte por
   * último. Sem `model` (lista sintética), cai no retângulo de antes.
   */
  const drawOpening = (o: SectionOpening): void => {
    if (isHidden(o.openingId)) return;
    const { polygons, kind, cut, t0, t1, z0, z1, model } = o;
    const pt = paint[kind];
    if (!pt.visible) return;
    if (isRevealed(o.openingId)) revealOutline(polygons);
    const edge = openingEdge(kind, cut);
    const outline = (): void => {
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, ...strokeWidth(cut ? edge : byProximity(edge, o.depth)), color: halftone(theme.ink, pt), alpha: linhaOpacidade(pt) });
    };
    const symbol = (pts: Vec2[], dashed: boolean): void => {
      if (detail === 'coarse') return;
      strokes.push({ pts, closed: false, ...strokeWidth(symbolWidth(kind)), color: halftone(theme.inkSoft, pt), alpha: linhaOpacidade(pt), ...(dashed ? { dash: [4, 3] as [number, number] } : {}) });
    };
    // Cores reais das peças pelo material do papel (o batente já vem efetivo da composição). O vidro usa a aparência do
    // `glassKind` (fumê, verde, bronze...) e a folha usa `leafMaterialId`/cores personalizadas; só o visual sombreado
    // mostra a cor (na linha oculta a superfície é o papel, como antes).
    type Part = SectionOpening['model']['parts'][number];
    const concrete = p.materials['mat_concreto'], materialColor = (id: Id | undefined, fallback: string): string => (id ? p.materials[id]?.color : undefined) ?? fallback;
    const glassColor = (baseId: Id, glassKind?: OpeningGlassKind): string => {
      const mat = materialNoProjeto(p.materials, materialDoVidro(baseId, glassKind));
      const aparencia = glassKind && glassKind !== 'clear' ? APARENCIA_VIDRO[glassKind]?.color : undefined;
      return pt.color ?? mat?.color ?? aparencia ?? GLASS_FILL;
    };
    const frameBase = materialColor(o.frameMaterialId, '#9aa0a6');
    // Folha (papel `leaf`): o material da folha do tipo, ou o do batente quando o tipo não informa outro.
    const leafId = o.leafMaterialId ?? o.frameMaterialId;
    const tone = (base: string): string => (pt.visual === 'shaded' ? base : mix(base, paper, 0.5)), partColor = (part: Part, fallbackId: Id): string => tone(pt.color ?? materialColor(part.materialId ?? fallbackId, frameBase));
    // Sem modelo (lista sintética): o perfil do vão (ou o retângulo), com o miolo preenchido. Vão com contorno (`o.contorno`) e
    // modelo seguem o caminho completo abaixo: o modelo já vem recortado pelo contorno (`contornoDoModelo`), com as mesmas
    // peças do retangular (caixilho contínuo, folhas, vidros, divisões, almofadas, ferragens), e `outline()` traz o perfil do vão.
    if (!model) {
      const synthetic = kind === 'window' ? glassColor(o.glassMaterialId, o.glassKind) : materialColor(o.leafMaterialId ?? o.frameMaterialId, DOOR_FILL);
      if (!noFill) fills.push({ polygons, color: fillColor(pt.color ?? synthetic, pt), alpha: pt.alpha * pt.opacidade });
      outline();
      return;
    }
    // Vista face (largura do modelo) x corte transversal (espessura): a projeção da pegada sobre a linha decide.
    const faceOn = Math.abs(t1 - t0 - model.width) <= Math.abs(t1 - t0 - model.thickness), cx = (t0 + t1) / 2;
    const materialIdOf = (part: Part): string | null =>
      part.material === 'concrete'
        ? 'mat_concreto'
        : part.material === 'glass'
          ? part.materialId ?? o.glassMaterialId
          : part.material === 'leaf'
            ? leafId
            : o.frameMaterialId;
    // Cor da peça: vidro, concreto, folha e quadro seguem o material de cada papel.
    const colorOf = (part: Part): string => {
      if (part.material === 'glass') return glassColor(part.materialId ?? o.glassMaterialId, part.glassKind ?? o.glassKind);
      if (part.material === 'concrete') return concrete?.color ?? '#8f9296';
      if (part.material === 'leaf') return partColor(part, leafId);
      if (part.material === 'metal') return partColor(part, o.hardwareMaterialId ?? o.frameMaterialId);
      return partColor(part, o.frameMaterialId);
    };
    // Peça cortada pelo plano da seção transversal: o plano está na posição `t = cutT` do vão.
    const isCut = (part: SectionOpening['model']['parts'][number]): boolean => !faceOn && part.box.t0 - 1e-9 <= o.cutT && part.box.t1 + 1e-9 >= o.cutT;
    const hatchOf = (part: SectionOpening['model']['parts'][number]): { kind: HatchKind; color: string; zoomMin?: number } | undefined => {
      if (!isCut(part) || wire) return undefined;
      const id = materialIdOf(part);
      const mat = id ? p.materials[id] : undefined;
      if (!mat || mat.hatch === 'none') return undefined;
      const papel = papelDaHachura(pt);
      return { kind: mat.hatch, color: hatchColor(mix(mat.color, input.dark ? '#ffffff' : '#000000', 0.45), pt), ...(SECTION_HATCH_ZOOM_MIN > 0 ? { zoomMin: SECTION_HATCH_ZOOM_MIN - HATCH_ZOOM_EPS } : {}), ...(papel ? { papel } : {}) };
    };
    // Parede inclinada (P1): as peças seguem o referencial inclinado do 3D (h·cosθ e deslocamento) ou o prumo ancorado na face.
    // No corte transversal de um vão com contorno, a peça recortada (prisma `tz`) é fatiada pelo plano de corte.
    const projetadas = projetarComPerfis(model, faceOn ? 's' : 't', CLOSED, o.contorno ? o.cutT : undefined);
    const ponta = o.tiltFrame && o.tiltFrame.plane === 'vertical'
      ? pontaDaPeca(projetarComPerfis(model, 't', CLOSED).flatMap((r) => r.ring.map((q) => q.u)), o.tiltFrame.theta)
      : 0;
    const vista = vistaInclinada(o.tiltFrame, ponta);
    const toScreen = (u: number, z: number, depth = 0): Vec2 => {
      if (faceOn) { const m = vista.elevacao(u, z, depth); return { x: cx - o.viewSide * m.u, y: z0 + m.z }; }
      const m = vista.transversal(u, z);
      return { x: cx + o.sSign * m.u, y: z0 + m.z };
    };
    const zv = (z: number): number => (o.tiltFrame?.plane === 'inclinado' ? z * Math.cos(o.tiltFrame.theta) : z);
    // Peças do mesmo `group` são UMA peça física (alizar): o contorno e o preenchimento são a união delas.
    type Unidade = { itens: ProjectedRing[]; depth: number; cut: boolean };
    const porGrupo = new Map<string, Unidade>(), unidades: Unidade[] = [];
    for (const item of projetadas) {
      if (!item.part.group) {
        unidades.push({ itens: [item], depth: item.depth, cut: isCut(item.part) });
        continue;
      }
      let u = porGrupo.get(item.part.group);
      if (!u) {
        u = { itens: [], depth: 0, cut: false };
        porGrupo.set(item.part.group, u);
        unidades.push(u);
      }
      u.itens.push(item);
      u.depth += item.depth;
      u.cut ||= isCut(item.part);
    }
    for (const u of porGrupo.values()) u.depth /= u.itens.length;
    const ordered = unidades.sort((a, b) => {
      if (a.cut !== b.cut) return Number(a.cut) - Number(b.cut);
      return faceOn ? (a.depth - b.depth) * o.viewSide : a.depth - b.depth;
    });
    // Vão livre: só contorno, sem X; a janela sem folha mostra a soleira, como no modelo (decisão 0024 §3).
    outline();
    for (const item of ordered) {
      const rings = item.itens.map((x) => x.ring.map((q) => toScreen(q.u, q.z, x.depth))).filter((r) => r.length >= 3);
      if (!rings.length) continue;
      const polygons: MultiPolygon = rings.length === 1 ? [[rings[0]!]] : union(...rings.map((r): MultiPolygon => [[r]]));
      const primeira = item.itens[0]!.part, cortada = item.itens.find((x) => isCut(x.part))?.part;
      const hatch = cortada ? hatchOf(cortada) : undefined;
      if (!noFill) fills.push({ polygons, color: fillColor(colorOf(primeira), pt), alpha: pt.alpha * pt.opacidade, ...(hatch ? { hatch } : {}) });
      const dash = primeira.dashed ? { dash: [6, 3] as [number, number] } : {};
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, ...strokeWidth(edge), color: halftone(theme.ink, pt), alpha: linhaOpacidade(pt), ...dash });
    }
    // Linha central só na janela de correr (2 ou 3 folhas), como antes (C6).
    const slides = model.openings.filter((x) => x.kind === 'slide').length;
    if (faceOn && slides >= 2) {
      const jamb = model.parts.find((x) => x.role === 'jamb');
      const fw = jamb ? jamb.box.t1 - jamb.box.t0 : 0;
      const inner = t1 - t0 - 2 * fw;
      for (let i = 1; i < slides; i++) {
        const t = t0 + fw + (i * inner) / slides;
        strokes.push({ pts: [{ x: t, y: z0 + zv(fw) }, { x: t, y: z1 - zv(fw) }], closed: false, ...strokeWidth(symbolWidth(kind)), color: theme.ink, alpha: 0.7 });
      }
    }
    // Linhas de abertura (V, seta) com a convenção do projeto; a coordenada `u` já sai da função em tela.
    if (faceOn) {
      for (const line of openingLinePaths(model, o.viewSide, o.openingLine, 'elevation')) {
        symbol(line.pts.map((q) => ({ x: cx + q.u, y: z0 + zv(q.z) })), line.dashed);
      }
    }
  };

  // Linhas dos elementos compostos cortados (penas por função): saem depois de tudo, ver `penasNoCorte.ts`.
  const penas = penasDoCorte({ paint, scale: style.scale, categoria: (o) => categoryOf(o, p), visivel: (o) => !originHidden(o) && paint[categoryOf(o, p)].visible });
  // Pintura do mais longe ao mais perto: além e vãos pela profundidade; o corte (profundidade 0) por último.
  type Paint = { depth: number; cut: boolean; draw: () => void };
  const cutPaint = s.cut.flatMap((r): Paint[] => {
    // Corte unido por material: `parts` guarda o polígono visível de cada origem. Com Hide in View ou categoria oculta,
    // some só a peça daquela origem; sem `parts` (lista sintética), a região inteira só some quando todas as origens
    // estiverem ocultas.
    let polygons = r.polygons;
    let sources = r.sources;
    let parts = r.parts;
    if (hasHidden || hasCategoryHidden) {
      const visivel = (o: SectionOrigin): boolean => !originHidden(o) && paint[categoryOf(o, p)].visible;
      if (r.parts) {
        const kept = r.parts.filter((part) => visivel(part.origin));
        if (kept.length === 0) return [];
        if (kept.length !== r.parts.length) polygons = union(...kept.map((part) => part.polygons));
        parts = kept;
        sources = kept.map((part) => part.origin);
      } else {
        const kept = r.sources.filter(visivel);
        if (r.sources.length > 0 && kept.length === 0) return [];
        sources = kept.length > 0 ? kept : r.sources;
      }
    }
    const cats = [...new Set(sources.map((o) => categoryOf(o, p)))];
    if (!cats.some((c) => paint[c].visible)) return [];
    const cat = cats.find((c) => paint[c].visible) ?? 'wall';
    const pt = paint[cat];
    return [{
      depth: 0,
      cut: true,
      draw: () => {
        silhouetteParts.push(polygons);
        const m = p.materials[r.materialId] ?? materialComponente(r.materialId);
        const cp = corPadraoCorte(m, { dark: input.dark, detail: 'medium', paint: pt, hachuraTipo: r.hatch });
        const estC = estiloMepNoCorte(p, sources.length === 1 ? sources[0]?.componentId : undefined, cp.fundo, mix(theme.ink, paper, 0.35), pt.color);
        if (!noFill) {
          const color = pt.visual === 'shaded' ? estC.fundo : mix(estC.fundo, paper, input.dark ? 0.5 : 0.58);
          const reforco = sources.some(origemTemArmadura);
          const hatch = cp.padrao ? hatchFor(cp.padrao.kind, hatchColor(cp.padrao.color, pt), pt, reforco, cp.padrao.tamanho, cp.padrao.angulo) : undefined;
          fills.push({ polygons, color: fillColor(color, pt), alpha: pt.alpha * pt.opacidade, hatch });
        }
        const line = cutLineColor(estC.borda, pt);
        // Tabela de penas: camadas e contornos dos elementos compostos vão para o fim; o resto é contornado aqui.
        for (const poly of penas.regiao({ polygons, camadas: r.camadas, parts }, line, linhaOpacidade(pt))) for (const ring of poly) strokes.push({ pts: [...ring], closed: true, ...strokeWidth(cutWidth(cat)), color: line, alpha: linhaOpacidade(pt) });
        // Reveal do corte unido: contorna só as peças reveladas (sem `parts`, a região inteira, se alguma origem foi revelada).
        const revealParts = parts?.filter((part) => isRevealed(ownerOf(part.origin)?.id));
        if (revealParts && revealParts.length > 0) for (const part of revealParts) revealOutline(part.polygons);
        else if (!parts && sources.some((o) => isRevealed(ownerOf(o)?.id))) revealOutline(polygons);
      },
    }];
  });
  const paintList: Paint[] = [...s.beyond.map((b): Paint => ({ depth: b.depth, cut: false, draw: () => drawBeyond(b) })), ...s.openings.map((o): Paint => ({ depth: o.depth, cut: false, draw: () => drawOpening(o) })), ...cutPaint];
  paintList.sort((x, y) => y.depth - x.depth || Number(x.cut) - Number(y.cut));
  // O que cada item pinta é o que tapa a vegetação que está mais longe que ele.
  const predios: PredioNaVista[] = [], marcarPredio = (de: number, depth: number): void => marcarPredios(predios, fills, de, depth);
  for (const item of paintList) { const de = fills.length; item.draw(); marcarPredio(de, item.cut || item.depth <= 1e-6 ? -Infinity : item.depth); }
  // Telhado visto de fora (ver `roofDrawingsOf`): preenchimentos, silhueta e uma linha por divisa, no peso por proximidade.
  for (const rd of roofDrawingsOf(roofItems, s.roofEdges)) {
    const deTelhado = fills.length;
    const sample = rd.fills[0]?.sample ?? roofItems.find((x) => x.roofId === rd.roofId)!;
    const cat = categoryOf(sample, p);
    const pt = paint[cat];
    const line = halftone(mix(theme.ink, paper, 0.5 * (rd.depth / maxDepth)), pt);
    if (!noFill) {
      for (const f of rd.fills) {
        const rotF = rotacaoDaCamadaDaOrigem(p, f.sample);
        const matF = p.materials[f.materialId];
        const cpF = corPadraoSuperficie(matF, { dark: input.dark, detail: 'medium', paint: pt, ...(rotF !== undefined ? { rotacaoCamada: rotF } : {}) }); if (matF && padraoConcretoDeMaterial(matF)) cpF.padrao = undefined;
        const base = pt.color ?? cpF.fundo;
        const fade = 0.55 + 0.35 * (f.sample.depth / maxDepth);
        const color = pt.visual === 'shaded' ? base : mix(mix(base, paper, 0.55), paper, fade * 0.35);
        const hatch = cpF.padrao ? hatchFor(cpF.padrao.kind, hatchColor(cpF.padrao.color, pt), pt, false, cpF.padrao.tamanho, cpF.padrao.angulo) : undefined;
        fills.push({ polygons: f.polygons, color: fillColor(color, pt), alpha: pt.alpha * pt.opacidade, hatch });
      }
    }
    marcarPredio(deTelhado, Math.min(...rd.fills.map((x) => x.sample.depth), maxDepth));
    if (rd.silhouette.length > 0) silhouetteParts.push(rd.silhouette);
    const width = strokeWidth(byProximity(projWidth(cat), rd.depth));
    for (const ring of ringsOf(rd.silhouette)) strokes.push({ pts: ring, closed: true, ...width, color: line, alpha: linhaOpacidade(pt) });
    for (const [a, b] of rd.segments) strokes.push({ pts: [a, b], closed: false, ...width, color: line, alpha: linhaOpacidade(pt) });
  }
  // Membranas de piso e laje: linha tracejada na cota da face (decisão 0023 §5), na espessura do corte do dono.
  strokes.push(...penas.fechar());
  if (s.membranes.length) {
    for (const m of s.membranes) {
      const owner = ownerOf(m, p); if (owner && isHidden(owner.id)) continue;
      const cat = categoryOf(m, p); if (!paint[cat].visible) continue;
      // Membrana: a linha de membrana do elemento (tabela de penas), com o tracejado de sempre.
      const linha: StrokeOp = { pts: [...m.pts], closed: false, ...strokeWidth(cutWidth(cat)), color: theme.inkSoft, alpha: 0.9, dash: [6, 3] };
      strokes.push(...(tabela && (cat === 'wall' || cat === 'floor' || cat === 'slab' || cat === 'roof' || cat === 'ceiling') ? comPena(linha, `${cat}.layer.membrane`, paint[cat]) : [linha]));
      if (owner && isRevealed(owner.id)) revealStrokes.push({ pts: [...m.pts], closed: false, widthPx: REVEAL_WIDTH, color: REVEAL_COLOR, alpha: 1 });
    }
  }

  // Contorno externo: a união das regiões visíveis (o que está atrás de um sólido não entra). Com categoria oculta (ou
  // elemento oculto nesta vista), a silhueta do motor (que une tudo) é refeita só com os itens que ficaram.
  const hiddenAny = GRAPHICS_CATEGORIES.some((c) => !paint[c].visible);
  const silhouette = hiddenAny || hasHidden || comCorpos || s !== sBase || roofItems.length > 0 ? (silhouetteParts.length > 0 ? semFrestas(union(...silhouetteParts)) : []) : s.silhouette;
  // Com a tabela de penas, no corte o contorno já é o de cada elemento cortado e o do que se vê; na elevação, a linha vista.
  if (!tabela || s.cut.length === 0) for (const ring of ringsOf(silhouette)) strokes.push({ pts: ring, closed: true, ...strokeWidth(tabela ? paint.wall.proj : cutWidth('wall')), color: theme.ink, alpha: 1 });

  // Armaduras 2D são montadas em listas próprias para entrarem por último (por cima do desenho e das anotações), mas
  // o perfil de detalhamento só entra quando há armadura visível (ou anotação da vista) — ocultar tudo não muda o desenho.
  const armFills: FillOp[] = [], armStrokes: StrokeOp[] = [], armLabels: LabelOp[] = [];
  aplicarArmadurasNaSecao({ project: p, section: s, view: input.view, armaduras: input.armaduras, hidden: input.hidden, paint, hasCategoryHidden, scale: style.scale, zoom: v.zoom, theme, fills: armFills, strokes: armStrokes, labels: armLabels });
  const temArmaduras = armFills.length > 0 || armStrokes.length > 0;
  // Anotações da vista de corte/elevação (cotas, textos, detalhes e etiquetas), por cima do desenho do modelo. A
  // geometria delas é `(t,z)`: distância ao longo do corte e cota. Sem `annotations`, nada muda no desenho.
  const perfilDetalhe = estiloDetalhamentoDaVista(input.view, { armadura: input.armaduras !== undefined && input.armaduras.modo !== 'off' });
  const detalheExplicito = input.view?.estiloDetalhamento !== undefined;
  if (hasSectionAnnotations(input.annotations) || (perfilDetalhe.ativo && (temArmaduras || detalheExplicito))) {
    // Escala e aparência da categoria 'anotação' vêm da própria vista (barra de controle da vista), como na planta.
    const notes = sectionAnnotationOps(input, { scale: style.scale, style: dimensionStyleOf(input.project.settings), paint: style.paint.annotation, hoverId: input.highlight?.hover ?? null, selectedIds: input.highlight?.selection ?? [], textoOculto: input.textoCotaOculto });
    fills.push(...notes.fills); strokes.push(...notes.strokes); labels.push(...notes.labels);
  }

  // Símbolos 2D dos componentes (ficha D2): o plano local do símbolo, girado pela instância, escolhe os que cabem na vista;
  // traço e visibilidade seguem a categoria real do componente (a mesma dos corpos 3D: component, plumbingFixture, etc.).
  if (s.plano) {
    for (const e of Object.values(p.elements)) {
      if (e.kind !== 'component' || isHidden(e.id)) continue;
      const cat = categoriaDoElemento(e, p) ?? 'component';
      if (!paint[cat].visible) continue;
      if (ehFamiliaPlacaParametrica(p.componentFamilies?.[e.familyId])) {
        const pl = desenhoPlacaNoCorte(p, e, s.plano, theme, symbolWidth(cat), input.lang ?? 'pt');
        fills.push(...pl.fills);
        strokes.push(...pl.strokes);
        continue;
      }
      const sb = simbolosDoCorte(p, e, s.plano, theme.inkSoft, symbolWidth(cat), detail, conjuntoSimbolosAtivo(p, { sectionPlano: s.plano }), style.scale);
      strokes.push(...sb.strokes);
      labels.push(...sb.labels);
    }
  }

  // Divisas do lote no corte/elevação: marca vertical onde a linha da vista cruza o contorno, da superfície do terreno
  // cortado para cima, com o rótulo do lado. Categoria `lot` desligada ou lote oculto não desenha.
  const lotes = loteCorteOps(p, s, theme, input.dark, hidden, paint.lot, style.scale, input.lang ?? 'pt'); strokes.push(...lotes.strokes); labels.push(...lotes.labels);

  if (input.thinLines) {
    thinStrokes(strokes);
    thinHatches(fills);
  }
  // Borda azul do Reveal por cima do desenho normal e com a largura própria (não passa pelo `thinStrokes`).
  if (revealStrokes.length > 0) strokes.push(...revealStrokes);
  // Guarda-corpo revelado: a borda azul sai depois do desenho dele (como as outras reveladas, sem o `thinStrokes`).
  const revealGC: StrokeOp[] = [];
  // Massas (ficha V3): pelo mesmo caminho do guarda-corpo, antes dele; a categoria 'mass' e a ocultação da vista valem dentro de `massaCorteOps`.
  massaCorteOps(p, s, theme, input.dark, hidden, paint.mass, fills, strokes, input.highlight);
  guardaCorpoCorteOps(p, s, theme, input.dark, hidden, paint.railing, fills, strokes, { revelados: revealed, contorno: (pts) => revealGC.push({ pts, closed: true, widthPx: REVEAL_WIDTH, color: REVEAL_COLOR, alpha: 1 }) }, input.highlight);
  strokes.push(...revealGC);
  // Vegetação no corte/elevação, depois de todo o modelo: esconde o que está atrás e é escondida pela construção da frente.
  if (paint.vegetacao.visible) desenharVegetacaoNaVista({ project: p, section: s, hidden, paint: paint.vegetacao, papel: paper, fundo: theme.bg, semFundo: wire, escala: style.scale, predios, manter: marcas, fills, strokes });
  const realceTN = terrenoCorteRealce(p, input.section, theme, hidden, paint.site, input.highlight);
  fills.push(...levelFills);
  for (const f of levelFills) marcas.add(f);
  fills.push(...realceTN.fills); strokes.push(...realceTN.strokes);
  if (input.highlight) {
    highlightOps(s, input.highlight, theme, fills, strokes);
    if (s.plano) { const h = halosLigacaoNoCorte(p, s.plano, input.highlight, v.zoom, theme, hidden); strokes.push(...h.strokes); labels.push(...h.labels); }
  }

  aplicarArmadurasNaSecao({ project: p, section: s, view: input.view, armaduras: input.armaduras ? { ...input.armaduras, ...(input.armaduras.haloColor === undefined ? { haloColor: paper } : {}) } : input.armaduras, hidden: input.hidden, paint, hasCategoryHidden, scale: style.scale, zoom: v.zoom, theme, fills, strokes, labels });

  recortarVistaDoCorte({ elevacao, terrenoElevacao, section: s, view: input.view, viewport: v, fills, strokes, theme, pesoTraco: strokeWidth(cutWidth('wall')), escala: style.scale, manter: marcas, folha: input.folha === true });

  return { background: theme.bg, fills, strokes, labels };
}

/**
 * Realce por seleção e por cursor (decisão 0016, seção "Seleção em cortes e elevações"). Um item selecionado (ou cujo
 * dono está selecionado) ganha contorno na cor de seleção e preenchimento translúcido (0,25) sobre as partes visíveis.
 * O item sob o cursor, se não estiver selecionado, ganha só um contorno fraco. Vai por último, por cima do desenho.
 * Corte unido: as peças guardam a origem (`parts`), então só a parte do dono selecionado é realçada. Sem `parts` (o
 * motor não separa as origens), vale o item inteiro.
 */
export { sectionBox } from './highlight.ts';
