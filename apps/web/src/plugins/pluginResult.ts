import { create } from 'zustand';
import type { IoProgress, SavedFile } from './ioBridge.ts';
import type { HandlerResult } from './supRuntime.ts';

/** Resultado mostrado, com o arquivo que a própria ação gravou (caminho e "Abrir pasta" são do host). */
export type ShownResult = HandlerResult & { saved?: SavedFile };

/** Último resultado de handler a mostrar no diálogo `pluginResult` (um de cada vez; o novo substitui o anterior). */
export const usePluginResult = create<{ result: ShownResult | null }>(() => ({ result: null }));

export const setPluginResult = (result: ShownResult | null): void => usePluginResult.setState({ result });

/** Importação/exportação em andamento (janela com o tempo decorrido e Cancelar). */
export const usePluginIoProgress = create<{ progress: IoProgress | null }>(() => ({ progress: null }));

export const setPluginIoProgress = (progress: IoProgress | null): void => usePluginIoProgress.setState({ progress });

const gravados = new Map<string, { file: SavedFile; at: number }>();

/** Lembra o último arquivo gravado por um suplemento via `ctx.fs`. */
export function rememberSaved(pluginId: string, file: SavedFile, at = Date.now()): void {
  gravados.set(pluginId, { file, at });
}

/** Arquivo gravado DURANTE a ação que deu este resultado; o de uma ação anterior não entra. */
export function withSaved(r: HandlerResult): ShownResult {
  const g = gravados.get(r.pluginId);
  gravados.delete(r.pluginId);
  return g && r.startedAt !== undefined && g.at >= r.startedAt ? { ...r, saved: g.file } : r;
}
