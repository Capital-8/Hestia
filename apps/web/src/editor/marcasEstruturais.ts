import {
  atribuicoesDeMarcasEstruturais,
  isElementoEstrutural,
  type Id,
  type Project,
  type TipoElementoEstrutural,
} from '@hestia/model';
import { editor } from './controller.ts';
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
