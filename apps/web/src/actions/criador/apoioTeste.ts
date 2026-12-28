/** Só para testes: roda as ações do criador sobre um projeto em memória, como o hospedeiro faz. */
import { createActionRegistry, type ActionContext } from '@hestia/action-api';
import { applyCommand, createEmptyProject, type Command, type Familia } from '@hestia/model';
import { criadorActions } from './index.ts';

export function bancada(): { chamar: <T = Record<string, unknown>>(acao: string, params: Record<string, unknown>) => Promise<T>; familia: () => Familia; projeto: ReturnType<typeof createEmptyProject> } {
  const registro = createActionRegistry(criadorActions);
  const projeto = createEmptyProject('teste');
  let n = 0;
  let familiaId = '';
  const contexto = { sessionId: 't', pluginId: null, rev: 1, read: () => projeto, newId: (p: string) => `${p}_${++n}` } as unknown as ActionContext;
  return {
    projeto,
    familia: () => projeto.componentFamilies![familiaId]!,
    async chamar<T>(acao: string, params: Record<string, unknown>): Promise<T> {
      const r = await registro.run(acao, acao === 'criador.criar' || familiaId === '' ? params : { familiaId, ...params }, contexto);
      for (const c of r.commands ?? []) applyCommand(projeto, c as Command);
      if (acao === 'criador.criar') familiaId = (r.result as { familiaId: string }).familiaId;
      return r.result as T;
    },
  };
}
