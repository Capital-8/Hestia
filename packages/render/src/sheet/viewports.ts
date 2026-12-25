import { areaTableAllRows, efeitosDoFiltro, filtroDaVista, levelAreaSummary, prepararKernelEmNode, resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { DEFAULT_DISCIPLINE, acharPlantaIncendio, areaPlanOf, disciplineOfElement, hiddenElementIdsOf, isComponent, levelGraphicsOf, planAnnotationIds, planGraphicsOf, planHiddenOf, planOf, planOwnsAnnotations, planViewFor, sectionAnnotationsOf, sectionGraphicsOf, sectionLineOf, unitsOf, ehCategoriaDeArquitetura, familiaDaBiblioteca, type Id, type Project, type SectionAnnotations, type SheetViewport, type SheetViewSource, type ViewHidden } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { buildPlanDrawListPapel, levelBox } from '../plan/build.ts';
import { apresentacoesDaDisciplinaNoDesenho, tonsDaDisciplinaNoDesenho } from '../plan/disciplinaNoDesenho.ts';
import { annotationsOfLevel } from '../plan/notes.ts';
import { LIGHT } from '../plan/types.ts';
import { buildColumnSectionDrawList, buildSectionDrawList, sectionBox } from '../section/build.ts';
import type { SectionArmadurasOptions } from '../section/armaduras.ts';
import { projetarSecaoHorizontalPilar } from '../armaduras/secaoPilar.ts';
import { partsOf, toPaper, viewMappingOf } from './convert.ts';
import { viewportModelPoint } from './anchor.ts';
import { eletricosForaDoPreventivo } from './preventivo/redeNaFolha.ts';
import { computeSectionCached, emPranchaDeArquitetura } from './partsCache.ts';
import { paperTableHeightMm, paperTablePartsOf, type PaperTableRow } from './paperTable.ts';
import { emptyParts, type ViewportParts } from './types.ts';
import { fmtNumLang as fmtNum, t, type Lang } from '../i18n.ts';

/**
 * Projeto com a escala da vista da prancha: os gráficos do nível (ou do corte) passam a usar a escala da própria vista,
 * então os pesos (`lineWeightMm`) e o detalhe saem da escala escolhida na prancha, não da do nível. A escala vai na
 * cópia certa: `PlanView.graphics` da planta de disciplina (decisão 0060 §6), `Level.graphics` na padrão.
 */
function withSheetScale(p: Project, view: SheetViewSource, scale: number): Project {
  if (view.kind === 'plan') {
    const pv = planViewFor(p, view.levelId, view.planId);
    if (pv) {
      const graphics = { ...planGraphicsOf(p, view.levelId, pv.id), scale };
      return { ...p, planViews: (p.planViews ?? []).map((x) => (x.id === pv.id ? { ...x, graphics } : x)) };
    }
    const graphics = { ...levelGraphicsOf(p, view.levelId), scale };
    return { ...p, levels: p.levels.map((l) => (l.id === view.levelId ? { ...l, graphics } : l)) };
  }
  if (view.kind === 'section') return { ...p, sectionGraphics: { ...sectionGraphicsOf(p), scale } };
  if (view.kind === 'areaPlan') {
    const plan = areaPlanOf(p, view.planId);
    if (!plan) return p;
    const graphics = { ...levelGraphicsOf(p, plan.levelId), scale };
    return { ...p, levels: p.levels.map((l) => (l.id === plan.levelId ? { ...l, graphics } : l)) };
  }
  return p;
}

const centreOf = (b: { minX: number; minY: number; maxX: number; maxY: number } | null): Vec2 =>
  b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };

/**
 * Ocultos da vista na prancha: só a ocultação PERMANENTE (Hide in View de elementos e categorias); o ocultar/isolar
 * temporário é estado da tela e não chega aqui. A categoria `annotation` alcança as anotações da própria vista
 * (`anotacoes`), que não são elementos do modelo, como na tela. Sem nada oculto, `undefined`.
 */
function ocultosNaPrancha(p: Project, h: ViewHidden | undefined, anotacoes: () => Id[]): ReadonlySet<Id> | undefined {
  const ids = hiddenElementIdsOf(p, h);
  if (h?.categories?.includes('annotation')) ids.push(...anotacoes());
  return ids.length > 0 ? new Set(ids) : undefined;
}

/** Ids de todas as anotações de um corte/elevação (a categoria `annotation` os alcança, como na tela). */
function sectionAnnotationIds(view: Parameters<typeof sectionAnnotationsOf>[0]): Id[] {
  const a = sectionAnnotationsOf(view);
  return [
    ...a.dimensions,
    ...a.texts,
    ...a.detailLines,
    ...a.detailRegions,
    ...a.tags,
    ...(a.spots ?? []),
    ...(a.revisionClouds ?? []),
    ...(a.symbols ?? []),
  ].map((x) => x.id);
}

/** Anotações do corte sem as ocultas na vista (Hide in View de elemento ou categoria). */
function semAnotacoesOcultasDaSecao(a: SectionAnnotations, hidden: ReadonlySet<Id> | undefined): SectionAnnotations {
  if (!hidden?.size) return a;
  const keep = <T extends { id: Id }>(xs: T[] | undefined): T[] => (xs ?? []).filter((x) => !hidden.has(x.id));
  return {
    dimensions: keep(a.dimensions),
    texts: keep(a.texts),
    detailLines: keep(a.detailLines),
    detailRegions: keep(a.detailRegions),
    tags: keep(a.tags),
    ...(a.spots ? { spots: keep(a.spots) } : {}),
    ...(a.revisionClouds ? { revisionClouds: keep(a.revisionClouds) } : {}),
    ...(a.symbols ? { symbols: keep(a.symbols) } : {}),
  };
}

/** Junta a ocultação permanente com os ids de tom `hidden` da disciplina (a tela faz o mesmo em `visibilityOf`). */
function comTonsOcultos(base: ReadonlySet<Id> | undefined, ocultosDoTom: ReadonlySet<Id>): ReadonlySet<Id> | undefined {
  if (ocultosDoTom.size === 0) return base;
  const out = new Set<Id>(base ?? []);
  for (const id of ocultosDoTom) out.add(id);
  return out;
}

/**
 * Empurra para dentro do quadro da vista os textos de anotação marcados (`limitarAoQuadro`), como a anotação NI/P/H do
 * bloco de emergência: ela nunca é cortada pela borda do quadro. A medida da caixa é a estimativa conservadora de 0,62
 * do corpo por caractere, com a mesma convenção da folha (linha de base em `at`, texto subindo em y).
 */
function manterTextosNoQuadro(parts: ViewportParts, vp: SheetViewport): void {
  const margem = 0.4;
  const x0 = vp.at.x + margem;
  const x1 = vp.at.x + vp.size.w - margem;
  const y0 = vp.at.y + margem;
  const y1 = vp.at.y + vp.size.h - margem;
  for (const t of parts.texts) {
    if (!t.limitarAoQuadro) continue;
    const linhas = t.text.split('\n');
    const w = Math.max(1, ...linhas.map((l) => l.length)) * t.sizeMm * 0.62;
    const h = linhas.length * t.sizeMm;
    const ax0 = t.center ? t.at.x - w / 2 : t.at.x;
    const ax1 = ax0 + w;
    const ay0 = t.center ? t.at.y - h / 2 : t.at.y;
    const ay1 = ay0 + h;
    let dx = 0;
    let dy = 0;
    if (ax0 < x0) dx = x0 - ax0;
    else if (ax1 > x1) dx = x1 - ax1;
    if (ay0 < y0) dy = y0 - ay0;
    else if (ay1 > y1) dy = y1 - ay1;
    if (dx !== 0 || dy !== 0) t.at = { x: t.at.x + dx, y: t.at.y + dy };
  }
}

/**
 * Planta de um nível na escala da vista, centrada no conteúdo do nível. `planId` (decisão 0060 §6): planta de disciplina
 * do nível, com os gráficos, a ocultação e as anotações dela; ausente ou que não resolve neste nível = planta padrão
 * (a prancha não quebra), com a ocultação do nível (`Level.hidden`). Nível inexistente: sem partes. `ocultosExtras` acrescenta
 * elementos a esconder só neste desenho (o plano de emergência troca os equipamentos por pictogramas).
 */
export interface OpcoesPlantaPrancha {
  /** Esconde lote, linhas de corte e marcadores de elevação (plantas de preventivo e emergência). */
  semLoteEMarcas?: boolean;
  /** Mostra os nomes dos ambientes mesmo quando a disciplina os apaga/meio-tom. */
  exibirNomesAmbientes?: boolean;
  /** Esconde só as linhas de corte. */
  semMarcasSecao?: boolean;
  /** Nível já resolvido (evita resolver de novo). */
  resolved?: ResolvedLevel;
  /** Folha do preventivo: a planta de arquitetura mantém os equipamentos preventivos. */
  manterPreventivo?: boolean;
}

export function planPartsOf(p: Project, levelId: Id, vp: SheetViewport, lang: Lang = 'pt', planId?: Id, ocultosExtras?: ReadonlySet<Id>, opcoes?: OpcoesPlantaPrancha): ViewportParts {
  prepararKernelEmNode();
  const level = p.levels.find((l) => l.id === levelId);
  if (!level) return emptyParts();
  const pv = planViewFor(p, levelId, planId);
  const pid = pv?.id;
  const plano = planOf(p, levelId, pid);
  const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline, plano);
  const plantaPreventivo = plano.discipline === 'preventivo' || (pid !== undefined && acharPlantaIncendio(p, levelId)?.id === pid);
  const esconderLoteEMarcas = opcoes?.semLoteEMarcas === true || plantaPreventivo;
  const exibirNomesAmbientes = esconderLoteEMarcas || opcoes?.exibirNomesAmbientes === true || plantaPreventivo;
  // O filtro de sistemas da planta vale também na prancha (antes só a tela o aplicava): a rede escondida some e o
  // meio-tom entra como meio-tom, como na vista ativa.
  const porSistema = efeitosDoFiltro(
    p,
    filtroDaVista(p, { tipo: 'planta', nivelId: levelId, plantaId: pid ?? null }),
    plano.discipline === 'preventivo' ? { plantaPreventivo: true } : undefined,
  );
  // Disciplinas não se misturam na prancha: a elétrica não mostra placas/extintores do preventivo e o preventivo não mostra
  // a rede elétrica comum (a de alarme e de iluminação de emergência fica).
  const ocultosDisciplina = new Set<Id>();
  if (plano.discipline === 'arquitetura' && emPranchaDeArquitetura(p, vp.id)) {
    // A planta numa prancha de arquitetura não desenha itens de outras disciplinas (luminárias, tubos, pontos...), mas a
    // peça de arquitetura entra pela CATEGORIA da família (louças, aparelhos e metais aparentes). A decisão é tomada uma
    // vez por família, não por peça; a disciplina das famílias não muda.
    const visivelPorFamilia = new Map<string, boolean>();
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e)) continue;
      let visivel = visivelPorFamilia.get(e.familyId);
      if (visivel === undefined) {
        const familia = p.componentFamilies?.[e.familyId] ?? familiaDaBiblioteca(e.familyId);
        const d = disciplineOfElement(e, p);
        visivel = ehCategoriaDeArquitetura(familia?.categoria) || d === 'arquitetura' || d === 'geral'
          || (opcoes?.manterPreventivo === true && (d === 'preventivo' || e.familyId.startsWith('fam_inc_')));
        visivelPorFamilia.set(e.familyId, visivel);
      }
      if (!visivel) ocultosDisciplina.add(e.id);
    }
  } else if (plano.discipline === 'eletrico') {
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e)) continue;
      if (disciplineOfElement(e, p) === 'preventivo' || e.familyId.startsWith('fam_inc_')) ocultosDisciplina.add(e.id);
    }
  } else if (plano.discipline === 'preventivo') {
    for (const id of eletricosForaDoPreventivo(p)) ocultosDisciplina.add(id);
  }
  const pp = withSheetScale(p, { kind: 'plan', levelId, ...(pid === undefined ? {} : { planId: pid }) }, vp.scale);
  const centre = viewportModelPoint(p, vp, () => centreOf(levelBox(p, levelId)));
  const m = viewMappingOf(vp, centre);
  // A planta de disciplina é dona das anotações dela; a padrão usa as do nível, com as separações de ambiente.
  let oculto = comTonsOcultos(
    comTonsOcultos(
      ocultosNaPrancha(p, planHiddenOf(p, levelId, pid), () =>
        pv ? planAnnotationIds(pv) : [...planAnnotationIds({ annotations: annotationsOfLevel(p, levelId) }), ...(level.roomSeparators ?? []).map((r) => r.id)],
      ),
      tons.hidden,
    ),
    porSistema.ocultos,
  );
  oculto = comTonsOcultos(comTonsOcultos(oculto, ocultosDisciplina), ocultosExtras ?? new Set<Id>());
  const meioTom = new Set<Id>([...tons.halftone, ...porSistema.meioTom]);
  for (const id of ocultosDisciplina) meioTom.delete(id);
  const list = buildPlanDrawListPapel({
    project: pp,
    levelId,
    ...(pid === undefined ? {} : { planId: pid }),
    ...(oculto === undefined ? {} : { hidden: oculto }),
    ...(meioTom.size === 0 ? {} : { halftone: meioTom }),
    apresentacoes: tons.apresentacoes,
    resolved: opcoes?.resolved ?? resolveLevel(p, levelId),
    below: null,
    viewport: { cx: m.cx, cy: m.cy, zoom: m.zoom, width: m.width, height: m.height },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    ...(opcoes?.semMarcasSecao ? { sectionMarks: false } : {}),
    inference: null,
    showGrid: false,
    lang,
    ...(vp.showSectionMarks === false || esconderLoteEMarcas ? { sectionMarks: false } : {}),
    ...(esconderLoteEMarcas ? { semLote: true } : {}),
    ...(exibirNomesAmbientes ? { exibirNomesAmbientes: true } : {}),
  });
  const parts = partsOf(list, toPaper(vp, m), LIGHT);
  manterTextosNoQuadro(parts, vp);
  return parts;
}

/** Viewport órfã (vista apagada): o quadro mostra o aviso em vez de lançar ou sumir sem explicação. */
export function removedViewParts(vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  out.texts.push({ at: { x: vp.at.x + vp.size.w / 2, y: vp.at.y + vp.size.h / 2 }, text: t(lang, 'rn_sheet_view_removed'), sizeMm: 3, rotation: 0, center: true, color: '#7a828c' });
  return out;
}

/** Planta de área na escala da vista, centrada no conteúdo do nível. Planta inexistente: sem partes. */
export function areaPlanPartsOf(p: Project, planId: Id, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  prepararKernelEmNode();
  const plan = areaPlanOf(p, planId);
  if (!plan) return removedViewParts(vp, lang);
  if (!p.levels.some((l) => l.id === plan.levelId)) return emptyParts();
  const plano = planOf(p, plan.levelId);
  const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline, plano);
  const pp = withSheetScale(p, { kind: 'plan', levelId: plan.levelId }, vp.scale);
  const centre = viewportModelPoint(p, vp, () => centreOf(levelBox(p, plan.levelId)));
  const m = viewMappingOf(vp, centre);
  // Anotações da planta de área: as próprias ou, sem conjunto próprio, as do nível.
  const oculto = comTonsOcultos(
    ocultosNaPrancha(p, plan.hidden, () => planAnnotationIds(planOwnsAnnotations(plan) ? plan : { annotations: annotationsOfLevel(p, plan.levelId) })),
    tons.hidden,
  );
  const list = buildPlanDrawListPapel({
    project: pp,
    levelId: plan.levelId,
    ...(oculto === undefined ? {} : { hidden: oculto }),
    ...(tons.halftone.size === 0 ? {} : { halftone: tons.halftone }),
    apresentacoes: tons.apresentacoes,
    resolved: resolveLevel(p, plan.levelId),
    below: null,
    areaPlan: { ...plan, scale: vp.scale, graphics: { ...plan.graphics, referenceLines: plan.graphics.referenceLinesPrint ? plan.graphics.referenceLines : 'never' } },
    viewport: { cx: m.cx, cy: m.cy, zoom: m.zoom, width: m.width, height: m.height },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
    lang,
  });
  return partsOf(list, toPaper(vp, m), LIGHT);
}

/** Níveis que entram no quadro de áreas por pavimento (todos, ou só o nível pedido se ele existir). */
function levelsOfAreaTable(p: Project, view: Extract<SheetViewSource, { kind: 'areaTable' }>): Project['levels'] {
  return view.levelId === undefined ? p.levels : p.levels.filter((l) => l.id === view.levelId);
}

/** Tamanho (mm de papel) do quadro de áreas por pavimento: uma linha por pavimento mais o total. */
export function areaTableLevelsSizeMm(p: Pick<Project, 'levels'>, view: Extract<SheetViewSource, { kind: 'areaTable' }> = { kind: 'areaTable', scope: 'levels' }): { w: number; h: number } {
  const levels = view.levelId === undefined ? p.levels : p.levels.filter((l) => l.id === view.levelId);
  return { w: 180, h: paperTableHeightMm(Math.max(1, levels.length + 1)) };
}

/** Quadro de áreas por pavimento: área fechada, externas computadas e área construída, com total. */
function levelAreaTablePartsOf(p: Project, vp: SheetViewport, view: Extract<SheetViewSource, { kind: 'areaTable' }>, lang: Lang): ViewportParts {
  const levels = levelsOfAreaTable(p, view);
  if (levels.length === 0) return emptyParts();
  const dec = unitsOf(p).decimalSymbol;
  const fmt = (n: number): string => fmtNum(n, 2, dec);
  let closed = 0;
  let external = 0;
  let built = 0;
  const rows: PaperTableRow[] = levels.map((level) => {
    const summary = levelAreaSummary(p, { levelId: level.id });
    closed += summary.closedArea;
    external += summary.externalArea;
    built += summary.builtArea;
    return { cells: [summary.levelName, fmt(summary.closedArea), fmt(summary.externalArea), fmt(summary.builtArea)] };
  });
  rows.push({ strong: true, cells: [t(lang, 'rn_sheet_schedule_total'), fmt(closed), fmt(external), fmt(built)] });
  return paperTablePartsOf(
    vp,
    {
      title: t(lang, 'rn_sheet_area_table_levels'),
      widthMm: 180,
      columns: [
        { label: t(lang, 'rn_col_floor'), weight: 0.4 },
        { label: t(lang, 'rn_col_closed_area'), weight: 0.2, right: true },
        { label: t(lang, 'rn_col_external_area'), weight: 0.2, right: true },
        { label: t(lang, 'rn_col_built_area'), weight: 0.2, right: true },
      ],
      rows,
    },
    lang,
  );
}

/** Quadro geral de áreas (todas as plantas), desenhado em mm de papel na caixa da vista. */
export function areaTablePartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind === 'areaTable' && vp.view.scope === 'levels') return levelAreaTablePartsOf(p, vp, vp.view, lang);
  const out = emptyParts();
  const rows = areaTableAllRows(p, lang);
  if (rows.length === 0) return out;
  const x0 = vp.at.x + 3;
  const x1 = vp.at.x + vp.size.w - 3;
  const yTop = vp.at.y + vp.size.h - 6;
  const yBottom = vp.at.y + 4;
  const rowH = Math.max(3.6, Math.min(5.2, (yTop - yBottom - 8) / (rows.length + 1)));
  const ink = '#16181c';
  const grey = '#8a929c';
  const w = x1 - x0;
  const cols = [
    { key: 'number', x: x0, w: w * 0.1, label: t(lang, 'rn_col_no') },
    { key: 'name', x: x0 + w * 0.1, w: w * 0.45, label: t(lang, 'rn_col_room') },
    { key: 'level', x: x0 + w * 0.55, w: w * 0.2, label: t(lang, 'rn_col_level') },
    { key: 'area', x: x0 + w * 0.75, w: w * 0.15, label: t(lang, 'rn_col_area') },
    { key: 'percent', x: x0 + w * 0.9, w: w * 0.1, label: t(lang, 'rn_col_percent') },
  ] as const;
  const line = (y: number, color = grey): void => {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm: 0.15, color });
  };
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 6 }, { x: x0, y: yTop + 6 }], closed: true, widthMm: 0.25, color: ink });
  out.texts.push({ at: { x: x0 + 1.5, y: yTop + 1.5 }, text: t(lang, 'rn_sheet_area_table'), sizeMm: 3.2, rotation: 0, center: false, color: ink });
  const headerY = yTop - 5;
  for (const c of cols) out.texts.push({ at: { x: c.x + 1, y: headerY }, text: c.label, sizeMm: 2.1, rotation: 0, center: false, color: grey });
  line(headerY - 2.5);
  const dec = unitsOf(p).decimalSymbol;
  rows.forEach((r, i) => {
    const y = headerY - 2.5 - rowH * (i + 0.65);
    const bold = r.kind !== 'room';
    const vals: Record<string, string> = {
      number: r.number,
      name: r.name,
      level: r.levelName,
      area: fmtNum(r.area, 2, dec),
      percent: `${fmtNum(r.percent, 1, dec)}%`,
    };
    for (const c of cols) out.texts.push({ at: { x: c.x + 1, y }, text: vals[c.key] ?? '', sizeMm: bold ? 2.3 : 2.2, rotation: 0, center: false, color: ink });
    // Linha separadora ACIMA da linha de resumo (entre as linhas), nunca sobre o texto.
    if (bold && i > 0) line(y + rowH * 0.5 + 1.2, ink);
  });
  return out;
}

/**
 * Corte ou elevação de uma vista de seção do projeto na escala da vista, centrada na caixa do corte.
 *
 * `armaduras` é opcional e desligado por padrão (pranchas/PDF/DXF seguem sem armaduras até uma opção de prancha ser
 * exposta); quem chamar com `{ modo: 'sobrepor' | 'isolar' }` recebe as barras já em mm de papel (o mesmo pipeline da
 * tela). O cache de `viewportPartsCached` não conhece essa opção — chame `sectionPartsOf` direto ao habilitar.
 */
export function sectionPartsOf(p: Project, sectionId: Id, vp: SheetViewport, lang: Lang = 'pt', armaduras?: SectionArmadurasOptions): ViewportParts {
  prepararKernelEmNode();
  const viewBase = p.views.find((v) => v.id === sectionId);
  if (!viewBase) return emptyParts();
  const view = vp.estiloDetalhamento
    ? { ...viewBase, estiloDetalhamento: { ...(viewBase.estiloDetalhamento ?? {}), ...vp.estiloDetalhamento } }
    : viewBase;
  const trabalho = view.discipline ?? DEFAULT_DISCIPLINE;
  const apresentacoes = apresentacoesDaDisciplinaNoDesenho(p, trabalho);
  const pp = withSheetScale(p, { kind: 'section', sectionId }, vp.scale);
  if (view.kind === 'columnSection') {
    const secao = projetarSecaoHorizontalPilar(pp, view.columnId ?? '', {
      ...(view.cutOffsetM !== undefined ? { cutOffsetM: view.cutOffsetM } : {}),
      escala: 20,
    });
    const centre = viewportModelPoint(p, vp, () => ({
      x: (secao.caixa.minX + secao.caixa.maxX) / 2,
      y: (secao.caixa.minY + secao.caixa.maxY) / 2,
    }));
    const m = viewMappingOf(vp, centre);
    const list = buildColumnSectionDrawList({
      project: pp,
      viewport: { cx: m.cx, cy: m.cy, zoom: m.zoom, width: m.width, height: m.height },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      lang,
      view,
      folha: true,
    });
    return partsOf(list, toPaper(vp, m), LIGHT);
  }
  // O motor do corte não depende da escala nem de `sectionGraphics`: usa `p` para reaproveitar entre escalas e o worker.
  const section = computeSectionCached(p, sectionLineOf(p, view));
  const m = viewMappingOf(vp, viewportModelPoint(p, vp, () => centreOf(sectionBox(section))));
  // Hide in View da vista (elemento ou categoria), como na tela; o tom `hidden` da disciplina entra por `apresentacoes`.
  const oculto = ocultosNaPrancha(p, view.hidden, () => sectionAnnotationIds(view));
  const list = buildSectionDrawList({
    project: pp,
    section,
    viewport: { cx: m.cx, cy: m.cy, zoom: m.zoom, width: m.width, height: m.height },
    theme: LIGHT,
    dark: false,
    showGrid: false,
    ...(oculto === undefined ? {} : { hidden: oculto }),
    apresentacoes,
    // Cotas, textos e detalhes da vista entram na prancha/PDF (antes a seção saía sem as anotações dela).
    annotations: semAnotacoesOcultasDaSecao(sectionAnnotationsOf(view), oculto),
    levelExtents: view.levelExtents,
    levelHeads: view.levelHeads,
    lang,
    view,
    folha: true,
    ...(armaduras && armaduras.modo !== 'off' ? { armaduras } : {}),
  });
  return partsOf(list, toPaper(vp, m), LIGHT);
}
