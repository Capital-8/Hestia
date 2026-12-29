import { contornoDoElemento, selectedMovables, selectedOpenings, type Contorno } from '@hestia/tools';
import { isComponent, type Id, type Project } from '@hestia/model';
import { alvoComponente3D } from '../viewport/gizmoComponenteOps.ts';
import type { AlvoComponente3D } from '@hestia/render';

/** O que a barrinha pode fazer com a seleção atual. */
export interface ResumoSelecao {
  /** Ids que se movem (peças, paredes, pilares, portas e janelas). */
  ids: Id[];
  girar: boolean;
  /** Componente único com alguma medida editável. */
  tamanho: AlvoComponente3D | null;
}

export function resumoDaSelecao(p: Project, selecao: readonly Id[]): ResumoSelecao {
  const todos = [...selecao];
  const pecas = [...new Set([...todos.filter((id) => isComponent(p.elements[id])), ...selectedMovables(p, todos)])];
  const ids = [...new Set([...pecas, ...selectedOpenings(p, todos)])];
  const alvo = todos.length === 1 ? alvoComponente3D(p, todos[0]!) : null;
  return { ids, girar: pecas.length > 0, tamanho: alvo && (alvo.editavelL || alvo.editavelA || alvo.editavelP) ? alvo : null };
}

export const contornosDe = (p: Project, ids: readonly Id[]): Contorno[] => ids.flatMap((id) => contornoDoElemento(p, id));
