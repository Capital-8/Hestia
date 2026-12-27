/**
 * Ligação das portas de ação/sessão/captura com o app real (ADR 0060, docs/ia/PLANO.md §5.2): o registro único de
 * ações (`actions/registry.ts`), o serviço de sessões (`session/host.ts`) e a captura PNG. `supApp.ts` entrega estas
 * dependências ao núcleo dos suplementos; os testes injetam dublês em `actionPorts.ts`.
 */
import { ownerOfAction } from '@hestia/action-api';
import { capture, describe, list, registerContributedActions, run } from '../actions/registry.ts';
import { sessions } from '../session/host.ts';
import { appIdIssuer } from './appModelPort.ts';
import type { PluginActionDeps } from './actionPorts.ts';

/**
 * Ids das cotas automáticas no resultado de uma ação do host. São determinísticos (`auto-<nível>-<lado>-…`) para a nova
 * geração substituir a anterior, então não passam por `newId` e precisam ser reconhecidos à parte.
 */
export function idsFixosDoHost(commands: readonly unknown[] | undefined): string[] {
  const ids: string[] = [];
  for (const c of commands ?? []) {
    const { type, dimension } = (c ?? {}) as { type?: unknown; dimension?: { id?: unknown } };
    if (type === 'addDimension' && typeof dimension?.id === 'string' && dimension.id.startsWith('auto-')) ids.push(dimension.id);
  }
  return ids;
}

/** Dependências reais das portas de suplemento. */
export const appActionDeps: PluginActionDeps = {
  actions: {
    list,
    describe,
    async run(id, params, options) {
      const { pluginId } = options;
      if (!pluginId) return run(id, params, { pluginId });
      const r = await run(id, params, { pluginId, newId: (prefixo) => appIdIssuer.issue(pluginId, prefixo) });
      // Só ação do host: os ids que uma ação contribuída devolve vêm do código do suplemento e não valem como emitidos.
      if (ownerOfAction(id) === null) for (const fixo of idsFixosDoHost(r.commands)) appIdIssuer.adopt(pluginId, fixo);
      return r;
    },
  },
  sessions,
  capture,
};

/** Registro das ações contribuídas no catálogo do host: devolve a função que as retira. */
export const registerActions = registerContributedActions;
