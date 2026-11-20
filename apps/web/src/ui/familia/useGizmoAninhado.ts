import type { PecaResolvida } from '@hestia/engine';
import type { VisualizadorFamilia } from '@hestia/render';
import { useEffect, type RefObject } from 'react';
import { caixaMmDoAninhado } from './aninhadoCaixa.ts';
import { alvoGizmoDoAninhado } from './aninhadoGizmo.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Gizmo de mover do módulo aninhado selecionado (D1c). O gizmo aparece só com UM módulo selecionado, na vista 3D, no modo
 * Selecionar e sem explodir: com a caixaria explodida a posição do módulo deixa de ser a da origem.
 */

export function useGizmoAninhado(
  visualizadorRef: RefObject<VisualizadorFamilia | null>,
  pecas: readonly PecaResolvida[],
  explodir: number,
): void {
  const aninhadosSel = useFamilia((s) => s.aninhadosSel);
  const modo3d = useFamilia((s) => s.modo3d);
  const vista = useFamilia((s) => s.vista);
  const ativo = vista === '3d' && modo3d === 'selecionar' && explodir === 0 && aninhadosSel.length === 1;
  const id = ativo ? aninhadosSel[0] : undefined;

  useEffect(() => {
    const vis = visualizadorRef.current;
    if (vis === null || vis === undefined) return;
    const caixa = id === undefined ? null : caixaMmDoAninhado(pecas, id);
    vis.definirGizmoAninhado(caixa === null ? null : alvoGizmoDoAninhado(caixa));
  }, [visualizadorRef, pecas, id]);
}
