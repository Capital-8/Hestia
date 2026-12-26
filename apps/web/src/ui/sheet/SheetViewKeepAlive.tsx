import { useRef, type CSSProperties, type ReactElement } from 'react';
import { projectSheets, type Id, type Project } from '@hestia/model';
import { SheetStage } from './SheetStage.tsx';

export const TETO_PRANCHAS_KEEP_ALIVE = 2;

export interface EstadoKeepAlivePranchas {
  geracao: number;
  ids: Id[];
}

/**
 * Atualiza a lista LRU de pranchas mantidas montadas (oculta com `display: none` quando inativa).
 * Zera tudo ao trocar de projeto (`geracao`), remove pranchas apagadas e mantém no máximo `max` itens.
 */
export function atualizarLruPranchas(
  estado: EstadoKeepAlivePranchas,
  sheetIdAtiva: Id | null,
  geracaoAtual: number,
  idsValidos: ReadonlySet<Id>,
  max = TETO_PRANCHAS_KEEP_ALIVE,
): EstadoKeepAlivePranchas {
  const baseIds = estado.geracao === geracaoAtual ? estado.ids : [];
  const filtrados = baseIds.filter((id) => idsValidos.has(id));
  if (sheetIdAtiva && idsValidos.has(sheetIdAtiva)) {
    const semAtiva = filtrados.filter((id) => id !== sheetIdAtiva);
    semAtiva.push(sheetIdAtiva);
    while (semAtiva.length > max) semAtiva.shift();
    return { geracao: geracaoAtual, ids: semAtiva };
  }
  return { geracao: geracaoAtual, ids: filtrados };
}

const ATIVO_STYLE: CSSProperties = { display: 'contents' };
const OCULTO_STYLE: CSSProperties = { display: 'none' };

/**
 * Mantém até 2 pranchas recentemente visitadas montadas em segundo plano (congeladas quando inativas)
 * para que voltar a uma prancha sem mudança do modelo seja instantâneo, sem refazer o DOM `<svg>`.
 * Todas as instâncias são descartadas ao trocar de projeto (`geracaoDoProjeto`).
 */
export function SheetViewKeepAlive({
  project,
  geracao,
  activeSheetId,
}: {
  project: Project;
  geracao: number;
  activeSheetId: Id | null;
}): ReactElement | null {
  const estadoRef = useRef<EstadoKeepAlivePranchas>({ geracao, ids: [] });
  const idsValidos = new Set(projectSheets(project).map((s) => s.id));
  const proximo = atualizarLruPranchas(estadoRef.current, activeSheetId, geracao, idsValidos);
  estadoRef.current = proximo;

  if (proximo.ids.length === 0) return null;
  return (
    <>
      {proximo.ids.map((id) => {
        const ativo = id === activeSheetId;
        return (
          <div key={`${geracao}:${id}`} style={ativo ? ATIVO_STYLE : OCULTO_STYLE}>
            <SheetStage sheetId={id} ativo={ativo} />
          </div>
        );
      })}
    </>
  );
}
