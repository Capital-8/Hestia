import {
  atribuicoesDeMarcasTabelaFerros,
  elementosEstruturaisComArmadura,
  type Id,
  type MarcaEstruturalAtribuicao,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { t, type Lang } from './i18n.ts';

/**
 * Escopo inicial da tabela de ferros ao abrir o painel: com elementos estruturais selecionados, gera só deles; sem
 * seleção estrutural, `null` (tabela geral do projeto).
 */
export function escopoInicialTabelaFerros(project: Project, selecao: readonly Id[] | undefined): Id[] | null {
  if (!Array.isArray(selecao) || selecao.length === 0) return null;
  const elegiveis = new Set(elementosEstruturaisComArmadura(project).map((e) => e.id));
  const ids: Id[] = [];
  const vistos = new Set<Id>();
  for (const id of selecao) {
    if (!elegiveis.has(id) || vistos.has(id)) continue;
    vistos.add(id);
    ids.push(id);
  }
  return ids.length > 0 ? ids : null;
}

/**
 * Marca/desmarca um elemento no escopo da tabela. Sem escopo explícito (`null` = todos), desmarcar um vira a lista de
 * todos os outros; marcar todos de volta volta a `null` (tabela geral).
 */
export function alternarEscopoElemento(escopoAtual: readonly Id[] | null, todos: readonly Id[], id: Id): Id[] | null {
  const atual = escopoAtual === null ? new Set(todos) : new Set(escopoAtual);
  if (atual.has(id)) atual.delete(id);
  else atual.add(id);
  if (atual.size === 0) return [];
  if (todos.every((x) => atual.has(x))) return null;
  return [...atual];
}

/**
 * Numera automaticamente as marcas estruturais dos elementos com armadura sem marca (P1.., V1.. etc.) numa única
 * atribuição — um passo de desfazer. Devolve as atribuições feitas (vazio se nada precisava numerar).
 */
export function numerarMarcasAoTabelaFerros(store: ProjectStore, lang: Lang = 'pt'): MarcaEstruturalAtribuicao[] {
  const assignments = atribuicoesDeMarcasTabelaFerros(store.project);
  if (assignments.length > 0) {
    store.exec({ type: 'setMarcasEstruturais', assignments }, t(lang, 'tf_undo_numerar'));
  }
  return assignments;
}
