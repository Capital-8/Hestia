import {
  ActionError,
  actionIdIssue,
  createActionRegistry,
  createSessionHost,
  type CapturePort as HostCapturePort,
  type DescribedAction,
  type SessionHost,
} from '@hestia/action-api';
import { PermissionDeniedError, validateManifestAny, ContributionRegistry, type ScriptPorts } from '@hestia/plugin-api';
import { describe, expect, it } from 'vitest';
import {
  actionOutcome,
  contributedActionDefs,
  createActionPort,
  createSessionPort,
  scriptActionPorts,
  type ActionCatalog,
  type PluginActionDeps,
  type SessionCatalog,
} from './actionPorts.ts';
import { registrySink } from './supSink.ts';

const PID = 'com.exemplo.cotas';

/** `DescribedAction` mínimo do host (`nivel.criar` é do grupo project; `parede.criar`, de model). */
const descrever = (id: string, group: DescribedAction['group'], mutates: boolean): DescribedAction => ({
  id, group, permission: group === 'query' ? 'model.read' : `actions.${group}`,
  title: { pt: id, en: id }, mutates,
});

const DESCRITAS: readonly DescribedAction[] = [descrever('nivel.criar', 'project', true), descrever('parede.criar', 'model', true)];
const descreverAcao = (id: string): DescribedAction | undefined => DESCRITAS.find((d) => d.id === id);

function catalogo(): ActionCatalog & { chamadas: Array<{ id: string; params: unknown; pluginId: string | null }> } {
  const chamadas: Array<{ id: string; params: unknown; pluginId: string | null }> = [];
  return {
    chamadas,
    list: () => DESCRITAS,
    describe: descreverAcao,
    async run(id, params, options) {
      chamadas.push({ id, params, pluginId: options.pluginId });
      return { commands: [{ type: id, params }], result: { id } };
    },
  };
}

/** Serviço de sessões falso com dono por sessão (o app real usa `sessions.pluginOf`). */
function servicoDeSessoes(host: SessionHost = createSessionHost()): SessionCatalog & { dono: Map<string, string> } {
  const dono = new Map<string, string>();
  return {
    dono,
    open: (options, meta) => {
      const s = host.open(options);
      dono.set(s.id, meta?.pluginId ?? '');
      return s;
    },
    close: (id) => {
      dono.delete(id);
      host.close(id);
    },
    list: () => host.list(),
    info: (id) => host.info(id),
    setCursor: (id, patch) => host.setCursor(id, patch),
    setSelection: (id, ids) => host.setSelection(id, ids),
    pluginOf: (id) => dono.get(id) ?? null,
  };
}

const captura: HostCapturePort = {
  capture: async (r) => ({ kind: r.kind, mime: 'image/png', base64: 'iVBORw0KGgo=', width: r.width ?? 64, height: r.height ?? 64 }),
};

function deps(): PluginActionDeps {
  return { actions: catalogo(), sessions: servicoDeSessoes(), capture: captura };
}

describe('portas de ação/sessão/captura no app', () => {
  it('sem concessão, nenhuma porta responde (e a recusa é de permissão)', async () => {
    const portas = scriptActionPorts(deps(), PID, []);
    expect(() => portas.actionsList?.()).toThrow(PermissionDeniedError);
    expect(() => portas.sessionList?.()).toThrow(/permission_denied: session.own/);
    expect(() => portas.capture?.({ kind: '3d' })).toThrow(/permission_denied: view.capture/);
  });

  it('executa ação do HOST com o pluginId de origem e devolve comandos/resultado', async () => {
    const d = deps();
    const portas = scriptActionPorts(d, PID, ['model.read', 'actions.model']);
    const r = await portas.actionsRun?.('parede.criar', { nivel: 'lv_0' });
    expect(r).toEqual({ commands: [{ type: 'parede.criar', params: { nivel: 'lv_0' } }], result: { id: 'parede.criar' } });
    expect((d.actions as ReturnType<typeof catalogo>).chamadas).toEqual([{ id: 'parede.criar', params: { nivel: 'lv_0' }, pluginId: PID }]);
    // Grupo à parte: `nivel.criar` exige actions.project.
    await expect(portas.actionsRun?.('nivel.criar', {})).rejects.toThrow(/permission_denied: actions.project/);
  });

  it('o catálogo público traz a permissão do grupo (o agente descobre o que pode chamar)', () => {
    const api = createActionPort(deps().actions);
    expect(api.list().map((a) => [a.id, a.permission])).toEqual([
      ['nivel.criar', 'actions.project'],
      ['parede.criar', 'actions.model'],
    ]);
    expect(api.describe('parede.criar')?.title).toEqual({ pt: 'parede.criar', en: 'parede.criar' });
    expect(api.describe('nao.existe')).toBeUndefined();
  });

  it('ação contribuída: namespace `<pluginId>:<id>`, handler chamado e comandos devolvidos', async () => {
    const chamadas: Array<{ handler: string; params: unknown }> = [];
    const defs = contributedActionDefs(
      PID,
      [{ id: 'cotas.padrao', title: 'Cotas padrão', group: 'model', mutates: true, handler: 'cotas' }],
      async (handler, params) => {
        chamadas.push({ handler, params });
        return { commands: [{ type: 'addDimension', params }], result: { criadas: 2 } };
      },
    );
    expect(defs[0]?.id).toBe('com.exemplo.cotas:cotas.padrao');
    expect(actionIdIssue(defs[0]!.id)).toBeNull();
    expect(defs[0]).toMatchObject({ group: 'model', headless: true, mutates: true, title: { pt: 'Cotas padrão', en: 'Cotas padrão' } });

    const registro = createActionRegistry(defs);
    const r = await registro.run('com.exemplo.cotas:cotas.padrao', { nivel: 'lv_0' }, { sessionId: PID, pluginId: PID, rev: 1, read: () => ({}), newId: () => 'x' });
    expect(chamadas).toEqual([{ handler: 'cotas', params: { nivel: 'lv_0' } }]);
    expect(r.commands).toEqual([{ type: 'addDimension', params: { nivel: 'lv_0' } }]);
    expect(r.result).toEqual({ criadas: 2 });
  });

  it('ação contribuída que devolve só `result` não entra no caminho de escrita', async () => {
    const defs = contributedActionDefs(PID, [{ id: 'resumo', title: 'Resumo', group: 'query', mutates: false, handler: 'resumo' }], async () => ({ total: 3 }));
    const resultado = await defs[0]!.run({ sessionId: PID, pluginId: PID, rev: 1, read: () => ({}), newId: () => 'x' }, {});
    expect(resultado).toEqual({ result: { total: 3 } });
    expect(actionOutcome({ commands: [{ type: 'x' }], result: 1 })).toEqual({ commands: [{ type: 'x' }], result: 1 });
  });

  it('limite: lote acima do teto e profundidade da cadeia de ações', async () => {
    const defs = contributedActionDefs(
      PID,
      [{ id: 'lote', title: 'Lote', group: 'model', mutates: true, handler: 'lote' }],
      async () => ({ commands: [{}, {}] }),
      1,
    );
    await expect(defs[0]!.run({ sessionId: PID, pluginId: PID, rev: 1, read: () => ({}), newId: () => 'x' }, {})).rejects.toBeInstanceOf(ActionError);
    await expect(defs[0]!.run({ sessionId: PID, pluginId: PID, rev: 1, read: () => ({}), newId: () => 'x' }, {})).rejects.toThrow(/acima de 1 comandos/);

    // Ação contribuída que chama outra ação pelo mesmo `ctx.actions` não passa de 3 níveis.
    const ref: { portas?: ScriptPorts } = {};
    const recursivo: ActionCatalog = {
      list: () => DESCRITAS,
      describe: () => descrever('parede.criar', 'model', true),
      run: async () => {
        await ref.portas?.actionsRun?.('parede.criar', {});
        return { commands: [] };
      },
    };
    const portas = scriptActionPorts({ actions: recursivo, sessions: servicoDeSessoes(), capture: captura }, PID, ['model.read', 'actions.model']);
    ref.portas = portas;
    await expect(portas.actionsRun?.('parede.criar', {})).rejects.toMatchObject({ code: 'depth' });
  });

  it('sessões: cada suplemento só vê e dirige as PRÓPRIAS', () => {
    const servico = servicoDeSessoes();
    const port = createSessionPort(servico);
    const outro = port.open({ name: 'outro' }, 'outro.plugin');
    const minha = port.open({ name: 'minhas cotas' }, PID);
    expect(port.list(PID).map((s) => s.id)).toEqual([minha.id]);
    expect(port.info(minha.id, PID).name).toBe('minhas cotas');
    expect(() => port.info(outro.id, PID)).toThrow(/não pertence/);
    expect(() => port.close(outro.id, PID)).toThrow(/não pertence/);
    expect(port.setCursor(minha.id, { x: 1, y: 2 }, PID).cursor).toMatchObject({ x: 1, y: 2 });
    expect(port.setSelection(minha.id, ['parede_1'], PID).selection).toEqual(['parede_1']);
    port.close(minha.id, PID);
    expect(port.list(PID)).toEqual([]);
  });

  it('captura PNG com `view.capture` e seleção pela porta do Worker', async () => {
    const portas = scriptActionPorts(deps(), PID, ['model.read', 'session.own', 'view.capture']);
    await expect(portas.capture?.({ kind: 'plan', levelId: 'lv_0', width: 320, height: 240 })).resolves.toMatchObject({ kind: 'plan', mime: 'image/png', width: 320, height: 240 });
    expect(() => portas.capture?.({ kind: 'belt' })).toThrow(/inválido/);

    const sessao = await portas.sessionOpen?.({ name: 'cotas', cursor: { x: 3, y: 4, label: 'IA' }, view: { kind: '3d' } });
    expect(sessao).toMatchObject({ name: 'cotas', view: { kind: '3d' }, cursor: { x: 3, y: 4, label: 'IA' } });
    const id = (sessao as { id: string }).id;
    expect(await portas.sessionSelection?.(id, ['parede_1'])).toEqual(['parede_1']);
    expect(await portas.sessionSelection?.(id)).toEqual(['parede_1']);
    expect(await portas.sessionCursor?.(id, { y: 9 })).toMatchObject({ x: 3, y: 9 });
    expect(await portas.sessionList?.()).toHaveLength(1);
  });
});

describe('publicação das ações contribuídas (supSink)', () => {
  const manifesto = (runtime: 'script' | 'external' = 'script'): Record<string, unknown> => {
    const raw: Record<string, unknown> = {
      manifestVersion: 2, id: PID, name: 'Cotas padrão', version: '1.0.0', hestiaApi: '1.0', runtime,
      ...(runtime === 'script' ? { entry: 'main.js' } : { external: { kind: 'agent' } }),
      capabilities: ['model.read', 'actions.contribute'],
      contributes: { actions: [{ id: 'cotas.padrao', title: 'Cotas', group: 'model', mutates: true, handler: 'cotas' }] },
    };
    const r = validateManifestAny(raw);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return raw;
  };

  it('publica com `actions.contribute` e retira ao desativar; sem a concessão não publica', () => {
    const registry = new ContributionRegistry();
    const publicadas: string[] = [];
    const sink = registrySink(
      registry,
      () => undefined,
      (pluginId, actions) => {
        const ids = actions.map((a) => `${pluginId}:${a.id}`);
        publicadas.push(...ids);
        return () => { publicadas.splice(0, publicadas.length); };
      },
    );
    const undo = sink.register(PID, manifesto(), ['model.read', 'actions.contribute']);
    expect(publicadas).toEqual([`${PID}:cotas.padrao`]);
    expect(registry.has(PID)).toBe(true);
    undo();
    expect(publicadas).toEqual([]);
    expect(registry.has(PID)).toBe(false);

    const semConcessao = registrySink(registry, () => undefined, () => { throw new Error('não devia publicar'); });
    semConcessao.register(PID, manifesto(), ['model.read'])();
    expect(registry.has(PID)).toBe(false);
  });
});
