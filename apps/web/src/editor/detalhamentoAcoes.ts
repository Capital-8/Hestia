import type { Id, ProjectStore } from '@hestia/model';
import { gruposDePecasIguais } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { activateView } from './viewTabActions.ts';
import { ehElementoDetalhavel } from './detalhamentoEstrutural.ts';
import {
  aplicarColocacao,
  categoriaDePrancha,
  nomeDaPrancha,
  planejarColocacao,
  vistasColocadas,
  vistasDaComposicao,
  type Colocacao,
} from './pranchaComposicao.ts';

export interface OpcoesColocarDetalhe {
  /** Prancha escolhida; ausente usa a do tipo e pavimento da peça. */
  sheetId?: Id | null;
  /** Cria uma prancha nova mesmo havendo pranchas no projeto. */
  nova?: boolean;
  /** Data do carimbo (testes); ausente = hoje. */
  today?: Date;
}

export interface ResultadoColocarDetalhe {
  sheetId: Id;
  viewportIds: Id[];
  criouPrancha: boolean;
  /** Todas as folhas usadas (a primeira é `sheetId`). */
  sheetIds?: Id[];
}

/** Abre (ou ativa) a aba de desenho do detalhamento do elemento. */
export function abrirDetalheEstrutural(elementoId: Id): void {
  activateView({ kind: 'detalhe', elementId: elementoId });
}

/**
 * Coloca o detalhamento do elemento (a mesma composição da aba) na prancha: por padrão a folha do tipo e do pavimento
 * (cria quando não existe ou não há lugar); peças iguais usam um desenho só, e o que já está numa prancha não é
 * repetido. Um único passo de desfazer.
 */
export function colocarDetalheNaPrancha(store: ProjectStore, elementoId: Id, opts: OpcoesColocarDetalhe = {}): ResultadoColocarDetalhe {
  const lang = useI18n.getState().lang;
  const project = store.project;
  const elemento = project.elements[elementoId];
  if (!elemento || !ehElementoDetalhavel(elemento)) {
    throw new Error(t(lang, 'det031_erro_missing'));
  }
  const rep = gruposDePecasIguais(project).porId.get(elementoId)?.ids[0] ?? elementoId;
  const peca = project.elements[rep] as typeof elemento;
  let itens = vistasDaComposicao(project, rep, lang);
  if (itens.length === 0) throw new Error(t(lang, 'det031_erro_sem_prancha'));

  if (!opts.nova && !opts.sheetId) {
    const colocadas = vistasColocadas(project);
    const faltam = itens.filter((i) => !colocadas.has(i.vista.id));
    if (faltam.length === 0) {
      const onde = itens.map((i) => colocadas.get(i.vista.id)!);
      return { sheetId: onde[0]!.sheetId, viewportIds: onde.map((o) => o.viewportId), criouPrancha: false, sheetIds: [...new Set(onde.map((o) => o.sheetId))] };
    }
    itens = faltam;
  }

  const nome = nomeDaPrancha(project, categoriaDePrancha(peca), (peca as { levelId: Id }).levelId, lang);
  const plano = planejarColocacao(project, itens, {
    nome,
    ...(opts.sheetId && !opts.nova ? { sheetId: opts.sheetId } : {}),
    ...(opts.nova ? { nova: true } : {}),
    ...(opts.today ? { today: opts.today } : {}),
  });
  if (!plano) throw new Error(t(lang, 'det031_erro_nao_cabe'));
  let r: Colocacao | null = null;
  store.transaction(t(lang, 'det031_undo_colocar'), () => {
    r = aplicarColocacao(store, plano, t(lang, 'det031_undo_colocar'));
  });
  const feito = r as unknown as Colocacao;
  return { sheetId: feito.sheetIds[0]!, viewportIds: feito.viewportIds, criouPrancha: feito.criouPrancha, sheetIds: feito.sheetIds };
}
