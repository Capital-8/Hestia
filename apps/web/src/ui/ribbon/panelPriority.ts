import type { RibbonItem } from './model.ts';
import { P_CLIPBOARD, P_CREATE, P_GEOMETRY, P_MEASURE, P_MODIFY, P_PROPS, P_SELECT, P_VIEW_MOD } from './panelsShared.ts';

/** Painéis genéricos da aba contextual: são os primeiros a ir para o botão suspenso quando falta largura. */
const GENERICOS = new Set([P_CLIPBOARD.id, P_GEOMETRY.id, P_VIEW_MOD.id, P_CREATE.id, P_MEASURE.id]);
const NORMAIS = new Set([P_PROPS.id, P_MODIFY.id]);

/**
 * Prioridade de recolhimento de um painel: Selecionar e os do assunto (Editar perímetro etc.) ficam; os genéricos saem
 * antes. Na aba Sistemas por disciplina (decisão do dono, 12/12), os grupos da direita (Ligações, HVAC, Incêndio) viram
 * um botão só primeiro; Hidráulica e Elétrico são os últimos a recolher. Guia e Plantas saem antes de todos.
 * Em qualquer aba, o painel em que nada está disponível ainda (`itens` todos "em breve") cede o lugar aos que funcionam.
 */
export function prioridadeDoPainel(id: string, itens?: readonly RibbonItem[]): number {
  if (itens && itens.length > 0 && itens.every(indisponivel)) return 0;
  if (id === 'sis-hidraulica' || id === 'sis-eletrico') return 5;
  if (id === 'sis-incendio') return 4;
  if (id === 'sis-hvac') return 3;
  if (id === 'sis-ligacoes') return 2;
  if (id === 'sis-guia' || id === 'sis-plantas') return 1;
  if (id === P_SELECT.id) return 3;
  if (GENERICOS.has(id)) return -1;
  if (NORMAIS.has(id)) return 1;
  return 2;
}

/** Item sem nada para fazer: "em breve", ou um grupo (pilha, botão dividido) só com itens assim. */
function indisponivel(item: RibbonItem): boolean {
  if (item.kind === 'stack') return item.items.every(indisponivel);
  if (item.kind === 'split') return indisponivel(item.main) && item.menu.every(indisponivel);
  return item.kind === 'soon';
}
