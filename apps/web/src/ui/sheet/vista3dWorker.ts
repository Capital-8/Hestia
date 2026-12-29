/**
 * Entrada do worker das linhas ocultas da vista 3D (padrão `resolveWorker.ts` / `cenaWorker.ts`): a vista é calculada
 * fora da thread principal. Cliente em `vista3dCliente.ts`, servidor em `vista3dServidor.ts`.
 */
import { instalarServidorVista3d } from './vista3dServidor.ts';

const ehEscopoDeWorker = (): boolean => {
  const g = globalThis as { WorkerGlobalScope?: new () => unknown; window?: unknown };
  return g.window === undefined && typeof g.WorkerGlobalScope === 'function' && (globalThis as unknown) instanceof g.WorkerGlobalScope;
};

if (ehEscopoDeWorker()) {
  instalarServidorVista3d();
}
