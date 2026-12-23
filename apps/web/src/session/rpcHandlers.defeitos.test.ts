/**
 * Frente MCP 1 de 3 no host real: comando desconhecido recusa sem lote/desfazer e o desfazer percorre vários
 * passos da mesma sessão em ordem, parando antes de edição manual.
 */
import { describe, expect, it } from 'vitest';
import type { ActionResult, CaptureResult } from '@hestia/action-api';
import { ProjectStore, createEmptyProject, makeWall } from '@hestia/model';
import { RevisionHost } from '../actions/rev.ts';
import { previewCommands, type RehearsalDiff } from '../actions/preview.ts';
import { createAuditLog } from './audit.ts';
import { createSessionService, type SessionService } from './host.ts';
import { createRpcHandlers, type RpcPorts } from './rpcHandlers.ts';

type Rpc = (metodo: string, params?: Record<string, unknown>) => Promise<unknown>;
const PNG: CaptureResult = { kind: 'plan', mime: 'image/png', base64: 'iVBORw0KGgo=', width: 640, height: 480 };

interface Bancada {
  readonly store: ProjectStore;
  readonly sessoes: SessionService;
  readonly rpc: Rpc;
  readonly rev: () => number;
  readonly sessaoId: string;
  readonly parede: (id: string) => unknown;
}

function montar(): Bancada {
  const store = new ProjectStore(createEmptyProject('pt'));
  const revision = new RevisionHost(store);
  const sessoes = createSessionService({ audit: createAuditLog(500) });
  const portas: RpcPorts = {
    sessions: sessoes,
    list: () => [],
    describe: () => undefined,
    run: async (): Promise<ActionResult> => ({ result: null }),
    capture: { capture: async () => PNG },
    preview: (commands): RehearsalDiff => previewCommands(store, commands),
    checkRev: (rev) => revision.check(rev),
    rev: () => revision.rev(),
    store,
  };
  const handlers = createRpcHandlers(portas);
  const rpc: Rpc = async (metodo, params = {}) => {
    const handler = handlers[metodo];
    if (!handler) throw new Error(`método sem handler: ${metodo}`);
    return handler(params);
  };
  const sessao = sessoes.open({ name: 'Agente', agent: 'mcp' });
  const tipo = store.project.defaults.wallTypeId;
  return {
    store,
    sessoes,
    rpc,
    rev: () => revision.rev(),
    sessaoId: sessao.id,
    parede: (id: string) => ({ type: 'addWall', wall: makeWall({ id, typeId: tipo, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }) }),
  };
}

function ids(b: Bancada): string[] {
  return Object.keys(b.store.project.elements).sort();
}

function pranchaComMuitos(store: ProjectStore): void {
  const tipo = store.project.defaults.wallTypeId;
  store.exec({
    type: 'addWall',
    wall: makeWall({ id: 'existente', typeId: tipo, levelId: 'lv_0', a: { x: 10, y: 0 }, b: { x: 12, y: 0 } }),
  });
}

describe('comando inexistente (D2/D3)', () => {
  it('apply recusa comando desconhecido com invalid_params, sem lote e sem remover o lote anterior no undo', async () => {
    const b = montar();
    pranchaComMuitos(b.store);
    const aplicado = await b.rpc('apply', {
      sessionId: b.sessaoId,
      label: 'parede real',
      rev: b.rev(),
      commands: [b.parede('w_ok')],
    });
    expect(aplicado).toMatchObject({ ok: true, applied: 1 });
    expect(ids(b)).toEqual(['existente', 'w_ok']);

    const antes = b.rev();
    await expect(
      b.rpc('apply', {
        sessionId: b.sessaoId,
        label: 'comando falso',
        rev: antes,
        commands: [{ type: '__naoexiste__' }],
      }),
    ).rejects.toMatchObject({ code: 'invalid_params', message: expect.stringMatching(/desconhecido/i) });
    expect(ids(b)).toEqual(['existente', 'w_ok']);
    expect(b.rev()).toBe(antes);

    // A chamada que não mudou nada não pode fazer o undo seguinte levar o lote real junto.
    await expect(b.rpc('undo', { sessionId: b.sessaoId })).resolves.toMatchObject({ ok: false, code: 'undo_not_mine' });
    expect(ids(b)).toEqual(['existente', 'w_ok']);
  });

  it('ensaio (dryRun) de comando desconhecido também é recusado', async () => {
    const b = montar();
    await expect(
      b.rpc('apply', {
        sessionId: b.sessaoId,
        label: 'ensaio',
        rev: b.rev(),
        commands: [{ type: '__naoexiste__' }],
        dryRun: true,
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
    expect(b.store.canUndo).toBe(false);
  });
});

describe('desfazer vários passos do agente em ordem (D4)', () => {
  it('dois passos da mesma sessão são desfeitos um a um, sem tocar nos demais', async () => {
    const b = montar();
    pranchaComMuitos(b.store);
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'passo 1', rev: b.rev(), commands: [b.parede('w1')] });
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'passo 2', rev: b.rev(), commands: [b.parede('w2')] });
    expect(ids(b)).toEqual(['existente', 'w1', 'w2']);

    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: true });
    expect(ids(b)).toEqual(['existente', 'w1']);
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: true });
    expect(ids(b)).toEqual(['existente']);
    // A parede manual anterior ao agente continua lá.
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: false });
    expect(ids(b)).toEqual(['existente']);
  });

  it('edição manual depois interrompe o desfazer do agente', async () => {
    const b = montar();
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'passo 1', rev: b.rev(), commands: [b.parede('w1')] });
    const tipo = b.store.project.defaults.wallTypeId;
    b.store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'manual', typeId: tipo, levelId: 'lv_0', a: { x: 5, y: 0 }, b: { x: 7, y: 0 } }),
    });
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: false, code: 'undo_not_mine' });
    expect(ids(b)).toEqual(['manual', 'w1']);
  });

  it('edição manual entre dois passos: desfaz o último e para antes do manual', async () => {
    const b = montar();
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'passo 1', rev: b.rev(), commands: [b.parede('w1')] });
    const tipo = b.store.project.defaults.wallTypeId;
    b.store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'manual', typeId: tipo, levelId: 'lv_0', a: { x: 5, y: 0 }, b: { x: 7, y: 0 } }),
    });
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'passo 2', rev: b.rev(), commands: [b.parede('w2')] });
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: true });
    expect(ids(b)).toEqual(['manual', 'w1']);
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: false, code: 'undo_not_mine' });
    expect(ids(b)).toEqual(['manual', 'w1']);
  });

  it('lotes do mesmo group viram um único passo de desfazer', async () => {
    const b = montar();
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'p1', rev: b.rev(), commands: [b.parede('w1')], group: 'pedido' });
    await b.rpc('apply', { sessionId: b.sessaoId, label: 'p2', rev: b.rev(), commands: [b.parede('w2')], group: 'pedido' });
    expect(ids(b)).toEqual(['w1', 'w2']);
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: true });
    expect(ids(b)).toEqual([]);
    expect(b.store.canUndo).toBe(false);
    expect(await b.rpc('undo', { sessionId: b.sessaoId })).toMatchObject({ ok: false, code: 'empty' });
  });
});
