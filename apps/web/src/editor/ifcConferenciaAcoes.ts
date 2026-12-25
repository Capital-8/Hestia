import type { Id } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import { caixaDosElementos } from './ifcConferencia.ts';

/**
 * Botão "Localizar na planta": seleciona os itens do grupo e enquadra a caixa deles na planta do nível do primeiro.
 * Só lê o projeto atual (sem recalcular o modelo).
 */
export function localizarNaPlanta(ids: readonly Id[]): boolean {
  const p = editor.project;
  const existentes = ids.filter((id) => p.elements[id] !== undefined);
  if (existentes.length === 0) return false;
  const primeiro = p.elements[existentes[0]!];
  const levelId = primeiro && 'levelId' in primeiro && typeof primeiro.levelId === 'string' ? primeiro.levelId : null;
  if (levelId) {
    const ui = useUi.getState();
    if (ui.levelId !== levelId) editor.selectLevel(levelId);
    else if (ui.view !== 'plan') editor.setView('plan');
  }
  useUi.setState({ selection: existentes, selectedLevel: null });
  const caixa = caixaDosElementos(p, existentes);
  if (caixa) editor.zoomToBox(caixa);
  return true;
}
