import {
  newViewportId,
  projectSheets,
  sheetInnerBox,
  sheetOf,
  stampBoxOf,
  type Id,
  type ProjectStore,
  type Sheet,
  type SheetViewSource,
  type SheetViewport,
} from '@hestia/model';
import { paginarTabelaComGrupos, paginarTabelaLinhas, scheduleTableContent, scheduleTableSizeMm, TABELA_BLOCO_ESPACO_MM, viewportModelPoint } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { folhaAutomatica } from './sheetActions.ts';
import {
  distribuirVistasDaPrancha,
  folhaDaPrancha,
  obstaculosDosViewports,
  vistaDeTabelaDistribuivel,
  viewportDaVistaDistribuida,
} from './distribuicaoVistasPrancha.ts';

/*
 * Coloca a tabela de ferros (ou a tabela dos pesos / resumo de aço) na prancha: respeita o escopo de elementos e o
 * acréscimo opcional, quebra a tabela em blocos lado a lado quando não cabe na altura útil da folha e, se ainda não
 * couber, cria as pranchas seguintes no mesmo formato. Cada bloco repete título e cabeçalho; o total fica no último.
 * Tudo numa transação de desfazer.
 */
export type TabelaFerrosPrancha = Extract<SheetViewSource, { kind: 'scheduleTable' }>['table'];

export interface OpcoesColocarTabelaFerros {
  /** Elementos escolhidos no painel; ausente ou vazio = tabela geral. */
  elementoIds?: readonly Id[];
  /** Acréscimo/perda percentual opcional (peso). */
  perdaPct?: number;
  /** Quadro a colocar (padrão `ferros`). */
  tabela?: TabelaFerrosPrancha;
}

export interface ResultadoColocarTabelaFerros {
  sheetId: Id;
  viewportId: Id;
  criouPrancha: boolean;
  /** Todas as pranchas usadas (a primeira é `sheetId`). */
  sheetIds: Id[];
  /** Todas as vistas criadas (a primeira é `viewportId`). */
  viewportIds: Id[];
  /** Quantidade de folhas e blocos da paginação. */
  paginas: number;
  blocos: number;
}

type ScheduleView = Extract<SheetViewSource, { kind: 'scheduleTable' }>;

function moldeDePrancha(base: Sheet, modelo: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins' | 'paperMm' | 'stamp'>): Sheet {
  return {
    ...base,
    size: modelo.size,
    orientation: modelo.orientation,
    margin: modelo.margin,
    margins: modelo.margins ? { ...modelo.margins } : undefined,
    stamp: modelo.stamp ? { ...modelo.stamp } : undefined,
    ...(modelo.paperMm ? { paperMm: modelo.paperMm } : {}),
    titleBlock: { ...base.titleBlock },
    viewports: [],
  };
}

export function colocarTabelaFerrosNaPrancha(
  store: ProjectStore,
  sheetIdAtual?: Id | null,
  opts: OpcoesColocarTabelaFerros = {},
): ResultadoColocarTabelaFerros {
  const lang = useI18n.getState().lang;
  const tabela = opts.tabela ?? 'ferros';
  const baseView: ScheduleView = {
    kind: 'scheduleTable',
    table: tabela,
    ...(Array.isArray(opts.elementoIds) && opts.elementoIds.length > 0 ? { elementoIds: [...opts.elementoIds] } : {}),
    ...(typeof opts.perdaPct === 'number' && Number.isFinite(opts.perdaPct) && opts.perdaPct > 0 ? { perdaPct: opts.perdaPct } : {}),
  };
  const atual = sheetIdAtual && sheetOf(store.project, sheetIdAtual) ? sheetIdAtual : projectSheets(store.project).at(-1)?.id;
  const criouPrancha = atual === undefined;
  const modelo = atual ? sheetOf(store.project, atual)! : folhaAutomatica(store.project, new Date(), 'E');

  const inner = sheetInnerBox(modelo);
  const stamp = stampBoxOf(store.project, modelo);
  const larguraUtil = inner.x1 - inner.x0;
  const alturaUtil = Math.max(0, inner.y1 - Math.max(inner.y0, stamp.y + stamp.h) - 10);
  const conteudo = scheduleTableContent(store.project, baseView, lang);
  const opcoesPaginacao = {
    larguraUtilMm: larguraUtil,
    alturaUtilMm: alturaUtil,
    espacoBlocoMm: TABELA_BLOCO_ESPACO_MM,
  };
  const ehCabecalhoDeGrupo = (linha: number): boolean => {
    const r = conteudo.rows[linha];
    return !!r && r.strong === true && (r.cells[0] ?? '') !== '' && r.cells.slice(1).every((c) => c === '');
  };
  const paginacao = tabela === 'ferros'
    ? paginarTabelaComGrupos(conteudo.rows.length, conteudo.widthMm, { ...opcoesPaginacao, ehCabecalho: ehCabecalhoDeGrupo })
    : paginarTabelaLinhas(conteudo.rows.length, conteudo.widthMm, opcoesPaginacao);
  if (paginacao.paginas.length === 0) {
    const medida = (v: number): string => String(Math.round(v * 10) / 10);
    const total = scheduleTableSizeMm(store.project, baseView, lang);
    throw new Error(t(lang, 'cvs_view_does_not_fit', {
      n: 1,
      w: medida(total.w),
      h: medida(total.h),
      aw: medida(larguraUtil),
      ah: medida(alturaUtil),
    }));
  }

  const sheetIds: Id[] = [];
  const viewportIds: Id[] = [];
  let primeiraPranchaId = '';
  let primeiraVistaId = '';

  store.transaction(t(lang, 'tf_undo_colocar'), () => {
    let alvoId: Id | undefined = atual;
    const criarNovaPrancha = (): Id => {
      const nova = moldeDePrancha(folhaAutomatica(store.project, new Date(), 'E'), modelo);
      store.exec({ type: 'addSheet', sheet: nova }, t(lang, 'cvs_undo_create_sheet'));
      if (!primeiraPranchaId) primeiraPranchaId = nova.id;
      return nova.id;
    };
    if (alvoId === undefined) alvoId = criarNovaPrancha();

    const candidatas: Id[] = alvoId !== undefined ? [alvoId] : [];
    for (const [iPagina, pagina] of paginacao.paginas.entries()) {
      const variosBlocos = pagina.blocos.length > 1 || pagina.blocos[0]!.linhaInicio !== 0 || pagina.blocos[0]!.linhaFim !== conteudo.rows.length;
      const view: ScheduleView = variosBlocos
        ? { ...baseView, blocos: pagina.blocos.map((b) => ({ linhaInicio: b.linhaInicio, linhaFim: b.linhaFim })) }
        : baseView;
      const size = scheduleTableSizeMm(store.project, view, lang);
      const vista = vistaDeTabelaDistribuivel(size, `tabela-${iPagina}`);
      let pranchaId: Id | undefined;
      let posicionada: ReturnType<typeof viewportDaVistaDistribuida> | null = null;
      for (const candidata of candidatas) {
        const prancha = sheetOf(store.project, candidata);
        if (!prancha) continue;
        try {
          const dist = distribuirVistasDaPrancha(
            [vista],
            folhaDaPrancha(store.project, prancha, obstaculosDosViewports(prancha.viewports)),
          );
          const colocada = dist.vistas[0];
          if (colocada && dist.folhas.length === 1) {
            pranchaId = candidata;
            posicionada = viewportDaVistaDistribuida(colocada, view, newViewportId());
            break;
          }
        } catch {
          // Sem lugar nesta folha: tenta a próxima ou cria uma nova.
        }
      }
      if (!pranchaId || !posicionada) {
        pranchaId = criarNovaPrancha();
        candidatas.push(pranchaId);
        const prancha = sheetOf(store.project, pranchaId)!;
        try {
          const dist = distribuirVistasDaPrancha([vista], folhaDaPrancha(store.project, prancha));
          const colocada = dist.vistas[0]!;
          posicionada = viewportDaVistaDistribuida(colocada, view, newViewportId());
        } catch {
          const medida = (v: number): string => String(Math.round(v * 10) / 10);
          throw new Error(t(lang, 'cvs_view_does_not_fit', {
            n: viewportIds.length + 1,
            w: medida(size.w),
            h: medida(size.h),
            aw: medida(larguraUtil),
            ah: medida(alturaUtil),
          }));
        }
      }
      const viewport: SheetViewport = { ...posicionada, anchorModel: viewportModelPoint(store.project, posicionada) };
      store.exec({ type: 'addViewport', sheetId: pranchaId, viewport }, t(lang, 'cvs_undo_add_view'));
      if (!sheetIds.includes(pranchaId)) sheetIds.push(pranchaId);
      viewportIds.push(viewport.id);
      if (!primeiraPranchaId) primeiraPranchaId = pranchaId;
      if (!primeiraVistaId) primeiraVistaId = viewport.id;
      alvoId = pranchaId;
    }
  });

  return {
    sheetId: primeiraPranchaId,
    viewportId: primeiraVistaId,
    criouPrancha,
    sheetIds,
    viewportIds,
    paginas: paginacao.paginas.length,
    blocos: paginacao.paginas.reduce((s, p) => s + p.blocos.length, 0),
  };
}
