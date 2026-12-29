import { isBeam, isColumn, isFooting, isPile, isSlab, type Id, type Project, type ProjectStore, projetoComRampas } from '@hestia/model';
import { gruposDePecasIguais } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import type { MenuEntry, MenuLang } from './contextMenu.ts';
import type { PlanBox } from './elevations.ts';
import { activateView } from './viewTabActions.ts';
import { ehElementoDetalhavel, tipoDetalhavelDoElemento } from './detalhamentoEstrutural.ts';
import {
  aplicarColocacao,
  categoriaDePrancha,
  nomeDaPrancha,
  planejarColocacao,
  elementosComVistasColocadas,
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

/** Primeiro elemento da lista que tem detalhamento (viga, pilar, sapata, bloco, estaca ou laje). */
export function elementoDetalhavelDe(project: Project, ids: readonly Id[]): Id | null {
  project = projetoComRampas(project);
  return ids.find((id) => {
    const e = project.elements[id];
    return ehElementoDetalhavel(e) && tipoDetalhavelDoElemento(project, e) !== null;
  }) ?? null;
}

/** "Abrir detalhamento" da seleção: a aba é a do grupo de peças iguais (um desenho vale para todas). */
export function abrirDetalhamentoDaSelecao(project: Project, ids: readonly Id[]): boolean {
  const id = elementoDetalhavelDe(project, ids);
  if (!id) return false;
  abrirDetalheEstrutural(gruposDePecasIguais(project).porId.get(id)?.ids[0] ?? id);
  return true;
}

export const ID_ABRIR_DETALHAMENTO = 'abrirDetalhamento';

/** Acrescenta "Abrir detalhamento" ao menu de contexto quando há uma peça estrutural na seleção. */
export function comAbrirDetalhamento(items: MenuEntry[], lang: MenuLang, detalhavel: boolean): MenuEntry[] {
  if (!detalhavel) return items;
  const entrada: MenuEntry = { id: ID_ABRIR_DETALHAMENTO, label: t(lang, 'det031_abrir_det') };
  const idx = items.findIndex((e) => e.id === 'createSimilar');
  return idx < 0 ? [...items, entrada] : [...items.slice(0, idx + 1), entrada, ...items.slice(idx + 1)];
}

/** Caixa em planta (m) das peças, com folga, para enquadrar no modelo. */
function caixaDasPecas(project: Project, ids: readonly Id[]): PlanBox | null {
  const pts: { x: number; y: number }[] = [];
  for (const id of ids) {
    const e = project.elements[id];
    if (!e) continue;
    if (isBeam(e)) pts.push(e.a, e.b);
    else if (isSlab(e)) pts.push(...e.boundary);
    else if (isColumn(e) || isFooting(e) || isPile(e)) pts.push(e.at);
  }
  if (pts.length === 0) return null;
  const folga = 1.5;
  return {
    minX: Math.min(...pts.map((p) => p.x)) - folga,
    minY: Math.min(...pts.map((p) => p.y)) - folga,
    maxX: Math.max(...pts.map((p) => p.x)) + folga,
    maxY: Math.max(...pts.map((p) => p.y)) + folga,
  };
}

/** "Mostrar no modelo": vai à planta do pavimento, seleciona as peças e as enquadra. */
export function mostrarNoModelo(ids: readonly Id[]): boolean {
  const project = editor.project;
  const primeira = ids.map((id) => project.elements[id]).find((e) => e !== undefined);
  const levelId = primeira && 'levelId' in primeira ? (primeira.levelId as Id) : null;
  if (!levelId) return false;
  const doNivel = ids.filter((id) => (project.elements[id] as { levelId?: Id } | undefined)?.levelId === levelId);
  activateView({ kind: 'plan', levelId });
  useUi.setState({ selection: doNivel });
  editor.zoomToBox(caixaDasPecas(project, doNivel));
  return true;
}

/**
 * Coloca o detalhamento do elemento (a mesma composição da aba) na prancha: por padrão a folha do tipo e do pavimento
 * (cria quando não existe ou não há lugar); peças iguais usam um desenho só, e o que já está numa prancha não é
 * repetido. Um único passo de desfazer.
 */
export function colocarDetalheNaPrancha(store: ProjectStore, elementoId: Id, opts: OpcoesColocarDetalhe = {}): ResultadoColocarDetalhe {
  const lang = useI18n.getState().lang;
  const project = projetoComRampas(store.project);
  const elemento = project.elements[elementoId];
  if (!elemento || !ehElementoDetalhavel(elemento)) {
    throw new Error(t(lang, 'det031_erro_missing'));
  }
  const idsDoGrupo = gruposDePecasIguais(project).porId.get(elementoId)?.ids ?? [elementoId];
  const colocadas = vistasColocadas(project);
  const semDestinoFixo = !opts.nova && !opts.sheetId;
  // Se o grupo já tem uma peça representada numa prancha, ela continua sendo a representante (o desenho já colocado
  // vale para qualquer id do grupo, mesmo que uma peça nova com marca menor mude a ordem natural).
  const rep = semDestinoFixo
    ? (() => {
        const colocados = elementosComVistasColocadas(colocadas);
        return idsDoGrupo.find((id) => colocados.has(id)) ?? idsDoGrupo[0]!;
      })()
    : (idsDoGrupo[0] ?? elementoId);
  const peca = project.elements[rep] as typeof elemento;
  let itens = vistasDaComposicao(project, rep, lang);
  if (itens.length === 0) throw new Error(t(lang, 'det031_erro_sem_prancha'));

  if (semDestinoFixo) {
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
