import { applyPluginBatch, createEmptyProject, makeWall, PluginIdIssuer, ProjectStore } from '@hestia/model';
import { PermissionDeniedError } from '@hestia/plugin-api';
import { pluginEventsApi, type ModelEventKind, type ModelEventPayload } from '@hestia/plugin-api/src/modelEvents.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_EVENT_LIMITS, ModelEventBroker, type ModelEventBrokerOptions } from './modelEvents.ts';

const PID = 'dev.exemplo.updater';
const OTHER = 'dev.outro.ouvinte';

function wallCmd(id: string) {
  return {
    type: 'addWall',
    wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }),
  };
}

function setup(overrides: Partial<ModelEventBrokerOptions> = {}) {
  const store = new ProjectStore(createEmptyProject('pt'));
  const issuer = new PluginIdIssuer();
  const delivered: Array<{ pluginId: string; event: ModelEventKind; payload: ModelEventPayload }> = [];
  const logs: Array<{ level: string; message: string }> = [];
  const writes = new Set<string>([PID, OTHER]);
  let onDeliver: (
    pluginId: string,
    event: ModelEventKind,
    payload: ModelEventPayload,
  ) => unknown | Promise<unknown> = () => undefined;
  const broker = new ModelEventBroker({
    store,
    issuer,
    deliver: (pluginId, event, payload) => {
      delivered.push({ pluginId, event, payload });
      return onDeliver(pluginId, event, payload);
    },
    hasWrite: (id) => writes.has(id),
    pluginInfo: (id) => ({ name: id === PID ? 'Exemplo' : id, dataSchema: 1, version: '1.0.0' }),
    log: (level, message) => logs.push({ level, message }),
    ...overrides,
  });
  const api = {
    store,
    issuer,
    broker,
    delivered,
    logs,
    writes,
    setDeliver(fn: typeof onDeliver) {
      onDeliver = fn;
    },
    wall: wallCmd,
  };
  return api;
}

describe('ModelEventBroker: entrega e eventos', () => {
  it('entrega model.commit ao plugin assinado com payload completo', async () => {
    const { store, broker, delivered } = setup();
    broker.subscribe(PID, 'model.commit');
    store.exec({ type: 'setProjectName', name: 'Casa' });
    await broker.idle();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      pluginId: PID,
      event: 'model.commit',
      payload: { version: store.version, label: 'Renomear projeto', origin: 'user', committed: true },
    });
    expect(delivered[0]!.payload.touchedIds).toContain('__settings__');
    expect(delivered[0]!.payload.pluginId).toBeUndefined();
  });

  it('coalesce mudanças consecutivas da mesma transação num só model.change', async () => {
    const { store, broker, delivered } = setup();
    broker.subscribe(PID, 'model.change');
    store.transaction('Lote', () => {
      store.exec({ type: 'setProjectName', name: 'A' });
      store.exec({ type: 'setProjectName', name: 'B' });
    });
    await broker.idle();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]!.event).toBe('model.change');
    expect(delivered[0]!.payload.label).toBe('Lote');
    expect(delivered[0]!.payload.committed).toBe(false);
    expect(delivered[0]!.payload.touchedIds).toEqual(['__settings__']);
  });

  it('não entrega ao plugin o eco do próprio plugin, mas entrega aos outros ouvintes', async () => {
    const { store, issuer, broker, delivered, setDeliver } = setup();
    const id = issuer.issue(PID, 'w');
    broker.subscribe(PID, 'model.commit');
    broker.subscribe(OTHER, 'model.commit');
    let PIDdeliveries = 0;
    setDeliver((pluginId) => {
      if (pluginId !== PID) return undefined;
      PIDdeliveries += 1;
      if (PIDdeliveries > 1) return undefined;
      return { commands: [{ ...wallCmd(id) }], label: 'eco' };
    });

    store.exec({ type: 'setProjectName', name: 'Casa' });
    await broker.idle();

    // O plugin PID originou a reação: recebeu o commit inicial, mas não o commit do próprio lote.
    expect(delivered.filter((d) => d.pluginId === PID)).toHaveLength(1);
    expect(PIDdeliveries).toBe(1);
    expect(store.project.elements[id]).toBeDefined();
    // OTHER recebe o commit originado por PID (não é eco para ele).
    const other = delivered.filter((d) => d.pluginId === OTHER);
    expect(other).toHaveLength(2);
    expect(other[1]!.payload).toMatchObject({ origin: 'plugin', pluginId: PID, committed: true });
  });

  it('não aplica reações durante undo/redo/load (mas entrega os eventos se assinados)', async () => {
    const { store, issuer, broker, delivered, logs, setDeliver } = setup();
    const ids = [issuer.issue(PID, 'w'), issuer.issue(PID, 'w'), issuer.issue(PID, 'w')];
    let n = 0;
    setDeliver(() => ({ commands: [wallCmd(ids[n++]!)], label: 'não deveria aplicar' }));
    broker.subscribe(PID, ['model.undo', 'model.redo', 'document.open']);

    store.exec({ type: 'setProjectName', name: 'Casa' });
    await broker.idle();
    store.undo();
    await broker.idle();
    store.redo();
    await broker.idle();
    store.load(createEmptyProject('en'));
    await broker.idle();

    expect(delivered.map((d) => d.event)).toEqual(['model.undo', 'model.redo', 'document.open']);
    expect(Object.keys(store.project.elements)).toEqual([]);
    expect(store.canUndo).toBe(false);
    expect(logs.some((l) => l.message.includes('ignorada durante'))).toBe(true);
  });
});

describe('ModelEventBroker: reações', () => {
  it('aplica a reação como UM passo de desfazer (via applyPluginBatch, origem plugin e expectedVersion)', async () => {
    const { store, issuer, broker, setDeliver } = setup();
    const a = issuer.issue(PID, 'w');
    const b = issuer.issue(PID, 'w');
    let versionAtEvent = -1;
    broker.subscribe(PID, 'model.commit');
    setDeliver((_pluginId, _event, payload) => {
      versionAtEvent = payload.version;
      return { commands: [wallCmd(a), wallCmd(b)], label: 'parede dupla' };
    });

    store.exec({ type: 'setProjectName', name: 'Casa' });
    await broker.idle();
    expect(versionAtEvent).toBe(1);
    expect(store.project.elements[a]).toBeDefined();
    expect(store.project.elements[b]).toBeDefined();
    expect(store.undoLabel).toBe('Exemplo: parede dupla');

    store.undo();
    expect(store.project.elements[a]).toBeUndefined();
    expect(store.project.elements[b]).toBeUndefined();
    expect(store.project.name).toBe('Casa');
    expect(store.canUndo).toBe(true);
    // A transação do lote de reação foi um único passo (desfeito de uma vez).
    store.undo();
    expect(store.canUndo).toBe(false);
  });

  it('recusa reação de plugin sem model.write e reação sem commands sem lançar', async () => {
    const { store, issuer, broker, delivered, logs, writes, setDeliver } = setup();
    writes.delete(PID);
    const id = issuer.issue(PID, 'w');
    broker.subscribe(PID, 'model.commit');
    setDeliver((_p, _e, payload) => {
      if (payload.version === 1) return { commands: [wallCmd(id)], label: 'sem permissão' };
      return { label: 'sem commands' };
    });
    store.exec({ type: 'setProjectName', name: 'A' });
    await broker.idle();
    expect(store.project.elements[id]).toBeUndefined();
    expect(logs.some((l) => l.message.includes('falta model.write'))).toBe(true);

    writes.add(PID);
    store.exec({ type: 'setProjectName', name: 'B' });
    await broker.idle();
    expect(store.project.elements[id]).toBeUndefined();
    expect(logs.some((l) => l.message.includes('Reação inválida'))).toBe(true);
    expect(delivered).toHaveLength(2);
  });

  it('revisão otimista: reação enfileirada com versão vencida é recusada; a atual é aplicada', async () => {
    const { store, issuer, broker, logs, setDeliver } = setup();
    const ids = [issuer.issue(PID, 'w'), issuer.issue(PID, 'w')];
    let n = 0;
    broker.subscribe(PID, 'model.commit');
    setDeliver(() => ({ commands: [wallCmd(ids[n++]!)], label: 'reagir' }));

    // Duas edições antes do flush: a primeira reação chega com a versão 1 (já obsoleta).
    store.exec({ type: 'setProjectName', name: 'A' });
    store.exec({ type: 'setProjectName', name: 'B' });
    await broker.idle();

    const walls = Object.keys(store.project.elements);
    expect(walls).toEqual([ids[1]]);
    expect(logs.some((l) => l.message.includes('Revisão desatualizada'))).toBe(true);
  });

  it('guarda de profundidade/loop limita a cadeia de reações a maxChainDepth', async () => {
    const { store, issuer, broker, delivered, logs, setDeliver } = setup({
      limits: { maxChainDepth: 4, maxReactionsPerSecond: 100 },
    });
    broker.subscribe(PID, 'model.commit');
    broker.subscribe(OTHER, 'model.commit');
    // Dois plugins alternando: cada reação de um é evento legítimo (não eco) para o outro.
    // Só PID reage ao evento inicial; depois OTHER reage ao commit de PID, PID ao de OTHER, etc.
    setDeliver((pluginId, _event, payload) => {
      if (pluginId === OTHER && payload.origin === 'user') return undefined;
      return { commands: [wallCmd(issuer.issue(pluginId, 'w'))], label: 'loop' };
    });

    store.exec({ type: 'setProjectName', name: 'Loop' });
    await broker.idle();

    // Reações aplicadas nas profundidades 0..3; a de profundidade 4 é descartada.
    expect(Object.keys(store.project.elements)).toHaveLength(4);
    expect(delivered).toHaveLength(5);
    expect(logs.some((l) => l.message.includes('Cadeia de reações acima do limite'))).toBe(true);
  });

  it('limite de reações por segundo (relógio injetado) descarta excesso', async () => {
    let t = 1000;
    const { store, issuer, broker, delivered, logs, setDeliver } = setup({
      now: () => t,
      limits: { maxChainDepth: 50, maxReactionsPerSecond: 2 },
    });
    const ids = Array.from({ length: 5 }, () => issuer.issue(PID, 'w'));
    let n = 0;
    broker.subscribe(PID, 'model.commit');
    setDeliver(() => ({ commands: [wallCmd(ids[n++]!)], label: 'taxa' }));
    for (let i = 0; i < 4; i++) {
      store.exec({ type: 'setProjectName', name: `N${i}` });
      await broker.idle();
    }
    expect(Object.keys(store.project.elements)).toHaveLength(2);
    expect(delivered).toHaveLength(4);
    expect(logs.some((l) => l.message.includes('limite de reações por segundo'))).toBe(true);
    // Passada a janela, volta a aceitar.
    t += 1001;
    store.exec({ type: 'setProjectName', name: 'Depois' });
    await broker.idle();
    expect(Object.keys(store.project.elements)).toHaveLength(3);
  });
});

describe('ModelEventBroker: limpeza e EventosPort/PluginEventsApi', () => {
  it('unsubscribe, clearPlugin e dispose param entregas; erro do handler é logado e não lança', async () => {
    const { store, broker, delivered, logs, setDeliver } = setup();
    const off = broker.subscribe(PID, 'model.commit');
    broker.subscribe(OTHER, 'model.commit');
    setDeliver((pluginId) => {
      if (pluginId === PID) throw new Error('explodiu');
      return undefined;
    });
    store.exec({ type: 'setProjectName', name: 'A' });
    await broker.idle();
    expect(delivered.map((d) => d.pluginId).sort()).toEqual([OTHER, PID].sort());
    expect(logs.some((l) => l.message.includes('explodiu'))).toBe(true);

    off();
    broker.clearPlugin(OTHER);
    delivered.length = 0;
    store.exec({ type: 'setProjectName', name: 'B' });
    await broker.idle();
    expect(delivered).toEqual([]);

    broker.subscribe(PID, 'model.commit');
    broker.dispose();
    store.exec({ type: 'setProjectName', name: 'C' });
    await broker.idle();
    expect(delivered).toEqual([]);
  });

  it('PluginEventsApi confere events.model + model.read, valida kind e entrega ModelChange completo', async () => {
    const { store, broker } = setup();
    const grants: string[] = [];
    const semNada = pluginEventsApi(broker, PID, () => grants);
    expect(() => semNada.on('model.commit', () => undefined)).toThrow(PermissionDeniedError);
    grants.push('events.model');
    expect(() => semNada.on('model.commit', () => undefined)).toThrow(PermissionDeniedError);
    grants.push('model.read');

    const got: unknown[] = [];
    expect(() => semNada.on('evento.estranho' as ModelEventKind, () => undefined)).toThrow(/desconhecido/);
    const off = semNada.on('model.commit', (change) => {
      got.push(change);
      return null;
    });
    store.exec({ type: 'setProjectName', name: 'Casa' });
    await broker.idle();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: 'model.commit', version: store.version, origin: 'user', committed: true });

    // Revogou a permissão: o handler não é mais chamado.
    grants.splice(grants.indexOf('events.model'), 1);
    store.exec({ type: 'setProjectName', name: 'B' });
    await broker.idle();
    expect(got).toHaveLength(1);
    off();
  });

  it('limites padrão: profundidade 8 e reações em undo/redo/load desligadas', () => {
    expect(DEFAULT_MODEL_EVENT_LIMITS.maxChainDepth).toBe(8);
    expect(DEFAULT_MODEL_EVENT_LIMITS.reactOnUndoRedoLoad).toBe(false);
  });

  it('apply injetado recebe expectedVersion = versão do evento', async () => {
    const calls: Array<{ pluginId: string; label: string; expectedVersion: number }> = [];
    const { store, issuer, broker } = setup();
    const id = issuer.issue(PID, 'w');
    const custom = new ModelEventBroker({
      store,
      issuer,
      deliver: () => ({ commands: [wallCmd(id)], label: 'x' }),
      hasWrite: () => true,
      apply: (pluginId, label, commands, expectedVersion) => {
        calls.push({ pluginId, label, expectedVersion });
        return applyPluginBatch(store, {
          pluginId,
          label: `Exemplo: ${label}`,
          commands,
          isIssuedId: (i) => issuer.has(pluginId, i),
          expectedVersion,
        });
      },
    });
    custom.subscribe(PID, 'model.commit');
    store.exec({ type: 'setProjectName', name: 'Casa' });
    await custom.idle();
    expect(calls).toEqual([{ pluginId: PID, label: 'x', expectedVersion: 1 }]);
    expect(store.project.elements[id]).toBeDefined();
    custom.dispose();
    broker.dispose();
  });
});
