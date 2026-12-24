import { ID_QUADRO_ELETRICO, type Id, type Project } from '@hestia/model';
import { useUi } from '../../editor/state.ts';

/** Abre a janela "Montar quadro" do quadro informado. */
export function abrirMontagemDoQuadro(quadroId: string): void {
  useUi.setState({ dialog: 'montarQuadro', dialogArg: quadroId });
}

/** Duplo clique numa peça da vista: abre a janela quando ela é um quadro de distribuição. */
export function abrirMontagemSeForQuadro(p: Project, id: Id): boolean {
  const e = p.elements[id];
  if (e?.kind !== 'component' || e.familyId !== ID_QUADRO_ELETRICO) return false;
  abrirMontagemDoQuadro(id);
  return true;
}
