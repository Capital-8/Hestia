import { unitsOf, type Apresentacao, type GraphicsCategory, type Id, type Project, type ResolvedUnits, type SubelementoCortina } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { ResolvedLevel, ResolvedRoof } from '@hestia/engine';
import type { Inference, PreviewItem } from '@hestia/tools';
import type { SketchDraft, SketchResult } from '@hestia/geom';
import type { Viewport } from '../viewport.ts';
import { effectiveGridStep, gridCovers, gridLayer, type GridLayer } from './grid.ts';
import type { PlanSlot, PlanScene } from './gpuPlan.ts';
import { buildPlanGeometry, buildPlanHoverOverlay, buildPlanLiveOverlay, buildPlanScreenOverlay, planBelowOf, planGeometrySelection } from './build.ts';
import { buildPlanGuardaCorpo } from './guardaCorpoCamada.ts';
import { buildPlanMassa } from './massaCamada.ts';
import { temMassaNoProjeto } from './massa.ts';
import { telhadosDoNivel } from './resolucao.ts';
import { assinaturaDeZoom } from './limiares.ts';
import { resolverRotulos, resolverZoom } from './zoomOps.ts';
import { dimPlanOps } from './dim.ts';
import { sketchOps, type SketchSelectionBox } from './sketch.ts';
import type { FillOp, LabelOp, PlanDrawList, PlanOps, PlanTheme, StrokeOp } from './types.ts';
import type { Lang } from '../i18n.ts';
import { contadores } from '../perf/registro.ts';
import { mapaCorteAterroLigado, servicoCortina, servicoGuardaCorpo, servicoMassa, servicoTerreno, ServicoGuardaCorpo, temCortina, temTerreno } from '@hestia/engine';
import { versoesDaPlanta } from './versoesPlanta.ts';
import type { ArmadurasPlantaOptions } from './armadurasPlanta.ts';

/** Esboço do perímetro em edição (só na planta): o rascunho, a validação dele, a linha sob o cursor e a caixa de seleção. */
export interface PlanSketch {
  draft: SketchDraft;
  result: SketchResult;
  hover: string | null;
  /** Caixa da janela de seleção em arraste, desenhada sobre o esboço. */
  box?: SketchSelectionBox | null;
}

/** Estado da planta que o quadro lê: o projeto, o nível, a vista e as opções; `version` é a versão do projeto. */
export interface PlanViewState {
  project: Project;
  version: number;
  levelId: Id;
  v: Viewport;
  theme: PlanTheme;
  dark: boolean;
  gpu: boolean;
  showGrid: boolean;
  /** Pavimento de referência escolhido (null = o de baixo, automático). */
  underlayLevel?: string | null;
  showUnderlay: boolean;
  showRoofProjection: boolean;
  thinLines: boolean;
  selection: Id[];
  /** Fluxo dos circuitos do quadro (ficha elet-quadro-fluxo): circuito/disjuntor destacado. */
  circuitoDestaque?: Id | null;
  moduloDestaque?: { quadroId: Id; moduloId: Id } | null;
  hover: Id | null;
  /** Parede em conflito (decisão 0044), realçada em amarelo na camada de hover. */
  aviso?: Id | null;
  /** Subelemento da parede cortina selecionada (linha, segmento ou célula), destacado na camada de seleção. */
  subelemento?: SubelementoCortina | null;
  preview: PreviewItem[];
  inference: Inference | null;
  /** Elementos ocultos nesta vista (Hide in View + temporário). */
  hidden?: ReadonlySet<Id>;
  /** Elementos em meio-tom nesta vista (tom `halftone` da disciplina, decisão 0060 §4.3). */
  halftone?: ReadonlySet<Id>;
  /** Elementos que o modo Reveal mostra com borda azul. */
  revealed?: ReadonlySet<Id>;
  /** Apresentação da disciplina de trabalho por categoria (tom, clareamento e opacidade); ausente = desenho de hoje. */
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
  /** Resolução do nível (o app a guarda em cache). */
  resolve: (id: Id) => ResolvedLevel;
  /** Esboço do perímetro em edição, desenhado sobre a planta (ausente fora do modo). */
  sketch?: PlanSketch | null;
  /**
   * Planta de cobertura (`roofPlanMode`): a geometria lê o nível resolvido (sem intervalo de vista) e os telhados de todos
   * os níveis abaixo. As chaves incluem o modo, então trocar entre piso e cobertura refaz as camadas.
   */
  roofPlanMode?: boolean;
  /** Planta de área ativa (ausente = planta normal). */
  areaPlan?: import('@hestia/model').AreaPlan;
  /** Planta de disciplina ativa (`PlanView` adicional do nível, decisão 0060); ausente = planta padrão. Ignorada com `areaPlan`. */
  planId?: Id;
  /** Rótulo em arraste (fantasma). */
  tagGhost?: { roomId: Id; at: Vec2; rotation?: number };
  /** Idioma dos textos fixos da planta (repassado ao `PlanInput`). Padrão `'pt'`. */
  lang?: Lang;
  /** Cotas cujo texto some na planta enquanto a caixa de valor delas está aberta (repassado ao `PlanInput`). */
  textoCotaOculto?: ReadonlySet<Id>;
  /** Armaduras na planta (mesmo modo global do 3D/cortes: `off`/`sobrepor`/`isolar`). */
  armaduras?: ArmadurasPlantaOptions;
}

/** Resolução vazia do nível atual: a planta normal não a lê (ver `planFrameUpdateOf`). */
export function resolucaoVazia(levelId: Id): ResolvedLevel {
  return { levelId, walls: {}, clusters: [] };
}

/**
 * Atualização do quadro a partir do estado da planta: as chaves (a geometria só depende do que ela lê; a sobreposição, do
 * que aparece sobre ela) e as funções que refazem cada camada, chamadas só quando a chave muda.
 */
export function planFrameUpdateOf(s: PlanViewState): PlanFrameUpdate {
  const { project: p, levelId, v, theme, dark } = s;
  const lang = s.lang ?? 'pt';
  const rp = s.roofPlanMode === true;
  const planId = s.areaPlan ? undefined : s.planId;
  const geoSel = planGeometrySelection(p, levelId, s.selection, s.areaPlan, planId);
  // A planta normal não usa a resolução do nível atual: `planViewOf` refaz a geometria com o corte (ver `planContext`).
  // Só a planta de cobertura lê `resolved`: o nível atual é resolvido só quando ela é desenhada, nunca na planta de piso.
  // O nível de baixo continua resolvido apenas quando a geometria é refeita (ver `planBelowOf`).
  const area = s.areaPlan !== undefined;
  // A planta de disciplina entra na chave: duas plantas do mesmo nível nunca reaproveitam as camadas uma da outra.
  const areaKey = (area ? `${JSON.stringify(s.areaPlan)}|${s.tagGhost?.roomId ?? ''}` : '') + (planId ? `|pv:${planId}` : '');
  // A planta de área usa as MESMAS sobreposições da planta de piso. Ela bloqueia as ferramentas de modelo
  // (`AREA_PLAN_TOOLS`), mas o `select` ainda move o elemento selecionado; por isso mantém destaque, alças e fantasmas
  // iguais aos do piso. Se o select virar somente leitura, suprimir as alças de modelo aqui.
  const armKey = s.armaduras && s.armaduras.modo !== 'off' ? `${s.armaduras.modo}:${s.armaduras.cores ? JSON.stringify(s.armaduras.cores) : ''}` : '';
  const base = { project: p, levelId, viewport: v, theme, dark, showGrid: s.showGrid, thinLines: s.thinLines, showRoofProjection: s.showRoofProjection, roofPlanMode: rp, areaPlan: s.areaPlan, planId, tagGhost: s.tagGhost, hidden: s.hidden, halftone: s.halftone, revealed: s.revealed, apresentacoes: s.apresentacoes, lang, subelemento: s.subelemento ?? null, textoCotaOculto: s.textoCotaOculto, circuitoDestaque: s.circuitoDestaque ?? null, moduloDestaque: s.moduloDestaque ?? null, ...(s.armaduras ? { armaduras: s.armaduras } : {}) };
  // A apresentação por categoria muda cores e alphas do desenho (clareamento/opacidade): entra nas chaves das camadas.
  const apsKey = s.apresentacoes ? JSON.stringify(s.apresentacoes) : '';
  // Guarda-corpo e massa têm camada e chave próprias: os ocultos/revelados deles ficam fora da chave do resto da planta, e a versão do projeto
  // que a geometria vê não muda quando só um deles muda (ver `versoesDaPlanta`).
  const ehGuarda = (id: Id): boolean => p.elements[id]?.kind === 'railing';
  const ehMassa = (id: Id): boolean => p.elements[id]?.kind === 'mass';
  const idsDe = (c: ReadonlySet<Id> | undefined, filtro: (id: Id) => boolean): string => (c?.size ? [...c].filter(filtro).sort().join(',') : '');
  // O meio-tom entra na chave: o conjunto dele muda o que a camada desenha (atenuado em vez de normal).
  const par = (filtro: (id: Id) => boolean): string => {
    const h = idsDe(s.hidden, filtro);
    const r = idsDe(s.revealed, filtro);
    const t = idsDe(s.halftone, filtro);
    const hr = h || r ? `${h}|${r}` : '';
    return t ? `${hr}|h:${t}` : hr;
  };
  const visKey = par((id) => !ehGuarda(id));
  const visGuarda = par(ehGuarda);
  const visMassa = par(ehMassa);
  const versoes = versoesDaPlanta(p);
  const temGuarda = ServicoGuardaCorpo.temGuardaCorpo(p);
  // Sem guarda-corpo no projeto a camada é vazia e a chave não muda (nem a prontidão do kernel entra).
  const guardaKey = temGuarda ? `${versoes.global}|${versoes.porNivel.get(levelId) ?? 0}|${levelId}|${modo0(rp)}|${dark}|${lang}|${servicoGuardaCorpo().pronto()}|${s.areaPlan ? 'area' : ''}|${planId ?? ''}|${visGuarda}|${apsKey}` : `vazio|${levelId}|${modo0(rp)}`;
  // Massas: camada própria. Sem massa no projeto a chave não muda (nem a prontidão do kernel entra); com massa, muda com elas, com a vista e com o kernel.
  const massaKey = temMassaNoProjeto(p) ? `${versoes.massa}|${levelId}|${modo0(rp)}|${dark}|${lang}|${servicoMassa().pronto()}|${s.areaPlan ? 'area' : ''}|${planId ?? ''}|${visMassa}|${apsKey}` : `vazio|${levelId}|${modo0(rp)}`;
  // Uma resolução por atualização, mesmo com as camadas de sobreposição sendo refeitas na mesma passagem.
  let resolvida: ResolvedLevel | null = null;
  const resolvido = (): ResolvedLevel => (rp ? (resolvida ??= s.resolve(levelId)) : resolucaoVazia(levelId));
  // O modo de cobertura entra nas chaves: sem isso, trocar piso e cobertura do mesmo nível reaproveitaria as camadas antigas.
  const modo = rp ? 'cobertura' : 'piso';
  return {
    v,
    theme,
    gpu: s.gpu,
    showGrid: s.showGrid,
    geometryKey: `${versoes.resto}|${temCortina(p) ? servicoCortina().pronto() : '-'}|${temTerreno(p) ? `${servicoTerreno().pronto()}${mapaCorteAterroLigado() ? 'm' : ''}` : '-'}|${levelId}|${modo}|${dark}|${lang}|${s.showUnderlay}|${s.underlayLevel ?? ''}|${s.showRoofProjection}|${s.sketch ? 'dim' : ''}|${geoSel.join(',')}|${s.tagGhost?.roomId ?? ''}|${areaKey}|${visKey}|${apsKey}|t:${idsDe(s.textoCotaOculto, () => true)}|a:${armKey}`,
    guardaKey,
    massaKey,
    // Três chaves de sobreposição: a seleção, o alvo do cursor e a camada viva (prévia, guias e captura). Cursor e
    // pré-visualização não refazem os destaques da seleção, e o hover não refaz a geometria do nível.
    overlayKey: `${s.version}|${levelId}|${modo}|${dark}|${lang}|${s.selection.join(',')}|${s.circuitoDestaque ?? ''}|${s.moduloDestaque ? `${s.moduloDestaque.quadroId}:${s.moduloDestaque.moduloId}` : ''}|${areaKey}|${visKey}|${JSON.stringify(s.subelemento ?? null)}|${s.subelemento ? servicoCortina().pronto() : ''}`,
    hoverKey: `${s.version}|${levelId}|${modo}|${dark}|${lang}|${s.selection.join(',')}|${s.hover ?? ''}|${s.aviso ?? ''}|${areaKey}|${visKey}`,
    liveKey: `${JSON.stringify(s.preview)}|${JSON.stringify(s.inference)}|${sketchKey(s.sketch, v.zoom)}|${JSON.stringify(s.tagGhost ?? null)}|${areaKey}|${lang}`,
    // Só a geometria lê o nível de baixo: as referências são resolvidas apenas quando ela é refeita.
    geometry: () => {
      // A planta de área tem a sua própria opção de subpavimento; a planta de piso usa a opção global da vista.
      const showUnderlay = s.areaPlan ? s.areaPlan.graphics.showBelowLevel : s.showUnderlay;
      const abaixo = planBelowOf(p, levelId, s.resolve, showUnderlay, s.underlayLevel);
      // Cobertura: os telhados de todos os níveis abaixo (`planBelowOf` só dá os do pavimento de referência).
      const telhados = rp ? { belowRoofs: telhadosDosNiveisAbaixo(p, levelId) } : {};
      const g = buildPlanGeometry({ ...base, guardaCorpo: 'sem', massa: 'sem', hideLabelRoomId: s.tagGhost?.roomId, resolved: resolvido(), ...abaixo, ...telhados, selection: geoSel, hover: null, preview: [], inference: null });
      // Com o esboço de perímetro aberto, o resto do desenho fica em cinza bem claro e as linhas do esboço se destacam.
      return s.sketch ? dimPlanOps(g, theme.bg) : g;
    },
    guarda: () => {
      const g = buildPlanGuardaCorpo({ ...base, resolved: resolucaoVazia(levelId), below: null, selection: [], hover: null, preview: [], inference: null });
      return s.sketch ? dimPlanOps(g, theme.bg) : g;
    },
    massa: () => buildPlanMassa({ ...base, resolved: resolucaoVazia(levelId), below: null, selection: [], hover: null, preview: [], inference: null }),
    overlay: () => buildPlanScreenOverlay({ ...base, resolved: resolvido(), below: null, selection: s.selection, hover: null, preview: [], inference: null }),
    hover: () => buildPlanHoverOverlay({ ...base, resolved: resolvido(), below: null, selection: s.selection, hover: s.hover, aviso: s.aviso ?? null, preview: [], inference: null }),
    live: () => comEsboco(buildPlanLiveOverlay({ ...base, resolved: resolvido(), below: null, selection: s.selection, hover: null, preview: s.preview, inference: s.inference }), s.sketch, theme, v, unitsOf(p)),
  };
}

/** Modo da planta nas chaves (piso ou cobertura). */
const modo0 = (rp: boolean): string => (rp ? 'cobertura' : 'piso');

/** Telhados de todos os níveis abaixo do atual (planta de cobertura). Sem níveis abaixo, nenhum. */
function telhadosDosNiveisAbaixo(p: Project, levelId: Id): ResolvedRoof[] {
  const i = p.levels.findIndex((l) => l.id === levelId);
  return p.levels.slice(0, Math.max(0, i)).flatMap((l) => telhadosDoNivel(p, l.id));
}

/** Chave do esboço na sobreposição: conteúdo e zoom (as linhas dos arcos e o balão dependem do zoom); vazia fora do modo. */
function sketchKey(sk: PlanSketch | null | undefined, zoom: number): string {
  return sk ? `${zoom}|${JSON.stringify(sk)}` : '';
}

/** Junta as operações do esboço à sobreposição da planta (sem esboço, a sobreposição sai como está). */
function comEsboco(o: PlanOps, sk: PlanSketch | null | undefined, theme: PlanTheme, v: Viewport, units: ResolvedUnits): PlanOps {
  if (!sk) return o;
  const k = sketchOps(sk.draft, sk.result, theme, v, sk.hover, sk.box ?? null, units);
  return { fills: [...o.fills, ...k.fills], strokes: [...o.strokes, ...k.strokes], labels: [...o.labels, ...k.labels] };
}

/** O que a cena da planta precisa de uma vez: as chaves dizem quando cada camada muda; as funções a refazem. */
export interface PlanFrameUpdate {
  v: Viewport;
  theme: PlanTheme;
  /** Desenha na cena da GPU. Sem ela (modo CPU) as chaves e as camadas em memória continuam valendo. */
  gpu: boolean;
  showGrid: boolean;
  /** Pavimento de referência escolhido (null = o de baixo, automático). */
  underlayLevel?: string | null;
  /**
   * Chave da geometria do nível: projeto, nível, tema, opções de vista e o que a geometria lê da seleção (só as cotas e as
   * linhas/regiões de detalhe). Pan, zoom, cursor, ferramenta e a maior parte da seleção ficam fora dela. O zoom só refaz a
   * geometria quando passa de um limiar de detalhe (interface entre materiais): ver `PlanOps.limiares` e `assinaturaDeZoom`.
   */
  geometryKey: string;
  /**
   * Chave da camada dos guarda-corpos (própria, para a geometria do nível não ser refeita quando só um guarda-corpo muda): os guarda-corpos do
   * nível, as escadas e rampas hospedeiras, a vista, a visibilidade deles e a prontidão do kernel. Editar paredes não a muda.
   */
  guardaKey?: string;
  /** Chave da camada das massas (própria): as massas do projeto, a vista delas e a prontidão do kernel. Editar paredes não a muda. */
  massaKey?: string;
  /**
   * Chave da sobreposição de seleção: projeto, nível, tema e seleção. Pan, zoom, cursor, prévia e ferramenta ficam fora
   * dela. Hover tem chave própria (`hoverKey`) e a camada viva (cursor, prévia, captura) tem `liveKey`.
   */
  overlayKey: string;
  /** Chave do realce do alvo sob o cursor: seleção + hover (o hover não refaz a sobreposição de seleção). */
  hoverKey?: string;
  /** Chave da camada viva: pré-visualização, inferência/captura e esboço (o cursor não refaz seleção nem hover). */
  liveKey?: string;
  geometry: () => PlanOps;
  guarda?: () => PlanOps;
  massa?: () => PlanOps;
  overlay: () => PlanOps;
  hover?: () => PlanOps;
  live?: () => PlanOps;
}

/** Cena que recebe as camadas (a GPU da planta). */
export type PlanSceneSink = Pick<PlanScene, 'setSlot' | 'setBackground'>;

const EMPTY: PlanOps = { fills: [], strokes: [], labels: [] };

/** Mesma vista (centro, zoom e tamanho); `null` só é igual a `null`. */
export function sameView(a: Viewport | null, b: Viewport | null): boolean {
  if (a === null || b === null) return a === b;
  return a.cx === b.cx && a.cy === b.cy && a.zoom === b.zoom && a.width === b.width && a.height === b.height;
}

/** Dois conjuntos de rótulos com o mesmo conteúdo (texto, posição e estilo), na mesma ordem. */
const samePapel = (a: LabelOp['papel'], b: LabelOp['papel']): boolean =>
  a === b || (!!a && !!b && a.escala === b.escala && a.fontMm === b.fontMm && a.widthMm === b.widthMm && a.desvio?.mm === b.desvio?.mm && a.desvio?.ux === b.desvio?.ux && a.desvio?.uy === b.desvio?.uy);

export function sameLabels(a: readonly LabelOp[], b: readonly LabelOp[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.at.x !== y.at.x || x.at.y !== y.at.y || x.text !== y.text || x.dx !== y.dx || x.dy !== y.dy || x.color !== y.color) return false;
    if (x.tone !== y.tone || x.fontPx !== y.fontPx || x.rotation !== y.rotation || x.center !== y.center || !samePapel(x.papel, y.papel)) return false;
    if (x.widthPx !== y.widthPx || x.bold !== y.bold || x.italic !== y.italic || x.underline !== y.underline || x.align !== y.align) return false;
    if (x.whiteSpace !== y.whiteSpace || x.selected !== y.selected || x.limitarAoQuadro !== y.limitarAoQuadro) return false;
    if (x.maskColor !== y.maskColor || x.maskBorderColor !== y.maskBorderColor || x.maskBoundary?.length !== y.maskBoundary?.length) return false;
    if (x.maskBoundary && y.maskBoundary && x.maskBoundary.some((p, j) => p.x !== y.maskBoundary![j]!.x || p.y !== y.maskBoundary![j]!.y)) return false;
  }
  return true;
}

/** Faixas de zoom guardadas por chave de geometria (a mais antiga sai primeiro). */
const TETO_FAIXAS_DE_ZOOM = 8;

/**
 * Quadro da planta: decide, a cada atualização, quais camadas da cena refazer. A geometria do nível só é refeita quando
 * a sua chave muda; a seleção, o hover e a camada viva têm chaves próprias (cursor e prévia não tocam os destaques da
 * seleção), e a grade só é refeita quando o passo (que sai do zoom) ou a área coberta mudam. Pan dentro da área coberta
 * não refaz nenhuma camada: só a câmera (feita por quem chama).
 */
export class PlanFrame {
  private geomKey: string | null = null;
  private guardKey: string | null = null;
  private massaKey: string | null = null;
  private guardaLinhas: PlanOps = EMPTY;
  private massaLinhas: PlanOps = EMPTY;
  private ovKey: string | null = null;
  private hovKey: string | null = null;
  private livKey: string | null = null;
  private gridKey: string | null = null;
  private grid: GridLayer | null = null;
  private gridOn = false;
  private geom: PlanOps = EMPTY;
  private guard: PlanOps = EMPTY;
  private ov: PlanOps = EMPTY;
  private hov: PlanOps = EMPTY;
  private liv: PlanOps = EMPTY;
  private bg: string | null = null;
  /** Rótulos da planta (geometria e sobreposições) no zoom corrente. Trocam de referência só quando o conteúdo muda. */
  private labelsValue: LabelOp[] = [];
  /** Rótulos sem o zoom aplicado (medidas em papel), na ordem de desenho. */
  private labelsLivres: LabelOp[] = [];
  /** Limiares de detalhe da geometria atual e a assinatura do zoom em que ela foi feita. */
  private limiares: number[] = [];
  private assinatura = 0;
  /** Geometrias já montadas para a chave atual, uma por faixa de zoom: voltar a uma faixa não refaz o desenho. */
  private faixas: { geom: PlanOps; limiares: number[]; assinatura: number }[] = [];
  /** Zoom do último quadro e o dos rótulos resolvidos. */
  private zoom = Number.NaN;
  private zoomRotulos = Number.NaN;
  /** Camadas resolvidas para o zoom (modo CPU e conferência), guardadas por camada e zoom. */
  private resolvidas: { guard: PlanOps; geom: PlanOps; ov: PlanOps; hov: PlanOps; liv: PlanOps; zoom: number; guardRes: PlanOps; geomRes: PlanOps; ovRes: PlanOps; hovRes: PlanOps; livRes: PlanOps } | null = null;

  constructor(private readonly scene: PlanSceneSink) {}

  /** Rótulos atuais. Mesma referência enquanto o conteúdo não muda: quem exibe compara por ela. */
  get labels(): LabelOp[] {
    return this.labelsValue;
  }

  /** Esquece o que está na cena (por exemplo ao sair da vista de corte): o próximo quadro refaz tudo. */
  reset(): void {
    this.geomKey = null;
    this.guardKey = null;
    this.guard = EMPTY;
    this.ovKey = null;
    this.hovKey = null;
    this.livKey = null;
    this.gridKey = null;
    this.grid = null;
    this.gridOn = false;
    this.geom = EMPTY;
    this.ov = EMPTY;
    this.hov = EMPTY;
    this.liv = EMPTY;
    this.bg = null;
    this.labelsValue = [];
    this.labelsLivres = [];
    this.limiares = [];
    this.assinatura = 0;
    this.faixas = [];
    this.zoom = Number.NaN;
    this.zoomRotulos = Number.NaN;
    this.resolvidas = null;
  }

  /**
   * Indica se a mudança de câmera `v` pode ser aplicada só movendo a câmera (sem recomputar `planFrameUpdateOf`):
   * geometria já montada, mesmo fundo/grade, mesmo passo de grade, área da grade ainda cobre `v` e nenhum limiar de
   * detalhe de zoom foi cruzado.
   */
  podeApenasMoverCamera(v: Viewport, showGrid: boolean, bg: string, theme: Pick<PlanTheme, 'gridMinor' | 'gridMajor' | 'inkSoft'>): boolean {
    if (this.geomKey === null || this.bg !== bg || this.gridOn !== showGrid) return false;
    if (assinaturaDeZoom(this.limiares, v.zoom) !== this.assinatura) return false;
    if (showGrid) {
      const gk = `${effectiveGridStep(v.zoom, v.gridStep)}|${theme.gridMinor}|${theme.gridMajor}|${theme.inkSoft}`;
      if (this.grid === null || this.gridKey !== gk || !gridCovers(this.grid, v)) return false;
    }
    return true;
  }

  /** Atualiza apenas o zoom dos rótulos já montados (caminho rápido de câmera, sem refazer camadas). */
  atualizarRotulosDoZoom(zoom: number): void {
    this.zoom = zoom;
    if (this.zoomRotulos === zoom) return;
    this.zoomRotulos = zoom;
    const next = resolverRotulos(this.labelsLivres, zoom);
    if (!sameLabels(this.labelsValue, next)) this.labelsValue = next === this.labelsLivres ? [...next] : next;
  }

  update(u: PlanFrameUpdate): void {
    const { v, theme } = u;
    const sink = u.gpu ? this.scene : null;
    if (this.bg !== theme.bg) {
      this.bg = theme.bg;
      sink?.setBackground(theme.bg);
    }

    // Grade: o que muda com o zoom é o passo (e o tamanho dos pontinhos, que é em pixels). Enquanto o passo e a área
    // coberta não mudam, o zoom não a refaz: as linhas têm 1 px no shader e os pontos são marcadores em pixels.
    this.gridOn = u.showGrid;
    if (!u.showGrid) {
      if (this.gridKey !== null) this.setSlot(sink, 'grid', [], [], v);
      this.gridKey = null;
      this.grid = null;
    } else {
      const gk = `${effectiveGridStep(v.zoom, v.gridStep)}|${theme.gridMinor}|${theme.gridMajor}|${theme.inkSoft}`;
      if (this.grid === null || this.gridKey !== gk || !gridCovers(this.grid, v)) {
        this.grid = gridLayer(v, theme);
        this.gridKey = gk;
        this.setSlot(sink, 'grid', this.grid.fills, this.grid.strokes, v);
        contadores.contarRebuild('grade');
      }
    }

    this.zoom = v.zoom;
    let labelsChanged = false;
    // A geometria é refeita quando a chave muda ou quando o zoom passa de um limiar de detalhe (interface entre materiais).
    if (u.geometryKey !== this.geomKey || assinaturaDeZoom(this.limiares, v.zoom) !== this.assinatura) {
      if (u.geometryKey !== this.geomKey) this.faixas = [];
      this.geomKey = u.geometryKey;
      // Entre dois limiares a geometria é a mesma, então a faixa já montada vale enquanto a chave não muda.
      const pronta = this.faixas.findIndex((f) => assinaturaDeZoom(f.limiares, v.zoom) === f.assinatura);
      if (pronta >= 0) {
        const faixa = this.faixas.splice(pronta, 1)[0]!;
        this.faixas.push(faixa);
        this.geom = faixa.geom;
        this.limiares = faixa.limiares;
        this.assinatura = faixa.assinatura;
      } else {
        this.geom = u.geometry();
        this.limiares = this.geom.limiares ?? [];
        this.assinatura = assinaturaDeZoom(this.limiares, v.zoom);
        this.faixas.push({ geom: this.geom, limiares: this.limiares, assinatura: this.assinatura });
        if (this.faixas.length > TETO_FAIXAS_DE_ZOOM) this.faixas.shift();
        contadores.contarRebuild('geometria');
      }
      this.setSlot(sink, 'fillsBase', this.geom.fills, [], v);
      this.setSlot(sink, 'strokesBase', [], this.geom.strokes, v);
      labelsChanged = true;
    }
    // Guarda-corpos e massas: camadas e chaves próprias, só linhas (sem rótulos). Dividem o slot de linhas acima da geometria; `this.guard` é a
    // união das duas listas (o modo CPU também a lê).
    let linhasAcima = false;
    if (u.guardaKey !== undefined && u.guardaKey !== this.guardKey) {
      this.guardKey = u.guardaKey;
      this.guardaLinhas = u.guarda?.() ?? EMPTY;
      linhasAcima = true;
      contadores.contarRebuild('guardaCorpo');
    }
    if (u.massaKey !== undefined && u.massaKey !== this.massaKey) {
      this.massaKey = u.massaKey;
      this.massaLinhas = u.massa?.() ?? EMPTY;
      linhasAcima = true;
      contadores.contarRebuild('massa');
    }
    if (linhasAcima) {
      this.guard = { fills: [...this.guardaLinhas.fills, ...this.massaLinhas.fills], strokes: [...this.guardaLinhas.strokes, ...this.massaLinhas.strokes], labels: [...this.guardaLinhas.labels, ...this.massaLinhas.labels] };
      this.setSlot(sink, 'strokesGuarda', [], this.guard.strokes, v);
    }
    // Seleção, hover e camada viva: três chaves e três pares de lotes. Rótulos iguais aos de antes mantêm a referência.
    if (u.overlayKey !== this.ovKey) {
      this.ovKey = u.overlayKey;
      const next = u.overlay();
      this.setSlot(sink, 'fillsSel', next.fills, [], v);
      this.setSlot(sink, 'strokesSel', [], next.strokes, v);
      contadores.contarRebuild('sobreposicao');
      const same = sameLabels(this.ov.labels, next.labels);
      if (!same) labelsChanged = true;
      this.ov = { fills: next.fills, strokes: next.strokes, labels: same ? this.ov.labels : next.labels };
    }
    if (u.hoverKey !== undefined && u.hoverKey !== this.hovKey) {
      this.hovKey = u.hoverKey;
      const next = u.hover?.() ?? EMPTY;
      this.setSlot(sink, 'fillsHover', next.fills, [], v);
      this.setSlot(sink, 'strokesHover', [], next.strokes, v);
      contadores.contarRebuild('sobreposicao');
      const same = sameLabels(this.hov.labels, next.labels);
      if (!same) labelsChanged = true;
      this.hov = { fills: next.fills, strokes: next.strokes, labels: same ? this.hov.labels : next.labels };
    }
    if (u.liveKey !== undefined && u.liveKey !== this.livKey) {
      this.livKey = u.liveKey;
      const next = u.live?.() ?? EMPTY;
      this.setSlot(sink, 'fillsLive', next.fills, [], v);
      this.setSlot(sink, 'strokesLive', [], next.strokes, v);
      contadores.contarRebuild('sobreposicao');
      const same = sameLabels(this.liv.labels, next.labels);
      if (!same) labelsChanged = true;
      this.liv = { fills: next.fills, strokes: next.strokes, labels: same ? this.liv.labels : next.labels };
    }
    if (labelsChanged) this.labelsLivres = [...this.geom.labels, ...this.ov.labels, ...this.hov.labels, ...this.liv.labels];
    // Os rótulos levam as medidas em papel; a fonte e o deslocamento em px saem aqui, com o zoom do quadro.
    if (labelsChanged || this.zoomRotulos !== v.zoom) {
      this.zoomRotulos = v.zoom;
      const next = resolverRotulos(this.labelsLivres, v.zoom);
      if (!sameLabels(this.labelsValue, next)) this.labelsValue = next === this.labelsLivres ? [...next] : next;
    }
  }

  /** Lista de desenho completa (para o modo CPU e para a conferência): mesma ordem de desenho da cena. */
  drawList(theme: PlanTheme): PlanDrawList {
    // Faixas e marcadores saem do zoom do último quadro; o resultado fica guardado enquanto as camadas e o zoom não mudam.
    let r = this.resolvidas;
    if (!r || r.guard !== this.guard || r.geom !== this.geom || r.ov !== this.ov || r.hov !== this.hov || r.liv !== this.liv || r.zoom !== this.zoom) {
      r = {
        guard: this.guard, geom: this.geom, ov: this.ov, hov: this.hov, liv: this.liv, zoom: this.zoom,
        guardRes: resolverZoom(this.guard, this.zoom), geomRes: resolverZoom(this.geom, this.zoom), ovRes: resolverZoom(this.ov, this.zoom), hovRes: resolverZoom(this.hov, this.zoom), livRes: resolverZoom(this.liv, this.zoom),
      };
      this.resolvidas = r;
    }
    return {
      background: theme.bg,
      fills: [...r.geomRes.fills, ...r.ovRes.fills, ...r.hovRes.fills, ...r.livRes.fills],
      strokes: [...(this.gridOn && this.grid ? this.grid.strokes : []), ...r.guardRes.strokes, ...r.geomRes.strokes, ...r.ovRes.strokes, ...r.hovRes.strokes, ...r.livRes.strokes],
      labels: this.labelsValue,
    };
  }

  private setSlot(sink: PlanSceneSink | null, slot: PlanSlot, fills: FillOp[], strokes: StrokeOp[], v: Viewport): void {
    sink?.setSlot(slot, fills, strokes, v);
  }
}
