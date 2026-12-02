import type { NoArvore } from '@hestia/engine';
import { editor } from '../../editor/controller.ts';
import { goToIssue } from '../../editor/goToIssue.ts';
import { useUi } from '../../editor/state.ts';

/*
 * Ações do navegador de sistemas (ficha F7). "Selecionar" põe no desenho todos os elementos do nó (um elemento, um sistema,
 * um circuito ou um quadro). "Ir para" usa o caminho do "Ir para" da Verificar rede (`goToIssue`: troca de nível só quando
 * preciso) e centra a vista no componente; num nó de vários elementos vai ao primeiro e deixa todos selecionados.
 */

/** Seleciona todos os elementos do nó (sem mover a vista). */
export function selecionarNo(no: NoArvore): void {
  useUi.setState({ selection: [...no.ids] });
}

/** Leva a vista ao elemento do nó (ou ao primeiro dos seus elementos) e mantém a seleção do nó inteiro. */
export function irParaNo(no: NoArvore): void {
  const alvo = no.elementoId ?? no.ids[0];
  if (alvo === undefined) return;
  goToIssue({ severity: 'warning', code: 'sistemas-navegador', message: no.rotulo, elementId: alvo });
  // O "Ir para" da Verificar rede não enquadra componentes de MEP (não têm caixa nem centro): centra aqui no ponto do componente.
  const el = editor.project.elements[alvo];
  const v = editor.viewport();
  if (el?.kind === 'component' && v) editor.setViewport({ ...v, cx: el.x, cy: el.y });
  if (no.ids.length > 1) useUi.setState({ selection: [...no.ids] });
}
