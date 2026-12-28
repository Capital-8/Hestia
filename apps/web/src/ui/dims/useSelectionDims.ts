import { useMemo } from 'react';
import { dimensionSettingsOf } from '@hestia/model';
import { registerBuiltinDimProviders, selectionDims, type DimContext, type TempDim } from '@hestia/tools';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { selectionDimsSuspended } from './dimsActions.ts';
import { sectionLevelDims } from './sectionLevelDims.ts';

// Inicialização do editor: liga os provedores que acompanham o Hestia (idempotente).
registerBuiltinDimProviders();

/** Contexto de cotas do nível atual com as trocas de referência da sessão. */
export function useDimContext(): DimContext {
  const project = useProject();
  const levelId = useUi((s) => s.levelId);
  const overrides = useUi((s) => s.dimOverrides);
  const customTargets = useUi((s) => s.dimTargets);
  // Planta dona das anotações da vista (a mesma regra da ferramenta de cota): as cotas dela é que se prendem à seleção.
  const planViewId = useUi((s) => s.planViewId);
  const areaPlanId = useUi((s) => s.areaPlanId);
  const planKind = useUi((s) => s.planKind);
  return useMemo(() => {
    const planId = editor.plantaDonaDasAnotacoes();
    return { project, levelId, ...(planId ? { planId } : {}), settings: dimensionSettingsOf(project), overrides, customTargets };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a planta dona vem do estado da interface (planViewId/areaPlanId/planKind)
  }, [project, levelId, overrides, customTargets, planViewId, areaPlanId, planKind]);
}

/**
 * Cotas dinâmicas do que está selecionado: um elemento de `project.elements` com provedor registrado, ou um sujeito
 * fora dele (`'detailLine'`, `'perimeterLine'`, `'grid'`). Recalcula quando o projeto, a seleção, as trocas de
 * referência ou a configuração mudam.
 */
export function useSelectionDims(): TempDim[] {
  const ctx = useDimContext();
  const selection = useUi((s) => s.selection);
  const suspendedVersion = useUi((s) => s.dimsSuspendedVersion);
  // `useDimContext` assina a versão do projeto; ler aqui mantém a memo coerente com o desfazer/alteração.
  const version = editor.store.version;
  const view = useUi((s) => s.view);
  const sectionId = useUi((s) => s.sectionId);
  const selectedLevel = useUi((s) => s.selectedLevel);
  return useMemo(
    // No corte, o nível selecionado traz as cotas até os vizinhos (as cotas da seleção de elementos são de planta).
    () => (view === 'section' ? sectionLevelDims(ctx.project, sectionId, selectedLevel) : selectionDimsSuspended(suspendedVersion, version) ? [] : selectionDims(ctx, selection)),
    [ctx, selection, suspendedVersion, version, view, sectionId, selectedLevel],
  );
}

/** Cotas da prévia da ferramenta ativa (vazio para Selecionar ou ferramenta sem `tempDims`). */
export function toolDims(overrides: DimContext['overrides']): TempDim[] {
  const tool = editor.activeTool;
  // Mover e Copiar já mostram a distância no rótulo do cursor: a cota repetiria o número.
  return tool.id === 'select' || tool.id === 'move' || tool.id === 'copy' || !tool.tempDims ? [] : tool.tempDims(overrides);
}
