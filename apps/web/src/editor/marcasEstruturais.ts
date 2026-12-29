import {
  atribuicoesDeMarcasEstruturais,
  elementoComMarcaEstrutural,
  isElementoEstrutural,
  mesmaCategoriaEstrutural,
  prefixoMarcaEstrutural,
  proximaMarcaLivreEstrutural,
  renumerarMarcasEstruturais as calcularRenumeracaoMarcas,
  type ElementoEstrutural,
  type Id,
  type OpcoesRenumeracaoMarcas,
  type Project,
  type TipoElementoEstrutural,
} from '@hestia/model';
import { editor } from './controller.ts';
import { t, useI18n } from './i18n.ts';
import { useUi } from './state.ts';

/**
 * "Numerar marcas" da estrutura: preenche as marcas estruturais vazias dos tipos selecionados (ou de toda a estrutura
 * sem seleção estrutural), mantendo as já preenchidas e a unicidade por tipo de elemento. Um passo de desfazer.
 */
export function numerarMarcasEstruturais(project: Project = editor.project, selection: readonly Id[] = useUi.getState().selection): number {
  const tipos = [...new Set(
    selection
      .map((id) => project.elements[id])
      .filter(isElementoEstrutural)
      .map((e) => e.kind as TipoElementoEstrutural),
  )];
  const assignments = atribuicoesDeMarcasEstruturais(project, tipos.length > 0 ? { tipos } : {});
  if (assignments.length === 0) return 0;
  editor.store.exec({ type: 'setMarcasEstruturais', assignments });
  return assignments.length;
}

export interface ResultadoEdicaoMarca {
  ok: boolean;
  conflito?: ElementoEstrutural;
  sugestao?: string;
}

/**
 * Valida a edição manual da marca contra a unicidade por tipo/prefixo. Devolve o conflito e a próxima marca livre
 * quando a marca já pertence a outro elemento.
 */
export function validarMarcaEstrutural(
  project: Project,
  elementoId: Id,
  marca: string,
): ResultadoEdicaoMarca {
  const e = project.elements[elementoId];
  if (!isElementoEstrutural(e)) return { ok: false };
  const alvo = marca.trim();
  if (alvo === '') return { ok: true };
  const conflito = elementoComMarcaEstrutural(project, e, alvo);
  if (conflito) {
    return { ok: false, conflito, sugestao: proximaMarcaLivreEstrutural(project, e) };
  }
  return { ok: true };
}

/**
 * Edição manual da marca de um elemento no painel: recusa duplicidade (devolvendo o conflito e a próxima livre) e,
 * quando aceita, grava `marca` e trava `marcaFixa` num único passo de desfazer.
 */
export function editarMarcaEstrutural(
  id: Id,
  marca: string,
  project: Project = editor.project,
): ResultadoEdicaoMarca {
  const validacao = validarMarcaEstrutural(project, id, marca);
  if (!validacao.ok) return validacao;
  const e = project.elements[id];
  if (!isElementoEstrutural(e)) return { ok: false };
  const alvo = marca.trim();
  if (alvo === '') {
    const mark = typeof (e as { mark?: unknown }).mark === 'string' ? (e as { mark: string }).mark : '';
    if ((e.marca ?? '') === '' && e.marcaFixa !== true && mark === '') return { ok: true };
    editor.store.exec({ type: 'updateElements', ids: [id], patch: { marca: '', marcaFixa: false, mark: '' } });
    return { ok: true };
  }
  if ((e.marca ?? '') === alvo && e.marcaFixa === true) return { ok: true };
  editor.store.exec({ type: 'setMarcaEstrutural', id, marca: alvo, marcaFixa: true });
  return { ok: true };
}

/** Troca as marcas de dois elementos do mesmo tipo num único comando desfazível; ambos passam a marca fixa. */
export function trocarMarcasEstruturais(idA: Id, idB: Id, project: Project = editor.project): boolean {
  if (idA === idB) return false;
  const a = project.elements[idA];
  const b = project.elements[idB];
  if (!isElementoEstrutural(a) || !isElementoEstrutural(b)) return false;
  if (!mesmaCategoriaEstrutural(project, a, b)) return false;
  if ((a.marca ?? '').trim() === (b.marca ?? '').trim()) return false;
  editor.store.exec({ type: 'trocarMarcasEstruturais', idA, idB });
  return true;
}

/** Outros elementos estruturais da mesma categoria que podem trocar marca com o elemento informado. */
export function elementosParaTrocarMarca(project: Project, elementoId: Id): ElementoEstrutural[] {
  const e = project.elements[elementoId];
  if (!isElementoEstrutural(e)) return [];
  return Object.values(project.elements)
    .filter((x): x is ElementoEstrutural => isElementoEstrutural(x) && x.id !== e.id && mesmaCategoriaEstrutural(project, e, x))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Rótulo curto do elemento para mensagens e listas: `P2 (c2)` quando tem marca, senão o id. */
export function rotuloElementoMarca(project: Project, e: ElementoEstrutural): string {
  const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
  return marca ? `${marca} (${e.id})` : `${prefixoMarcaEstrutural(e, project)}? (${e.id})`;
}

/**
 * "Renumerar marcas": calcula as atribuições pela convenção escolhida (sem alterar as fixas) e aplica as mudanças
 * num único comando desfazível. Devolve quantas marcas mudaram.
 */
export function renumerarMarcasEstruturais(
  opcoes: OpcoesRenumeracaoMarcas = {},
  project: Project = editor.project,
  selection: readonly Id[] = useUi.getState().selection,
): number {
  const selecao = opcoes.selecao ?? opcoes.ids ?? selection;
  const escopo = opcoes.escopo ?? (selection.some((id) => isElementoEstrutural(project.elements[id])) ? 'selecao' : 'todaEstrutura');
  const atribuicoes = calcularRenumeracaoMarcas(project, { ...opcoes, escopo, selecao });
  const mudancas = atribuicoes
    .filter((a) => {
      const e = project.elements[a.id];
      return !!e && isElementoEstrutural(e) && e.marcaFixa !== true && a.marcaNova !== a.marcaAtual;
    })
    .map((a) => ({ id: a.id, marca: a.marcaNova }));
  if (mudancas.length === 0) return 0;
  const lang = useI18n.getState().lang;
  editor.store.exec({ type: 'setMarcasEstruturais', assignments: mudancas }, t(lang, 'rnm_undo'));
  return mudancas.length;
}
