/* eslint-disable max-lines */
import { bordasLivresDaForma } from './formasBordas.ts';
import { pointInMulti, ringArea, union, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { buildOpeningModel, cutLevelByJunction, esquadriasDaCortina, frameOfWall, modeloDaEsquadriaCortina, openingGeometry, viewClassOf, type OpeningGeometry, type OpeningModel, type ResolvedFloor, type ResolvedLevel, type ResolvedRoof, type ResolvedRoom, type ResolvedSlab, type ViewClass } from '@hestia/engine';
import { classePisoAntiderrapanteDe, conjuntoSimbolosAtivo, etiquetasMepDe, levelElevation, wallBaseElevation, divisaCabeNoPapel, openingTypeById, dimensionStyleOf, isGeneric, isRamp, isRoom, isStair, levelDimensions, levelRoomSeparators, openingAngle2d, openingDetail2d, openingLeafPlan, openingPlanDisplay, openingShowSwing, openingSwingStyle, planAnnotationIds, planAnnotationsOf, planGraphicsOf, planOf, planViewFor, projectGrids, wallsCrossingCut, type Apresentacao, type AreaPlan, type DetailLevel, type GraphicsCategory, type HatchKind, type Id, type Opening, type Project, type Ramp, type Room, type Stair, type TamanhoPeca } from '@hestia/model';
import { resolveRooms } from '@hestia/engine';
import { areaPlanLegendOps, areaPlanRoomOps, areaPlanTableOps, areaPlanTagOps } from './areaPlan.ts';
import { aberturasDaParede, ambientesDoNivel, escadasDoNivel, juncaoDoNivel, paredesDoNivel, rampasDoNivel, telhadosDoNivel } from './resolucao.ts';
import type { Inference, PreviewItem } from '@hestia/tools';
import type { Viewport } from '../viewport.ts';
import { mix } from './color.ts';
import { corDaHachuraPrancha, corPadraoCorte, papelDaHachura, rotacaoDaTexturaCamada } from './materialPlan.ts';
import { comPena, penOuMm } from './penas.ts';
import { camadasDaRegiao, linhaDaCamada, pesoDaLinha } from './camadasPena.ts';
import { thinHatches, thinStrokes } from './thin.ts';
import { gridStrokes } from './grid.ts';
import { gridOps } from './grids.ts';
import { sectionMarksOf } from './sectionMarks.ts';
import { belowFloorOps, labelPoint, type FloorOps } from './floors.ts';
import { floorAndSlabOps } from './surfaces.ts';
import { poolOps } from './pools.ts';
import { briseOps } from './brise.ts';
import { vegetacaoOps } from './vegetacao.ts';
import { frenteDaVegetacao } from './vegetacaoFrente.ts';
import { esconderAtrasDasPlantas } from '../vegetacao/desenho2d/ocultar.ts';
import { belowRoomOps, roomOps } from './rooms.ts';
import { ceilingFills } from './ceilings.ts';
import { roofEdgeColor, roofFills, roofFootprint, roofOps } from './roofs.ts';
import { belowStairOps, planFootprint, stairFills } from './stairs.ts';
import { belowRampOps, rampFootprint, rampFills } from './ramps.ts';
import { guardaCorpoOps } from './guardaCorpo.ts';
import { structuralPlanParts } from './structural.ts';
import { categoriasOcultasDePaint, opsDeArmadurasDaPlanta, type ArmadurasPlantaOptions } from './armadurasPlanta.ts';
import { cortinaOps } from './cortina.ts';
import { ocultosDoGuardaCorpo } from './guardaCorpoCamada.ts';
import { loteOpsDaPlanta } from './loteCamada.ts';
import { terrenoOpsDaPlanta } from './terrenoCamada.ts';
import { massaOps, ocultosDaMassa } from './massa.ts';
import { joinDebugLabels } from './joinDebug.ts';
import { wallTagLabels } from './tags.ts';
import { openingTagLabels } from './openingTags.ts';
import { separateAutoLabels } from './labelCollision.ts';
import { drawnAnnotations, noteOps, roomSeparatorStrokes } from './notes.ts';
import { elementTagOps } from './tags.ts';
import { openingViewOps, simboloDoVaoComContorno, simboloNaCotaDoCorte, tiltProjectionStrokes, wallOutlineOps, type PlanView } from './view.ts';
import { openingPlanDetail } from './symbols.ts';
import { espessuraDeCorte, espessuraDeProjecao, paintOps, surfaceColor, type PlanPaint, type PlanStyle } from './style.ts';
import { Limiares, type VistaComLimiares } from './limiares.ts';
import { tracoEm } from './marcadores.ts';
import { resolverZoom } from './zoomOps.ts';
import { anotacoesSemOcultos, planContext,semAnotacoesOcultas, semElementosOcultos } from './planContext.ts';
import { cadPlanOps } from './cad.ts';
import { componentsPlanOps } from './planComponents.ts';
import { reposicionarAmbientes } from './planFiacao.ts';
import { caixaDoNomeDeAmbiente } from './labelGeometry.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { destaquesDeFiltroSistemas } from './planFiltroSistemas.ts';
import { areaPlanProfile, FLOOR_PLAN_PROFILE, type FillOp, type LabelOp, type PlanDrawList, type PlanOps, type PlanProfile, type PlanTheme, type StrokeOp } from './types.ts';
import { marcadoresNoPapel } from './marcadoresNoPapel.ts';
import { projectionStrokes } from './projections.ts';
import { contornoDoGenerico } from './genericoContorno.ts';
import { ehFamiliaPreventivoComChamada, ehFamiliaPlacaDePlanta } from '@hestia/model';

import { buildPlanHalftone, esmaecerFundo, firmarParedes } from './halftone.ts';
import { numeroLegendaPisoAntiderrapante, simboloPisoAntiderrapanteOps } from './pisoAntiderrapante.ts';
import { buildPlanOverlay } from './planOverlay.ts';
import type { Lang } from '../i18n.ts';

export { buildPlanHoverOverlay, buildPlanLiveOverlay, buildPlanOverlay, buildPlanScreenOverlay, buildPlanSelectionOverlay } from './planOverlay.ts';
export { planBelowOf, underlayIdOf } from './planContext.ts';

export interface PlanInput {
  project: Project;
  levelId: Id;
  /**
   * Geometria do nível pelo padrão (sem intervalo de vista). A planta normal não a usa: refaz a geometria do nível com o
   * intervalo de vista (`planViewOf`). Só a planta de cobertura (`roofPlanMode`) a usa, como antes.
   */
  resolved: ResolvedLevel;
  below: ResolvedLevel | null;
  /** Pisos do nível abaixo (referência apagada, D4); sem ele, só as paredes do subpavimento aparecem. */
  belowFloors?: ResolvedFloor[];
  /** Lajes do nível abaixo, apagadas como os pisos (D1/D4); o app preenche, sem ele nada aparece. */
  belowSlabs?: ResolvedSlab[];
  /** Telhados do nível abaixo, apagados como as lajes (D4); sem eles, nada aparece. */
  belowRoofs?: ResolvedRoof[];
  /** Ambientes do nível abaixo, apagados como os pisos (D3); sem eles, nada aparece. */
  belowRooms?: ResolvedRoom[];
  /**
   * Planta de cobertura (D6): telhados do nível opacos (alpha 1) e os de `belowRoofs` também, só o preenchimento;
   * paredes só como contorno fino por cima; sem pisos, lajes ou aberturas; cota da cumeeira sempre visível. O app
   * liga o modo (ex.: uma vista "Cobertura"); sem ele a planta é a de sempre. Não usa o intervalo de vista.
   */
  roofPlanMode?: boolean;
  /** Planta de área: quando presente, o desenho usa o perfil da vista de área. */
  areaPlan?: import('@hestia/model').AreaPlan;
  /**
   * Planta de disciplina (`PlanView` adicional do nível, decisão 0060): estilo, escala, detalhe, vista e anotações são os
   * dela. É planta de PISO (mesmo perfil); ausente, desconhecida ou de outro nível = planta padrão. Ignorado com `areaPlan`.
   */
  planId?: Id;
  /** Perfil de desenho; sem ele, a vista de área usa `areaPlanProfile` e a planta de piso usa `FLOOR_PLAN_PROFILE`. */
  profile?: PlanProfile;
  /** Marcas de corte/elevação nesta vista; `false` esconde só as marcas (a planta continua). Ausente = mostra. */
  sectionMarks?: boolean;
  /** Elementos ocultos nesta vista (Hide in View + temporário). */
  hidden?: ReadonlySet<Id>;
  /**
   * Elementos em meio-tom nesta vista (tom `halftone` da disciplina, decisão 0060 §4.3). Ausente ou vazio = desenho de
   * hoje. Eles saem da geometria normal e voltam como contorno atenuado, por baixo do desenho normal; o oculto vence o tom.
   */
  halftone?: ReadonlySet<Id>;
  /** Elementos que o modo Reveal mostra com borda azul. */
  revealed?: ReadonlySet<Id>;
  /**
   * Apresentação da disciplina de trabalho por categoria (plano de UX de 2026-11-23): tom, clareamento e opacidade.
   * Ausente = o desenho de hoje. As categorias sem aparição explícita ficam normais.
   */
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
  /**
   * Guarda-corpo (decisão 0055) tem camada própria na planta: `'sem'` tira os guarda-corpos da geometria do nível (o quadro os desenha à parte,
   * ver `buildPlanGuardaCorpo`, em guardaCorpoCamada.ts); sem o campo, eles saem junto da geometria, como antes (impressão, captura e testes).
   */
  guardaCorpo?: 'sem';
  /** Massas (plano de massa, A.4 regra 10) têm camada própria na planta (`buildPlanMassa`, em massaCamada.ts); `'sem'` tira-as da geometria do nível. */
  massa?: 'sem';
  /** Rótulo em arraste (fantasma) da planta de área: segue o cursor em tempo real. */
  tagGhost?: { roomId: Id; at: Vec2; rotation?: number };
  /** Ambiente cujo rótulo está sendo arrastado: a geometria não o desenha (o fantasma desenha). */
  hideLabelRoomId?: Id;
  /**
   * Projeção da cobertura (decisão 0013 §2): contorno tracejado dos telhados que estão fora do intervalo de vista. Padrão
   * ligado; independe do topo. Não afeta a planta de cobertura.
   */
  showRoofProjection?: boolean;
  viewport: Viewport;
  theme: PlanTheme;
  dark: boolean;
  selection: Id[];
  /** Fluxo selecionado (ficha elet-quadro-fluxo): circuito ou disjuntor destacado em planta. */
  circuitoDestaque?: Id | null;
  moduloDestaque?: { quadroId: Id; moduloId: Id } | null;
  hover: Id | null;
  /** Parede em conflito (decisão 0044): realçada em amarelo na camada de hover. */
  aviso?: Id | null;
  /** Subelemento da parede cortina selecionada (ADR 0056, fase 2): realçado na camada de seleção. */
  subelemento?: import('@hestia/model').SubelementoCortina | null;
  preview: PreviewItem[];
  inference: Inference | null;
  showGrid: boolean;
  /**
   * Linhas finas só na tela (decisão 0015): todo traço sai com 1 px. Padrão desligado; a composição de pranchas, o PDF e
   * o DXF não passam a opção, então usam os pesos reais. Não lê o modelo: quem chama decide.
   */
  thinLines?: boolean;
  /** Idioma dos textos fixos da planta (nome padrão de ambiente, "SOBE", cabeçalhos e tooltip de captura). Padrão `'pt'`. */
  lang?: Lang;
  /** Prancha/PDF: placas sempre completas, mesmo com a vista da folha em zoom pequeno. */
  placaCompleta?: boolean;
  /** Quadro da vista em metros do modelo (só na lista de papel da prancha): usado para posicionar anotações livres. */
  quadroDoPapel?: { minX: number; minY: number; maxX: number; maxY: number };
  /**
   * Cotas permanentes cujo texto não sai na planta (linhas, chamadas e marcadores ficam). Só o canvas ao vivo passa; a
   * caixa de valor aberta por cima já mostra o texto. Impressão, PDF e captura não passam, então não mudam.
   */
  textoCotaOculto?: ReadonlySet<Id>;
  /**
   * Só a geometria do modelo, sem cotas, textos, eixos, marcas, etiquetas e ambientes: é o que as projeções entre plantas
   * desenham da planta de origem (as anotações ficam lá).
   */
  modelOnly?: boolean;
  /** `'off'` desliga as projeções da própria planta; a planta de origem de uma projeção não encadeia as dela. */
  projections?: 'off';
  /** Plantas de energia/preventivo/emergência não desenham o lote (contorno e textos dos lados). */
  semLote?: boolean;
  /** Mostra o nome dos ambientes mesmo quando a disciplina os põe em meio-tom/oculto (plantas de preventivo e emergência). */
  exibirNomesAmbientes?: boolean;
  /**
   * Armaduras na planta (`off`/ausente = desenho de sempre). `sobrepor` acrescenta as barras ao desenho normal; `isolar`
   * esconde o desenho normal e deixa só as armaduras. Respeita `hidden`/categorias ocultas, escala e o plano de corte.
   */
  armaduras?: ArmadurasPlantaOptions;
}

const ringsOf = (m: MultiPolygon): Ring[] => m.flatMap((p) => p);

/** Espessura equivalente (2·área/perímetro) em metros: com o zoom, decide quanto detalhe vale a pena desenhar. */
function espessuraEquivalente(poly: Ring[]): number {
  const outer = poly[0];
  if (!outer) return 0;
  let per = 0;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i]!;
    const b = outer[(i + 1) % outer.length]!;
    per += Math.hypot(a.x - b.x, a.y - b.y);
  }
  return per > 0 ? (2 * Math.abs(ringArea(outer))) / per : 0;
}

/** Zoom máximo da vista (px/m): acima dele nada muda, então o que só aparece além dele nunca é desenhado. */
const ZOOM_MAXIMO = 4000;

/** Zoom (px/m) em que uma região de espessura equivalente `emMetros` chega a `px` pixels; `Infinity` se ela não tem espessura. */
const zoomDaEspessura = (emMetros: number, px: number): number => (emMetros > 0 ? px / emMetros : Number.POSITIVE_INFINITY);

/**
 * Hachura de uma região de parede (decisão 0015 §2.2): no fino, sempre; nos demais, a partir de 40 px/m e com 5 px de
 * espessura equivalente. Com a hachura procedural, o zoom mínimo vai para o shader (`zoomMin`) e a geometria não muda com
 * o zoom: o fragmento some abaixo dele, e o `resolverZoom` faz o mesmo no caminho CPU.
 */
/** Giro da textura da camada do material numa parede do cluster (ajuste opcional `Layer.textura`). */
function rotacaoDaCamadaDaParede(p: Project, wallIds: readonly Id[], materialId: Id): number | undefined {
  for (const id of wallIds) {
    const w = p.elements[id];
    if (!w || w.kind !== 'wall') continue;
    const wt = p.wallTypes[w.typeId] as { layers?: readonly { materialId: Id; textura?: { rotacao?: number } }[] } | undefined;
    for (const l of wt?.layers ?? []) {
      if (l.materialId !== materialId) continue;
      const r = rotacaoDaTexturaCamada(l.textura);
      if (r !== undefined) return r;
    }
  }
  return undefined;
}

function hachuraDaRegiao(padrao: { kind: HatchKind; color: string; tamanho?: TamanhoPeca; angulo?: number } | undefined, espessura: number, fine: boolean, pt: Pick<PlanPaint, 'visual' | 'prancha' | 'escala'>, ink: string, paper: string): FillOp['hatch'] {
  if (!padrao) return undefined;
  const kind = padrao.kind;
  const color = corDaHachuraPrancha(padrao.color, pt, ink, paper);
  const papel = papelDaHachura(pt);
  const extra = { ...(papel ? { papel } : {}), ...(padrao.tamanho ? { tamanho: padrao.tamanho } : {}), ...(padrao.angulo !== undefined ? { angulo: padrao.angulo } : {}) };
  if (fine) return { kind, color, ...extra };
  const zoomMin = Math.max(40, zoomDaEspessura(espessura, 5));
  if (!(zoomMin <= ZOOM_MAXIMO)) return undefined;
  return { kind, color, zoomMin, ...extra };
}

/**
 * Parte da seleção que a geometria do nível usa: as cotas do nível (decisão 0019), as linhas e regiões de detalhe, as
 * grades de eixos e as marcas de corte e elevação selecionadas mudam de cor (e espessura) com a seleção. A geometria
 * depende só desse subconjunto; o resto é da sobreposição. As linhas e regiões de detalhe ficam aqui porque o desenho
 * delas (com o realce 1,7--) é feito por `notes.ts` na geometria -- sem elas, a seleção não chegava ao desenho (achado A2).
 */
export function planGeometrySelection(p: Project, levelId: Id, selection: readonly Id[], areaPlan?: Pick<AreaPlan, 'annotations'>, planId?: Id): Id[] {
  if (selection.length === 0) return [];
  const level = p.levels.find((l) => l.id === levelId);
  const used = new Set<Id>([
    ...levelDimensions(p, levelId).map((d) => d.id),
    ...levelRoomSeparators(p, levelId).map((r) => r.id),
    ...p.views.map((v) => v.id),
    ...projectGrids(p).map((g) => g.id),
    ...[level?.detailLines, level?.detailRegions, level?.tags, level?.texts, level?.spots, level?.symbols, level?.revisionClouds].flatMap((a) => (a ?? []).map((x) => x.id)),
    // Anotações da planta de área (cotas, textos, detalhes e etiquetas da vista): a seleção chega ao desenho por aqui.
    ...(areaPlan ? planAnnotationIds(areaPlan) : []),
    // Anotações da planta de disciplina (dona delas): idem.
    ...(!areaPlan && planViewFor(p, levelId, planId) ? planAnnotationIds(planViewFor(p, levelId, planId)!) : []),
  ]);
  return selection.filter((id) => used.has(id));
}

/**
 * Símbolos das aberturas do nível (portas e janelas), no estilo da categoria de cada uma: cortadas, tracejadas acima do
 * corte e leves abaixo. Compartilhado pela planta de piso e pela de área (que o liga pelo perfil), sem duplicar o
 * desenho. Cada símbolo leva o zoom aos limiares da geometria (ver `openingPlanDetail`).
 */
function openingSymbolStrokes(
  p: Project,
  levelId: Id,
  paint: PlanStyle['paint'],
  theme: PlanTheme,
  fillBase: string,
  detail: DetailLevel,
  zoom: number,
  limiares: Limiares,
  view: PlanView | null,
  hidden: ReadonlySet<Id> | undefined,
  oculto?: (q: Vec2) => boolean,
): StrokeOp[] {
  if (detail === 'coarse') return [];
  const out: StrokeOp[] = [];
  const ctx: ContextoSimbolo = { paint, theme, fillBase, zoom, limiares, view };
  for (const w of paredesDoNivel(p, levelId)) {
    // A visibilidade da abertura é dela (`hidden.has(o.id)`), não do hospedeiro: parede oculta não oculta a esquadria.
    const f = frameOfWall(p, w.id);
    if (!f) continue;
    for (const o of aberturasDaParede(p, w.id)) {
      if (hidden?.has(o.id)) continue;
      const g = openingGeometry(p, o, f);
      if (oculto?.(g.center)) continue;
      const model = buildOpeningModel(p, o, g, f);
      out.push(...tracosDaAbertura(p, o, g, model, f.z?.z0 ?? view?.geo.walls[w.id]?.baseZ ?? wallBaseElevation(p, w), view?.cls.get(o.id), ctx));
    }
  }
  // Esquadrias das células das paredes cortina (ADR 0056 §7.6): `Opening` virtual no vão do kernel, com o mesmo desenho das esquadrias comuns.
  for (const e of esquadriasDaCortina(p, levelId)) {
    if (hidden?.has(e.wallId) || oculto?.(e.geometria.center)) continue;
    const cls = view ? viewClassOf(view.range, levelElevation(p, levelId), e.baseZ + e.geometria.sill, e.baseZ + e.geometria.sill + e.geometria.height) : undefined;
    out.push(...tracosDaAbertura(p, e.opening, e.geometria, modeloDaEsquadriaCortina(p, e), e.baseZ, cls, ctx));
  }
  return out;
}

/** O que o símbolo de uma abertura lê da planta: o estilo, o zoom (para o detalhe) e a vista. */
interface ContextoSimbolo {
  paint: PlanStyle['paint'];
  theme: PlanTheme;
  fillBase: string;
  zoom: number;
  limiares: Limiares;
  view: PlanView | null;
}

/**
 * Traços do símbolo de UMA abertura (comum ou virtual de cortina), no estilo da categoria dela. `baseZ` é a cota absoluta da base da parede que a hospeda
 * (o corte é absoluto na vista; o modelo usa z local: soleira = 0).
 */
function tracosDaAbertura(p: Project, o: Opening, g: OpeningGeometry, model: OpeningModel, baseZ: number, cls: ViewClass | undefined, c: ContextoSimbolo): StrokeOp[] {
  const { paint, theme, fillBase, zoom, limiares, view } = c;
  const type = openingTypeById(p, o.typeId);
  if (!type) return [];
  const pt = paint[g.kind];
  const contorno = simboloDoVaoComContorno(p, g, baseZ, cls, view?.cutZ, theme, pt, fillBase); if (contorno) return contorno;
  // O nível de detalhe pelo zoom entra nos limiares da geometria: o quadro só a refaz quando cruza 1 px = 0,012 m
  // ou 1 px = 0,004 m (ver `limiares.ts`), e a lista de desenho continua a mesma entre os limiares.
  const detail2d = openingPlanDetail(openingDetail2d(type), zoom, limiares);
  // A cota do corte é absoluta na vista; o modelo usa z local (soleira = 0, base da parede descontada). Fora do
  // corte (projeção), o símbolo mostra o vão inteiro e corta no meio do modelo.
  const cutLocal = view ? view.cutZ - baseZ - g.sill : model.height / 2;
  const sym = openingViewOps(simboloNaCotaDoCorte(p, g, cls === undefined || cls === 'cut' ? (view ? view.cutZ - baseZ : 1.2) : g.sill + model.height / 2), cls, theme, { cut: espessuraDeCorte(pt), proj: espessuraDeProjecao(pt) }, {
    model,
    detail: detail2d,
    angle: (openingAngle2d(type) * Math.PI) / 180,
    planDisplay: openingPlanDisplay(type),
    showSwing: openingShowSwing(type),
    swingStyle: openingSwingStyle(type),
    leafPlan: openingLeafPlan(type),
    cutZ: cls === undefined || cls === 'cut' ? cutLocal : model.height / 2,
  });
  return paintOps({ fills: [], strokes: sym, labels: [] }, pt, fillBase).strokes;
}

/**
 * Geometria do nível (decisão 0013, D1--D6): pisos, lajes, ambientes, escadas, paredes, aberturas, telhados, forros,
 * cotas e etiquetas. Não depende de pan, de seleção (exceto as cotas), de cursor, de ferramenta nem da grade. O zoom só
 * entra nas decisões de detalhe (interface entre materiais), registradas em `limiares`; faixas, marcadores e
 * rótulos saem em papel e em pixels, e `resolverZoom` os converte (ver `zoomOps.ts`). A sobreposição fica em `buildPlanOverlay`.
 */
export function buildPlanGeometry(input: PlanInput): PlanOps {
  const { project: p, theme } = input;
  const areaPlan = input.areaPlan;
  const profile: PlanProfile = input.profile ?? (areaPlan ? areaPlanProfile(areaPlan) : FLOOR_PLAN_PROFILE);
  const limiares = new Limiares();
  const v: VistaComLimiares = { ...input.viewport, limiares };
  const fills: FillOp[] = [], strokes: StrokeOp[] = [], labels: LabelOp[] = [];
  const fillBase = input.dark ? theme.bg : '#ffffff';
  const fillT = input.dark ? 0.5 : 0.58;

  // Contexto do nível e da vista (o mesmo que a sobreposição usa): estilo, vista, geometria e ocultos.
  const { style, rp, view, up, geo, hidden, roofOff, roofHidden, stairs, ramps } = planContext(input);
  // Disciplina da planta pedida (modelo, pelo mesmo caminho de `planOf`): a planta elétrica imprime circuito, comando
  // e DN por padrão e mantém o nome dos ambientes; nas demais disciplinas o piso fica na camada estrutural.
  const disciplinaDaPlanta = areaPlan ? undefined : planOf(p, input.levelId, input.planId).discipline;
  // As anotações e as marcas de corte leem o nível: o projeto sem as ocultas é o que elas desenham (Hide in View).
  const pNotas = semAnotacoesOcultas(p, input.levelId, hidden);
  const { detail, paint } = style;
  // A escala da vista de área manda no papel das etiquetas e dos contornos claros.
  const scale = areaPlan && areaPlan.scale > 0 ? areaPlan.scale : style.scale;
  const modoArmaduras = input.armaduras?.modo ?? 'off';
  const armadurasDaPlanta = () =>
    opsDeArmadurasDaPlanta({
      project: p,
      levelId: input.levelId,
      ...(view ? { planoZ: view.cutZ } : {}),
      escala: scale,
      zoom: v.zoom,
      ...(hidden ? { hidden } : {}),
      categoriasOcultas: categoriasOcultasDePaint(paint),
      ...(input.armaduras?.cores ? { cores: input.armaduras.cores } : {}),
      ...(input.armaduras?.estiloDetalhamento ? { estiloDetalhamento: input.armaduras.estiloDetalhamento } : {}),
      theme,
    });
  // Isolar armaduras: só as barras (sem desenho normal). Fora disso o caminho é o de sempre (`off` idêntico ao original).
  if (modoArmaduras === 'isolar') {
    const a = armadurasDaPlanta();
    return { fills: a.fills, strokes: a.strokes, labels: a.labels, limiares: limiares.lista() };
  }
  // Arame: só contornos. Os preenchimentos de modelo somem (as faixas de contorno ficam); referências também.
  const wire = style.visual === 'wireframe';
  const surfaces = (fs: FillOp[]): FillOp[] => (wire ? [] : fs);
  // Tabela única de penas: as linhas de apoio (pavimento de baixo, membranas) levam a linha "tracejado/escondido" da tabela.
  const apoio = (ss: StrokeOp[]): StrokeOp[] => (paint.wall.pen ? ss.flatMap((s) => (s.papel ? [s] : comPena(s, 'hidden', paint.wall))) : ss);
  // Operações de uma categoria: o estilo dela (arame, transparência, meio-tom) e, sem linhas, só superfícies.
  const addOps = (ops: FloorOps, pt: PlanPaint, withLines: boolean): void => {
    const o = paintOps(ops, pt, fillBase);
    fills.push(...o.fills);
    if (withLines) {
      strokes.push(...o.strokes);
      labels.push(...o.labels);
    }
  };

  // Nível de detalhe (H3, decisão 0015 §2.2): grosseiro = um contorno preenchido por cluster, sem camadas, hachura nem
  // símbolos; médio = como antes; fino = linhas de camada sempre e hachura mesmo em zoom baixo.
  const fine = detail === 'fine';
  // Planta de forro (decisão 0021): vista para cima. Sem o que está embaixo do nível (referências apagadas) e com forros.
  // Pavimento de baixo (referência) com as paredes cortadas pela junção dele, como a planta do nível.
  const below = !profile.underlay || up || !input.below ? null : cutLevelByJunction(input.below, juncaoDoNivel(p, input.below.levelId));

  // Telhados visíveis acima do plano de corte: a cobertura esconde as paredes por baixo. Elas voltam no fim, só como
  // contorno esmaecido; as linhas e os símbolos das paredes sob a cobertura não sobem por cima do telhado.
  const telhadosAcima = areaPlan ? [] : rp || !view ? [] : telhadosDoNivel(p, input.levelId).filter((r) => !roofHidden?.has(r.roofId) && view.cls.get(r.roofId) === 'projection-above');
  const coberturaAcima: MultiPolygon = telhadosAcima.length > 0 ? union(...telhadosAcima.map((r) => roofFootprint(r))) : [];
  const sobCobertura = (q: Vec2): boolean => coberturaAcima.length > 0 && pointInMulti(q, coberturaAcima);
  const meioDoTraco = (s: StrokeOp): Vec2 => {
    let x = 0;
    let y = 0;
    for (const q of s.pts) {
      x += q.x;
      y += q.y;
    }
    const n = s.pts.length || 1;
    return { x: x / n, y: y / n };
  };

  // Pavimento abaixo como subpiso apagado (referência): sem preenchimento no arame, linhas como antes.
  if (below) {
    // Parede de outro nível que cruza o corte já sai cortada na planta: o subpavimento não a repete em cinza por baixo.
    const cruzam = new Set<Id>(wallsCrossingCut(p, input.levelId).map((w) => w.id));
    for (const c of below.clusters) {
      if (cruzam.size > 0 && c.wallIds.every((id) => cruzam.has(id))) continue;
      if (!wire) fills.push({ polygons: c.silhouette, color: theme.underlay, alpha: 0.22 });
      if (!rp) for (const r of ringsOf(c.silhouette)) strokes.push(...comPena({ pts: r, closed: true, widthPx: 1, color: theme.underlay, alpha: 0.7 }, 'hidden', paint.wall));
    }
  }

  if (below && input.belowFloors) {
    const bf = belowFloorOps(input.belowFloors, theme);
    fills.push(...surfaces(bf.fills));
    if (!rp) strokes.push(...apoio(bf.strokes));
  }
  if (below && input.belowSlabs) {
    const bs = belowFloorOps(input.belowSlabs, theme);
    fills.push(...surfaces(bs.fills));
    if (!rp) strokes.push(...apoio(bs.strokes));
  }
  if (below && input.belowRooms) {
    const brm = belowRoomOps(input.belowRooms, theme);
    fills.push(...surfaces(brm.fills));
    if (!rp) strokes.push(...apoio(brm.strokes));
  }
  // Escadas do nível abaixo (decisão 0011 §1): apagadas, como as lajes de referência. As do nível, fora do intervalo, saem.
  if (below) {
    if (profile.stairs) {
      const bst = belowStairOps(escadasDoNivel(p, below.levelId), theme);
      fills.push(...surfaces(bst.fills));
      if (!rp) strokes.push(...apoio(bst.strokes));
    }
    if (profile.ramps) {
      const brp = belowRampOps(rampasDoNivel(p, below.levelId), theme);
      fills.push(...surfaces(brp.fills));
      if (!rp) strokes.push(...apoio(brp.strokes));
    }
  }
  if (below && input.belowRoofs && profile.roofs !== 'hidden') {
    if (rp) {
      // Telhados de baixo opacos: só o preenchimento; as linhas e cotas do nível de baixo não aparecem por cima.
      fills.push(...surfaces(roofOps(input.belowRoofs, p, theme, input.dark, detail, v, { planMode: true }).fills));
    } else {
      const br = belowFloorOps(
        input.belowRoofs.map((r) => ({ polygon: roofFootprint(r) })),
        theme,
      );
      fills.push(...surfaces(br.fills));
      strokes.push(...apoio(br.strokes));
    }
  }

  // Meio-tom da disciplina (decisão 0060 §4.3): contorno atenuado por baixo de tudo o que é do edifício, acima do
  // subpavimento de referência. Os elementos dele saíram da geometria normal (o `planContext` os põe em `hidden`).
  const meioTom = buildPlanHalftone(input);
  fills.push(...meioTom.fills);
  strokes.push(...meioTom.strokes);
  // Terreno do nível (ficha V2): regiões, curvas, borda, rótulos e cotas, na categoria `site`; vai atrás de tudo o que é do edifício.
  if (!areaPlan) addOps(terrenoOpsDaPlanta(input, paint.site, scale), paint.site, !rp);
  // Lajes e pisos pela cota da face superior (decisão 0023 §3): o mais alto desenha por último; pisos antes das paredes.
  if (profile.floors) for (const sf of floorAndSlabOps(p, input.levelId, theme, input.dark, detail, v, hidden, paint, scale, disciplinaDaPlanta)) addOps(sf.ops, sf.paint, !rp);
  // Piscinas do nível (decisão do dono, 13/12): borda, água e linha d'água, sobre os pisos/lajes e sob as paredes.
  if (profile.floors && !areaPlan) addOps(poolOps(p, input.levelId, hidden, theme, input.dark, paint.pool, scale), paint.pool, !rp);
  // Brises / painéis de ripas do nível: corte das ripas no plano de corte, no estilo da categoria própria.
  if (profile.walls !== 'hidden' && !rp) addOps(briseOps(p, input.levelId, hidden, theme, input.dark, paint.brise, view?.cutZ, scale), paint.brise, !rp);
  // Ambientes sobre os pisos (preenchimento leve e etiqueta com nome, número e área) e sob as paredes (decisão 0018).
  const caixasRotulosAmbiente: CaixaRotulo[] = [];
  const rotulosDeAmbiente = new Set<LabelOp>();
  if (profile.rooms) {
    if (areaPlan) {
      const roomPlan: AreaPlan = profile.referenceLines ? areaPlan : { ...areaPlan, graphics: { ...areaPlan.graphics, referenceLines: 'never' } };
      const room = areaPlanRoomOps(p, roomPlan, theme, input.dark, scale, hidden, paint.room, resolveRooms(p, input.levelId), new Set(input.selection));
      fills.push(...room.fills); strokes.push(...room.strokes); labels.push(...room.labels);
      for (const l of room.labels) { const c = caixaDoNomeDeAmbiente(l); if (c) caixasRotulosAmbiente.push(c); }
    } else {
      // Na planta elétrica os ambientes vêm em meio-tom (arquitetura é referência), mas o nome do ambiente continua
      // sendo informação de obra: o rótulo sai mesmo com o ambiente fora da geometria normal.
      const rotularOcultos = new Set<Id>();
      if (input.exibirNomesAmbientes === true) {
        for (const [id, e] of Object.entries(p.elements)) {
          if (e.kind !== 'room' || e.levelId !== input.levelId) continue;
          if (view?.hidden.has(id) === true || input.hidden?.has(id) || input.revealed?.has(id)) continue;
          rotularOcultos.add(id);
        }
      } else if (disciplinaDaPlanta === 'eletrico' || disciplinaDaPlanta === 'preventivo') {
        for (const id of input.halftone ?? []) {
          const e = p.elements[id];
          if (e?.kind !== 'room' || view?.hidden.has(id) === true || input.hidden?.has(id) || input.revealed?.has(id)) continue;
          rotularOcultos.add(id);
        }
      }
      const room = roomOps(p, input.levelId, theme, input.dark, detail, style.scale, hidden, paint.room, input.hideLabelRoomId, input.lang, rotularOcultos);
      addOps(room, paint.room, !rp);
      for (const l of room.labels) { const c = caixaDoNomeDeAmbiente(l); if (c) caixasRotulosAmbiente.push(c); rotulosDeAmbiente.add(l); }
    }
  }
  // Escadas do nível: depois dos pisos e lajes, antes das paredes (o degrau não cobre parede).
  if (profile.stairs) addOps(stairFills(p, stairs, theme, input.dark, detail, v, view ? { cutZ: view.cutZ, topZ: view.topZ } : undefined, paint.stair, scale, input.lang), paint.stair, !rp);
  // Rampas do nível: junto das escadas, com o estilo da categoria própria (padrão igual ao da escada).
  if (profile.ramps) addOps(rampFills(p, ramps, theme, input.dark, detail, v, view ? { cutZ: view.cutZ, topZ: view.topZ } : undefined, paint.ramp, scale), paint.ramp, !rp);
  // Meio-tom da disciplina: o contorno do elemento sai em `buildPlanHalftone`, mas o símbolo PAI do piso
  // antiderrapante continua visível (a planta do preventivo põe Arquitetura em meio-tom).
  if (input.halftone?.size && !rp) {
    const idsMeioTom = new Set<Id>();
    for (const id of input.halftone) {
      if (input.hidden?.has(id) || input.revealed?.has(id) || view?.hidden.has(id) || view?.cls.get(id) === 'hidden') continue;
      idsMeioTom.add(id);
    }
    if (idsMeioTom.size > 0) {
      const out: FloorOps = { fills: [], strokes: [], labels: [] };
      let simbolos = false;
      const desenhar = (classe: string | undefined, at: Vec2 | null, el: Room | Stair | Ramp, pt: PlanPaint, desvioY: number): void => {
        if (classe === undefined) return;
        simbolos = true;
        if (!at) return;
        simboloPisoAntiderrapanteOps(out, at, classe, pt, scale, { x: 0, y: desvioY }, {
          elemento: el,
          numero: numeroLegendaPisoAntiderrapante(p, el.levelId, input.lang ?? 'pt'),
          theme,
          lang: input.lang ?? 'pt',
        });
      };
      for (const r of ambientesDoNivel(p, input.levelId)) {
        if (!idsMeioTom.has(r.roomId) || !r.polygon) continue;
        const room = p.elements[r.roomId];
        if (!isRoom(room)) continue;
        const at = room.labelPosition ?? labelPoint([r.polygon]) ?? (room.point as Vec2 | undefined) ?? null;
        desenhar(classePisoAntiderrapanteDe(room), at, room, paint.room, -5.5);
      }
      for (const s of escadasDoNivel(p, input.levelId)) {
        if (!idsMeioTom.has(s.id)) continue;
        const stair = p.elements[s.id];
        if (!isStair(stair)) continue;
        desenhar(classePisoAntiderrapanteDe(stair), labelPoint(planFootprint(s)), stair, paint.stair, -8);
      }
      for (const r of rampasDoNivel(p, input.levelId)) {
        if (!idsMeioTom.has(r.id)) continue;
        const ramp = p.elements[r.id];
        if (!isRamp(ramp)) continue;
        desenhar(classePisoAntiderrapanteDe(ramp), labelPoint(rampFootprint(r)), ramp, paint.ramp, -8);
      }
      if (simbolos) {
        fills.push(...out.fills);
        strokes.push(...out.strokes);
        labels.push(...out.labels);
      }
    }
  }
  // Guarda-corpos (decisao 0055): linhas do kernel Rust, no estilo da categoria de escadas.
  if (profile.stairs && input.guardaCorpo !== 'sem') addOps(guardaCorpoOps(p, input.levelId, ocultosDoGuardaCorpo(p, input.levelId, hidden, input.revealed, paint.railing.visible), theme, input.dark, paint.stair, view?.cutZ), paint.stair, !rp);
  // Lotes do nível (ficha P2): contorno, área edificável e texto dos lados, no estilo da categoria `lot`; só de planta (não entram em corte nem 3D).
  if (!areaPlan && input.semLote !== true && disciplinaDaPlanta !== 'eletrico') addOps(loteOpsDaPlanta(input, paint.lot, scale), paint.lot, !rp);
  // Elementos estruturais do nível (sapatas, vigas, pilares): sapatas antes das paredes, pilares em corte. Cada um no
  // estilo da SUA categoria gráfica (adendo 2 do ADR 0060: sapata, viga e pilar não compartilham mais o estilo).
  if (!rp) {
    const formas = disciplinaDaPlanta === 'estrutura';
    const est = structuralPlanParts(p, input.levelId, theme, input.dark, detail, hidden, paint.column, scale, formas, paint.beam, paint.footing);
    // Estilo da categoria de cada parte, mas mantendo a ordem de desenho de sempre: todos os preenchimentos, depois
    // todos os traços e por fim os rótulos (sapata, viga, pilar).
    const partes = [paintOps(est.footings, paint.footing, fillBase), paintOps(est.beams, paint.beam, fillBase), paintOps(est.columns, paint.column, fillBase)];
    for (const o of partes) fills.push(...o.fills);
    for (const o of partes) strokes.push(...o.strokes);
    for (const o of partes) labels.push(...o.labels);
    if (formas) strokes.push(...bordasLivresDaForma(p, input.levelId, input.planId, theme, paint.beam, hidden));
    if (modoArmaduras === 'sobrepor') {
      const a = armadurasDaPlanta();
      fills.push(...a.fills);
      strokes.push(...a.strokes);
      labels.push(...a.labels);
    }
  }
  // Massas (plano de massa): linhas do kernel no estilo da categoria `mass`. Pelo quadro saem à parte; aqui só na impressão, captura e testes.
  if (profile.stairs && input.massa !== 'sem' && !rp) addOps(massaOps(p, input.levelId, ocultosDaMassa(p, hidden, input.revealed, paint.mass.visible), theme, input.dark, paint.mass, view?.cutZ), paint.mass, true);
  // Paredes cortina (decisão 0056): linhas do kernel Rust nos três níveis de detalhe, no estilo da categoria parede; sem kernel, só o eixo.
  if (profile.walls !== 'hidden' && !rp) addOps(cortinaOps(p, input.levelId, hidden, theme, input.dark, paint.wall, view?.cutZ, detail), paint.wall, true);
  // Forros: só na planta de forro (na planta baixa eles estão acima do topo e não saem).
  if (profile.ceilings && up) addOps(ceilingFills(p, input.levelId, theme, input.dark, detail, v, hidden, paint.ceiling, style.scale), paint.ceiling, true);

  // Paredes: conjuntos (silhueta e regiões por material) e contornos fora do corte, com o estilo da categoria parede.
  // Parede oculta pela categoria: a geometria do nível já sai vazia (ver `planViewOf`), e os conjuntos não entram.
  const wallOps: FloorOps = { fills: [], strokes: [], labels: [] };
  if (profile.walls !== 'hidden' && !rp && paint.wall.visible) {
    if (profile.walls === 'light') {
      // Planta de área: silhueta clara, mas ainda sujeita às sobrescritas da categoria (cor, arame, meio-tom, transparência).
      const wallFill = mix(paint.wall.color ?? theme.inkSoft, fillBase, 0.88);
      const wallLine = paint.wall.color ?? theme.inkSoft;
      for (const c of geo.clusters) {
        wallOps.fills.push({ polygons: c.silhouette, color: wallFill, alpha: 1 });
        for (const ring of ringsOf(c.silhouette)) wallOps.strokes.push({ pts: ring, closed: true, widthPx: 1, papel: { mm: penOuMm(paint.wall, 'wall.view', 0.25), escala: scale }, color: wallLine, alpha: 1 });
      }
      // Paredes fora do corte: a área também mostra a projeção (decisão 0013 §4).
      if (view) wallOps.strokes.push(...wallOutlineOps(view, theme, espessuraDeProjecao(paint.wall)));
      if (coberturaAcima.length > 0) wallOps.strokes = wallOps.strokes.filter((s) => !sobCobertura(meioDoTraco(s)));
      const antes = strokes.length;
      addOps(wallOps, paint.wall, true);
      if (disciplinaDaPlanta === 'eletrico') firmarParedes(strokes, antes, theme, scale);
    } else {
      // Penas por função: as divisas das paredes saem depois das regiões, das finas para as grossas.
      const divisas: StrokeOp[] = [];
      const contornar = (c: (typeof geo.clusters)[number]): void => {
        for (const ring of ringsOf(c.silhouette)) wallOps.strokes.push({ pts: ring, closed: true, ...paint.wall.cut, color: theme.ink, alpha: 1 });
      };
      for (const c of geo.clusters) {
        if (detail === 'coarse') wallOps.fills.push({ polygons: c.silhouette, color: mix(theme.inkSoft, fillBase, 0.5), alpha: 1 });
        const regions = detail === 'coarse' ? [] : c.regions;
        for (const r of regions) {
          const m = p.materials[r.materialId];
          const rot = rotacaoDaCamadaDaParede(p, c.wallIds, r.materialId);
          const cp = corPadraoCorte(m, { dark: input.dark, detail, paint: paint.wall, ...(rot !== undefined ? { rotacaoCamada: rot } : {}) });
          const polys = r.polygons;
          const thick = Math.max(0, ...polys.map((poly) => espessuraEquivalente(poly)));
          wallOps.fills.push({ polygons: polys, color: surfaceColor(cp.fundo, fillBase, fillT, paint.wall), alpha: 1, hatch: hachuraDaRegiao(cp.padrao, thick, fine, paint.wall, theme.ink, fillBase) });
          // Linhas de interface entre materiais: só onde cabem sem virar mancha (fino: sempre). Linhas finas: peso de projeção.
          // O traço leva o zoom a partir do qual cabe (`zoomMin`) e o shader o esconde abaixo dele: a geometria não muda com o zoom.
          // Tabela de penas: a divisa leva a pena da função da camada (a parede em vista é outra linha), e a que não cabe no papel
          // (camada mais fina que as duas linhas) não se desenha, nem no detalhe fino.
          const camadas = paint.wall.pen ? camadasDaRegiao(p, geo.walls, c.wallIds, r.materialId, polys) : undefined;
          polys.forEach((poly, i) => {
            const eq = espessuraEquivalente(poly);
            const daCamada = linhaDaCamada(paint.wall.pen, camadas?.[i] ?? []);
            if (daCamada?.linha.papel && !divisaCabeNoPapel(eq, scale, daCamada.linha.papel.mm)) return;
            const zoomMin = fine ? undefined : zoomDaEspessura(eq, 1.6);
            if (zoomMin !== undefined && zoomMin > ZOOM_MAXIMO) return;
            for (const ring of poly) {
              const s: StrokeOp = { pts: ring, closed: true, ...paint.wall.proj, color: mix(theme.ink, fillBase, 0.35), alpha: 1, ...(zoomMin !== undefined ? { zoomMin } : {}) };
              if (daCamada) divisas.push(...comPena({ ...s, ...daCamada.linha }, daCamada.key, paint.wall));
              else wallOps.strokes.push(s);
            }
          });
        }
        if (!paint.wall.pen) contornar(c);
      }
      wallOps.strokes.push(...divisas.sort((a, b) => pesoDaLinha(a) - pesoDaLinha(b)));
      // Com a tabela de penas o contorno de cortado vem depois de todas as divisas.
      if (paint.wall.pen) for (const c of geo.clusters) contornar(c);
      // Paredes fora do corte (decisão 0013 §4): contorno; projeção acima tracejada, abaixo e "além" em linha clara.
      wallOps.strokes.push(...(view ? wallOutlineOps(view, theme, espessuraDeProjecao(paint.wall)) : []), ...tiltProjectionStrokes(geo.walls, view, hidden, theme, paint.wall.proj)); // F2.5: base e topo inclinados

      // Membranas (camadas de espessura zero): linha fina tracejada no limite entre camadas (só no fino, paredes cortadas).
      if (fine && !rp) {
        for (const [id, rw] of Object.entries(geo.walls)) {
          if (view?.cls.get(id) !== 'cut') continue;
          for (const m of rw.membranes) wallOps.strokes.push({ pts: m.pts, closed: false, ...(paint.wall.pen?.['wall.layer.membrane'] ?? paint.wall.proj), color: theme.inkSoft, alpha: 0.9, dash: [6, 3] });
        }
      }
      // Paredes sob um telhado acima do corte: o telhado cobre as linhas e os símbolos; o contorno esmaecido entra no fim.
      if (coberturaAcima.length > 0) wallOps.strokes = wallOps.strokes.filter((s) => !sobCobertura(meioDoTraco(s)));
      const antes = strokes.length;
      addOps(wallOps, paint.wall, true);
      if (disciplinaDaPlanta === 'eletrico') firmarParedes(strokes, antes, theme, scale);
    }
  }

  // Pontas com "não unir": marcador laranja discreto, para a junção esquecida desligada não passar despercebida.
  for (const w of profile.walls === 'normal' && !rp ? paredesDoNivel(p, input.levelId) : []) {
    if (hidden?.has(w.id)) continue;
    for (const [off, pt] of [[w.noJoinStart, w.a], [w.noJoinEnd, w.b]] as const) {
      if (!off || sobCobertura(pt)) continue;
      // Anel de 5 px de raio e uma diagonal: marcadores em pixels ancorados na ponta (mesmo tamanho para qualquer zoom).
      const r = 5;
      const anel = Array.from({ length: 12 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 6) * r, y: Math.sin((i * Math.PI) / 6) * r }));
      strokes.push({ ...tracoEm(pt, anel, true), widthPx: 1.4, color: theme.guide, alpha: 0.95 });
      strokes.push({ ...tracoEm(pt, [{ x: -r * 0.7, y: -r * 0.7 }, { x: r * 0.7, y: r * 0.7 }], false), widthPx: 1.4, color: theme.guide, alpha: 0.95 });
    }
  }

  // Símbolos das aberturas (fora do grosseiro): cortadas, tracejadas acima do corte, leves abaixo; as ocultas saem.
  // Cada um com o estilo da sua categoria (porta ou janela) e a espessura de corte ou de projeção.
  if (profile.openings && !rp) strokes.push(...openingSymbolStrokes(p, input.levelId, paint, theme, fillBase, detail, input.viewport.zoom, limiares, view, hidden, sobCobertura));

  // Telhados (D1): por cima das paredes e dos pisos (semitransparentes); as linhas notáveis saem por último.
  if (profile.roofs !== 'hidden') {
    const rf = roofFills(p, input.levelId, theme, input.dark, detail, v, {
      planMode: rp,
      hidden: roofHidden,
      categoryHidden: roofOff,
      showProjection: profile.roofs === 'projection' ? true : input.showRoofProjection !== false,
      projectionOnly: profile.roofs === 'projection',
      paint: paint.roof,
      classes: view?.cls,
      cutZ: view?.cutZ,
    }, scale);
    addOps(rf, paint.roof, true);
  }
  // Planta de cobertura: as paredes voltam por cima dos telhados só como contorno fino. Com parede oculta no Hide in
  // View, os clusters (que agrupam paredes da junção) não servem: o contorno sai parede a parede, só das visíveis.
  if (rp && paint.wall.visible) {
    const temParedeOculta = hidden !== undefined && Object.keys(geo.walls).some((id) => hidden.has(id));
    for (const [, w] of temParedeOculta ? Object.entries(geo.walls).filter(([id]) => !hidden?.has(id)) : []) {
      for (const ring of union(...w.layers.map((l) => l.cut)).flat()) strokes.push({ pts: ring, closed: true, ...paint.wall.proj, color: theme.inkSoft, alpha: 0.8 });
    }
    if (!temParedeOculta) for (const c of geo.clusters) for (const ring of ringsOf(c.silhouette)) strokes.push({ pts: ring, closed: true, ...paint.wall.proj, color: theme.inkSoft, alpha: 0.8 });
  }
  // Telhado acima do corte (projeção): o preenchimento quase opaco esconderia as paredes do nível. Os contornos finos,
  // tracejados e esmaecidos, voltam por cima só para o usuário localizar as paredes; a grade continua atrás dos
  // preenchimentos (não sobe com eles).
  if (!rp && view && paint.wall.visible && telhadosAcima.length > 0) {
    const cor = mix(roofEdgeColor(p, telhadosAcima[0]!, theme, input.dark, paint.roof), theme.ink, input.dark ? 0.55 : 0.25);
    const esp = espessuraDeProjecao(paint.roof);
    const sob = (s: StrokeOp): StrokeOp[] => comPena(s, 'projection', paint.roof);
    for (const w of Object.values(geo.walls)) {
      if (w.layers.length === 0) continue;
      // Só paredes que estão sob a cobertura (o meio do eixo cai na pegada do telhado).
      if (!sobCobertura({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 })) continue;
      // O contorno da parede é a união das camadas (um só traço por face), sem os preenchimentos.
      for (const ring of union(...w.layers.map((l) => l.cut)).flat()) strokes.push(...sob({ pts: ring, closed: true, ...esp, color: cor, alpha: 0.55, dash: [4, 2] }));
    }
  }

  // Projeções entre plantas (issue #64, etapa 1): a lista da planta atual desenha outras plantas do projeto só como
  // linhas, no estilo de linha escolhido. Antes das anotações e da grade; a planta de origem não encadeia as dela.
  if (!areaPlan && !rp && !input.modelOnly && input.projections !== 'off') {
    strokes.push(...projectionStrokes(p, input.levelId, input.planId, {
      viewport: input.viewport,
      theme,
      dark: input.dark,
      scale,
      ...(input.showRoofProjection === undefined ? {} : { showRoofProjection: input.showRoofProjection }),
      ...(input.lang === undefined ? {} : { lang: input.lang }),
    }, (src) => buildPlanGeometry(src)));
  }

  // Grades de eixos: por cima do modelo e por baixo das anotações; valem em todos os níveis (ver `grids.ts`).
  if (disciplinaDaPlanta === 'eletrico') esmaecerFundo(fills, strokes, theme.bg, scale);
  if (profile.grids) {
    const grades = gridOps(p, scale, input.viewport.zoom, theme, input.selection);
    strokes.push(...grades.strokes);
    labels.push(...grades.labels);
  }

  // Linhas de corte e elevação: aparecem em todas as plantas, porque o corte atravessa os níveis. Seguem a categoria
  // 'anotação' (visibilidade, cor e peso) e a escala da vista, com geometria em mm de papel.
  if (profile.sectionMarks && input.sectionMarks !== false) {
    const graphics = areaPlan ? undefined : planGraphicsOf(p, input.levelId, input.planId);
    const elevationLines = areaPlan ? areaPlan.graphics.showElevationLines !== false : graphics?.elevationLines !== false;
    const marks = sectionMarksOf(pNotas, theme, paint.annotation, scale, input.selection, { elevationLines });
    fills.push(...marks.fills);
    strokes.push(...marks.strokes);
    labels.push(...marks.labels);
  }

  // Cotas e textos do nível (decisão 0019), com o estilo da categoria 'anotação'. Na planta de área valem as
  // anotações da própria vista (ou o fallback do nível, já filtrado por `drawnAnnotations`).
  // Planta de disciplina: só as anotações dela (nunca as do nível), com as mesmas cotas, textos, detalhes, etiquetas,
  // cotas de ponto, nuvens e símbolos; as linhas de separação de ambiente continuam do nível (dado do modelo).
  const planView = areaPlan ? undefined : planViewFor(p, input.levelId, input.planId);
  const annotations = areaPlan
    ? anotacoesSemOcultos(drawnAnnotations(p, input.levelId, areaPlan), hidden)
    : planView ? anotacoesSemOcultos(drawnAnnotations(p, input.levelId, undefined, planView.id), hidden) : undefined;
  const mostrarArmaduraChamadas = areaPlan ? true : planGraphicsOf(p, input.levelId, input.planId).showArmaduraChamadas !== false;
  // Cotas, textos e etiquetas: a vegetação nunca as apaga.
  const anotacoes = new Set<object>();
  if (!input.modelOnly) {
    const notes = noteOps(pNotas, input.levelId, paint.annotation, { ink: theme.ink, select: theme.select, paper: theme.bg, selection: input.selection, dimStyle: dimensionStyleOf(p.settings), textoOculto: input.textoCotaOculto, lang: input.lang, mostrarArmaduraChamadas }, scale, v, annotations);
    // Região preenchida atrás do modelo: o preenchimento e o contorno entram antes de tudo o que já foi montado.
    if (notes.atras) {
      fills.unshift(...notes.atras.fills);
      for (const x of notes.atras.strokes) anotacoes.add(x);
      strokes.unshift(...notes.atras.strokes);
      labels.unshift(...notes.atras.labels);
    }
    fills.push(...notes.fills);
    strokes.push(...notes.strokes);
    for (const x of notes.strokes) anotacoes.add(x);
    labels.push(...notes.labels);
  }

  // Planta de disciplina: as separações de ambiente vêm do nível, na cor das anotações (como `noteOps` sem vista própria).
  if (!input.modelOnly && planView) strokes.push(...roomSeparatorStrokes(pNotas, input.levelId, paint.annotation, paint.annotation.color ?? theme.ink, new Set(input.selection), theme.select));
  // As etiquetas de elemento da planta de disciplina já saem em `noteOps` (as dela); as do nível não entram.
  if (profile.elementTags && !planView) {
    const tagged = elementTagOps(pNotas, input.levelId, paint.annotation, scale, { selection: input.selection, selectColor: theme.select, paper: theme.bg, mostrarArmaduraChamadas });
    strokes.push(...tagged.strokes);
    for (const x of tagged.strokes) anotacoes.add(x);
    labels.push(...tagged.labels);
  }

  // Etiquetas de tipo (G4) seguem a categoria 'anotação' (visibilidade e mm de papel).
  if (profile.tags && p.settings.showTags) labels.push(...wallTagLabels(p, input.levelId, paint.annotation, scale, hidden));
  // Etiquetas de portas e janelas (Tag on Placement): desligadas por padrão, ligadas ao inserir.
  // A esquadria que já tem etiqueta própria (elemento arrastável) não repete o rótulo automático.
  if (profile.tags && p.settings.showOpeningTags) labels.push(...openingTagLabels(p, input.levelId, paint.annotation, scale, hidden, new Set((planView ? planAnnotationsOf(planView).tags : (p.levels.find((l) => l.id === input.levelId)?.tags ?? [])).map((tg) => tg.hostId))));
  separateAutoLabels(labels, scale);
  if (!input.modelOnly && !areaPlan && p.settings.debugJoins) labels.push(...joinDebugLabels(p, input.levelId));
  // Objetos importados (viga, pilar, mobiliário...) e componentes (móveis), em planta: leitura fiel ao 3D.
  if (profile.generic) {
    if (paint.generic.visible) {
      for (const e of Object.values(p.elements)) {
        if (!isGeneric(e) || e.levelId !== input.levelId || hidden?.has(e.id)) continue;
        const contorno = contornoDoGenerico(e);
        if (contorno.length >= 3) strokes.push(...comPena({ pts: contorno, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.8, dash: [5, 3] }, 'hidden', paint.generic));
      }
      // CAD importado (fase 5): os traços e textos do desenho, finos e na cor de cada camada/entidade.
      const cad = cadPlanOps(semElementosOcultos(p, hidden), input.levelId, theme, style.scale);
      strokes.push(...cad.strokes);
      labels.push(...cad.labels);
    }
    // Componentes têm categoria própria por disciplina da família (adendo 1 do ADR 0060): o estilo genérico não manda
    // neles; a ocultação da categoria deles já chega por `hidden`.
    // As placas de sinalização ficam na parede acima do corte (base 1,80–2,30 m): o intervalo de vista não as esconde;
    // continuam respeitando a categoria oculta, o Hide in View e o meio-tom.
    let hiddenComponentes = hidden;
    if (hidden && view) {
      const copia = new Set(hidden);
      let mudou = false;
      for (const e of Object.values(p.elements)) {
        if (e.kind !== 'component' || !copia.has(e.id)) continue;
        if (!ehFamiliaPlacaDePlanta(p.componentFamilies?.[e.familyId]) && !ehFamiliaPreventivoComChamada(e.familyId)) continue;
        if (view.categoryHidden.has(e.id) || input.hidden?.has(e.id)) continue;
        copia.delete(e.id);
        mudou = true;
      }
      if (mudou) hiddenComponentes = copia;
    }
    const etiquetasDaVista = (() => {
      const base = etiquetasMepDe(p.settings);
      const explicitas = p.settings?.etiquetasMep;
      if (disciplinaDaPlanta === 'eletrico') {
        for (const chave of ['circuito', 'letraComando', 'tuboDn'] as const) {
          const valor = explicitas?.[chave];
          base[chave] = typeof valor === 'boolean' ? valor : true;
        }
      } else if (disciplinaDaPlanta === 'hidrossanitario') {
        const valor = explicitas?.tuboDn;
        base.tuboDn = typeof valor === 'boolean' ? valor : true;
      }
      return base;
    })();
    // Linhas da arquitetura já montadas (paredes, aberturas, guarda-corpo, ambientes): os textos das chamadas procuram
    // posição livre também em relação a elas, sem tocar no desenho delas.
    const segmentosArquitetura: Array<{ a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    for (const s of strokes) {
      if (s.zoomMin !== undefined && v.zoom < s.zoomMin) continue;
      const pts = s.pts;
      for (let k = 0; k + 1 < pts.length; k++) segmentosArquitetura.push({ a: pts[k]!, b: pts[k + 1]! });
      if (s.closed && pts.length > 2) segmentosArquitetura.push({ a: pts[pts.length - 1]!, b: pts[0]! });
    }
    const comp = componentsPlanOps(p, input.levelId, theme, hiddenComponentes, style.visual === 'shaded', detail, wire, {
      zoom: v.zoom,
      limiar: (z) => limiares.registrar(z),
      etiquetas: etiquetasDaVista,
      ...(paint.component.pen ? { penaRede: { ...paint.component.pen['mep.rede'], ...(paint.component.penTraco?.['mep.rede']?.color ? { color: paint.component.penTraco['mep.rede'].color } : {}) } } : {}),
      escala: scale,
      ...(disciplinaDaPlanta === 'eletrico' ? { eletricaLegivel: true } : {}),
      conjuntoSimbolos: conjuntoSimbolosAtivo(p, { planId: input.planId }),
      modoPlaca: planGraphicsOf(p, input.levelId, input.planId).modoPlaca ?? 'deitada',
      ...(input.planId === undefined ? {} : { planId: input.planId }),
      ...(input.lang === undefined ? {} : { lang: input.lang }),
      ...(input.placaCompleta === true ? { placaCompleta: true } : {}),
      ...(input.quadroDoPapel === undefined ? {} : { quadro: input.quadroDoPapel }),
      ...(segmentosArquitetura.length === 0 ? {} : { segmentosArquitetura }),
    }, caixasRotulosAmbiente, strokes);
    // Tabela única de penas: o fio de 1 px dos símbolos dos componentes passa a ser a linha "em vista" dos componentes (papel).
    // Os tracejados (peças ocultas) levam a linha de tracejado; as demais, a linha "em vista" dos componentes.
    const linhaDeComponente = paint.component.pen?.['component.view'];
    const compStrokes = linhaDeComponente ? comp.strokes.map((s) => (!s.papel && s.widthPx <= 1.2 ? { ...s, ...(s.dash ? paint.component.pen!.hidden : linhaDeComponente) } : s)) : comp.strokes;
    // Nome de ambiente que cairia sobre símbolo ou eletroduto da planta elétrica vai para o lado livre.
    if (comp.ambientes) reposicionarAmbientes(labels, rotulosDeAmbiente, comp.ambientes);
    fills.push(...surfaces(comp.fills)); strokes.push(...compStrokes); labels.push(...comp.labels);
    // Cor por sistema da planta (ficha M60): véu e contorno dos componentes que o filtro de sistemas da vista pinta.
    const porSistema = destaquesDeFiltroSistemas(p, input.levelId, input.planId, hidden);
    fills.push(...surfaces(porSistema.fills)); strokes.push(...porSistema.strokes);
  }

  // Vegetação do nível (0.3.0), por cima do modelo: as copas escondem o que está por baixo; paredes e o interior da
  // casa ficam na frente das plantas de fora.
  if (!rp) {
    const frente = frenteDaVegetacao(p, input.levelId, hidden, profile.walls !== 'hidden' && paint.wall.visible ? geo.clusters.flatMap((c) => c.silhouette) : null);
    const veg = vegetacaoOps(p, input.levelId, hidden, theme, input.dark, paint.vegetacao, scale, frente);
    if (!wire && paint.vegetacao.alpha === 1) esconderAtrasDasPlantas(strokes, fills, veg.cena, anotacoes);
    addOps(veg, paint.vegetacao, !rp);
  }

  // Planta de área: separador, etiquetas de ambiente, legenda e quadro por cima de tudo.
  if (areaPlan) {
    if (profile.rooms) {
      strokes.push(...roomSeparatorStrokes(pNotas, input.levelId, paint.annotation, input.dark ? '#9ca3af' : theme.inkSoft, new Set(input.selection), theme.select));
      const roomTags = areaPlanTagOps(p, areaPlan, scale, hidden, resolveRooms(p, input.levelId), input.hideLabelRoomId, input.dark, penOuMm(paint.annotation, 'dim', 0.13));
      strokes.push(...roomTags.strokes);
      labels.push(...roomTags.labels);
    }
    const legend = areaPlanLegendOps(p, areaPlan, scale, theme, input.dark);
    fills.push(...legend.fills);
    strokes.push(...legend.strokes);
    labels.push(...legend.labels);
    const table = areaPlanTableOps(p, areaPlan, scale, input.dark, input.lang);
    fills.push(...table.fills);
    strokes.push(...table.strokes);
    labels.push(...table.labels);
  }

  // Linhas finas (só na tela): os traços do modelo ficam com 1 px; o que vem depois (seleção, cursor, cotas temporárias,
  // pré-visualização e guias) mantém a largura própria.
  if (input.thinLines) {
    thinStrokes(strokes);
    thinHatches(fills);
  }
  return { fills, strokes, labels, limiares: limiares.lista() };
}


/**
 * Lista de desenho completa (geometria, sobreposição e grade), na ordem de desenho de sempre. A planta de tela não a
 * usa: separa as camadas (ver `PlanFrame`). Continua para a plotagem, o modo CPU e os testes.
 */
export function buildPlanDrawList(input: PlanInput): PlanDrawList {
  const zoom = input.viewport.zoom;
  const g = resolverZoom(buildPlanGeometry(input), zoom);
  const o = resolverZoom(buildPlanOverlay(input), zoom);
  const grid = input.showGrid ? gridStrokes(input.viewport, input.theme) : [];
  return {
    background: input.theme.bg,
    fills: [...g.fills, ...o.fills],
    strokes: [...grid, ...g.strokes, ...o.strokes],
    labels: [...g.labels, ...o.labels],
  };
}

/**
 * Lista de desenho da prancha: preenchimentos e traços resolvidos para o zoom da folha, mas rótulos ainda em papel
 * (`papel.fontMm` / `papel.desvio` em mm). Assim a folha converte o deslocamento em mm de papel, e não em pixel de tela
 * (o desvio de dois campos do rótulo de ambiente saía deslocado na prancha/PDF).
 */
export function buildPlanDrawListPapel(input: PlanInput): PlanDrawList {
  const zoom = input.viewport.zoom;
  const hw = zoom > 0 ? input.viewport.width / (2 * zoom) : 0;
  const hh = zoom > 0 ? input.viewport.height / (2 * zoom) : 0;
  const quadroDoPapel = zoom > 0
    ? { minX: input.viewport.cx - hw, minY: input.viewport.cy - hh, maxX: input.viewport.cx + hw, maxY: input.viewport.cy + hh }
    : undefined;
  const gOps = buildPlanGeometry({ ...input, placaCompleta: true, ...(quadroDoPapel ? { quadroDoPapel } : {}) });
  const oOps = buildPlanOverlay(input);
  const g = resolverZoom({ ...gOps, strokes: marcadoresNoPapel(gOps.strokes), labels: [] }, zoom);
  const o = resolverZoom({ ...oOps, strokes: marcadoresNoPapel(oOps.strokes), labels: [] }, zoom);
  const grid = input.showGrid ? gridStrokes(input.viewport, input.theme) : [];
  return {
    background: input.theme.bg,
    fills: [...g.fills, ...o.fills],
    strokes: [...grid, ...g.strokes, ...o.strokes],
    labels: [...gOps.labels, ...oOps.labels],
  };
}

export { elevationFrameBox, levelBox, levelFrameBox, obraFrameBox } from './molduraDoNivel.ts';
