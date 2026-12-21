/**
 * Prancha de detalhamento automática (0.3.0, ficha det-prancha): monta folhas A1 paisagem com as vistas de armadura
 * dos elementos/marcas escolhidos, o corte/seção de cada um, a tabela de ferros do elemento e o resumo de aço por
 * bitola no canto superior direito, com o carimbo no inferior direito. A distribuição é a do distribuidor único de
 * vistas (agrupada por elemento, maior escala padrão que cabe, folhas A-101/A-102... quando não cabe) e a prancha
 * continua comum, editável como as demais; tudo num único passo de desfazer.
 */
import {
  isElementoEstrutural,
  newViewportId,
  partesDoDetalheArmadura,
  temArmaduraDefinida,
  type ArmaduraDetailKind,
  type ElementoEstrutural,
  type Id,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetViewSource,
} from '@hestia/model';
import { scheduleTableSizeMm, type FolhaDistribuida, type ResultadoDistribuicao, type VistaDistribuivel } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { newSheet } from './sheetActions.ts';
import {
  distribuirVistasDaPrancha,
  folhaDaPrancha,
  novaPranchaDoMolde,
  vistaDeArmaduraDistribuivel,
  vistaDeTabelaDistribuivel,
  viewportDaVistaDistribuida,
} from './distribuicaoVistasPrancha.ts';

export interface OpcoesPranchaDetalhamento {
  /** Ids dos elementos escolhidos; ausente = seleção atual; sem seleção = todos os elementos com armadura definida. */
  ids?: readonly Id[];
  /** Data do carimbo (testes); ausente = hoje. */
  today?: Date;
}

export interface ResultadoPranchaDetalhamento {
  sheetId: Id;
  viewports: number;
  elementos: number;
  grupos: number;
  /** Todas as folhas usadas (a primeira é `sheetId`). */
  sheetIds?: Id[];
  /** Escala comum escolhida pelo distribuidor (as vistas podem ter sido ampliadas individualmente). */
  escala?: number;
}

interface GrupoDetalhe {
  chave: string;
  kind: ArmaduraDetailKind;
  marca?: string;
  elementoId?: Id;
  representanteId: Id;
  elementoIds: Id[];
}

function gruposDoDetalhamento(p: Project, ids: readonly Id[]): GrupoDetalhe[] {
  const escolhidos = ids
    .map((id) => p.elements[id])
    .filter((e): e is ElementoEstrutural => !!e && isElementoEstrutural(e));
  const porChave = new Map<string, GrupoDetalhe>();
  for (const e of escolhidos) {
    const kind = e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing' || e.kind === 'pile' ? e.kind : null;
    if (!kind) continue;
    if (!temArmaduraDefinida(p, e)) continue;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    const chave = marca !== '' ? `${kind}|${marca}` : `${kind}|el|${e.id}`;
    const atual = porChave.get(chave);
    if (atual) {
      atual.elementoIds.push(e.id);
      continue;
    }
    porChave.set(chave, {
      chave,
      kind,
      ...(marca !== '' ? { marca } : { elementoId: e.id }),
      representanteId: e.id,
      elementoIds: [e.id],
    });
  }
  return [...porChave.values()];
}

function vistasDoGrupo(g: GrupoDetalhe): { part: string; view: SheetViewSource }[] {
  const selector = g.marca !== undefined ? { marca: g.marca, elementKind: g.kind } : { elementId: g.elementoId };
  return partesDoDetalheArmadura(g.kind).map((pt) => ({
    part: pt.part,
    view: { kind: 'armaduraDetail', ...selector, part: pt.part } as SheetViewSource,
  }));
}

/** Cria a prancha de detalhamento (um passo de desfazer). Lança Error no idioma ativo se não houver elemento ou lugar. */
export function criarPranchaDetalhamento(store: ProjectStore, opts: OpcoesPranchaDetalhamento = {}): ResultadoPranchaDetalhamento {
  const lang = useI18n.getState().lang;
  const p = store.project;
  const ids = opts.ids ?? Object.values(p.elements)
    .filter((e) => isElementoEstrutural(e) && (e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing' || e.kind === 'pile') && temArmaduraDefinida(p, e))
    .map((e) => e.id);
  const grupos = gruposDoDetalhamento(p, ids);
  if (grupos.length === 0) throw new Error(t(lang, 'dph_err_none'));

  const base = newSheet(p, opts.today);
  const modelo: Sheet = {
    ...base,
    name: t(lang, 'dph_sheet_name'),
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { ...base.titleBlock, project: p.name },
    viewports: [],
  };
  const folha = folhaDaPrancha(p, modelo);

  type ScheduleView = Extract<SheetViewSource, { kind: 'scheduleTable' }>;
  const todosIds = [...new Set(grupos.flatMap((g) => g.elementoIds))];
  const resumo: ScheduleView = { kind: 'scheduleTable', table: 'resumoAco', elementoIds: todosIds };
  const tabelas: ScheduleView[] = grupos.map((g) =>
    g.marca !== undefined
      ? { kind: 'scheduleTable', table: 'ferros', marca: g.marca, elementKind: g.kind }
      : { kind: 'scheduleTable', table: 'ferros', elementId: g.elementoId },
  );
  const resumoSize = scheduleTableSizeMm(p, resumo, lang);
  const tabelaSizes = tabelas.map((view) => scheduleTableSizeMm(p, view, lang));

  const vistas: VistaDistribuivel[] = [];
  const fontePorId = new Map<string, SheetViewSource>();
  const add = (vista: VistaDistribuivel, view: SheetViewSource): void => {
    vistas.push(vista);
    fontePorId.set(vista.id, view);
  };
  // Resumo de aço primeiro: fica no topo da coluna direita de tabelas (canto superior direito).
  add(vistaDeTabelaDistribuivel(resumoSize, 'resumo'), resumo);
  for (const [i, g] of grupos.entries()) {
    for (const item of vistasDoGrupo(g)) {
      if (item.view.kind !== 'armaduraDetail') continue;
      add(vistaDeArmaduraDistribuivel(p, item.view, `${g.chave}:${item.part}`, g.chave), item.view);
    }
    add(vistaDeTabelaDistribuivel(tabelaSizes[i]!, `${g.chave}:ferros`, g.chave), tabelas[i]!);
  }

  let distribuicao: ResultadoDistribuicao;
  try {
    distribuicao = distribuirVistasDaPrancha(vistas, folha);
  } catch {
    throw new Error(t(lang, 'dph_err_no_space'));
  }

  const sheetIds: Id[] = [];
  let totalViewports = 0;
  const viewportsDaFolha = (folhaDist: FolhaDistribuida) =>
    folhaDist.vistas.map((vd) => viewportDaVistaDistribuida(vd, fontePorId.get(vd.id)!, newViewportId()));

  store.transaction(t(lang, 'dph_undo_create'), () => {
    for (const [i, folhaDist] of distribuicao.folhas.entries()) {
      const viewports = viewportsDaFolha(folhaDist);
      totalViewports += viewports.length;
      let sheet: Sheet;
      if (i === 0) {
        sheet = { ...modelo, viewports };
      } else {
        const nova = newSheet(store.project, opts.today);
        sheet = { ...novaPranchaDoMolde(modelo, nova), viewports };
      }
      store.exec({ type: 'addSheet', sheet }, t(lang, 'dph_undo_create'));
      sheetIds.push(sheet.id);
    }
  });

  return {
    sheetId: sheetIds[0]!,
    viewports: totalViewports,
    elementos: todosIds.length,
    grupos: grupos.length,
    sheetIds,
    escala: distribuicao.escala,
  };
}
