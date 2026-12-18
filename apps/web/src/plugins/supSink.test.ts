/**
 * Plataforma (docs/plugins/11): portas de cena no script. Testa a fábrica (`scriptPortsFactory`) e o repasse pelo
 * `SupplementRuntime` usando o runtime REAL do Worker num duplo em memória.
 */
import { createZip } from '@hestia/io';
import { createEmptyProject, makeWall, pluginElementData, ProjectStore } from '@hestia/model';
import { ContributionRegistry, ScriptHost, installWorkerRuntime, type WorkerLike } from '@hestia/plugin-api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModelPort, setPluginInfoResolver } from './appModelPort.ts';
import { FsBridge, createBrowserFsBackend, type FsDeliverFile } from './fsBridge.ts';
import { scriptPortsFactory } from './supSink.ts';
import { KvPackageStore, MemoryKv } from './supStore.ts';
import { SupplementRuntime } from './supRuntime.ts';

function inMemoryWorker(): WorkerLike {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  let dead = false;
  const w: WorkerLike = {
    onmessage: null, onerror: null,
    postMessage: (m) => { if (!dead) setTimeout(() => scope.onmessage?.({ data: m }), 0); },
    terminate: () => { dead = true; },
  };
  scope.postMessage = (m) => { if (!dead) setTimeout(() => w.onmessage?.({ data: m }), 0); };
  installWorkerRuntime(scope, {
    loadModule: (code) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

afterEach(() => {
  setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
});

describe('scriptPortsFactory: cena tesselada', () => {
  it('injeta sceneRead/sceneTexture e repassa o id da textura', () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const cena = { projectId: 'prj_1', projectName: 'P', entities: [{ id: 'g1', kind: 'generic' }], materials: [], textures: [] };
    const sceneRead = vi.fn(() => cena);
    const sceneTexture = vi.fn((id: string) => ({ mime: 'image/jpeg', bytes: new Uint8Array([id.length]) }));
    const ports = scriptPortsFactory(model, data, { scene: { read: sceneRead, texture: sceneTexture } })('dev.teste.cena', ['scene.read']);
    expect(ports.sceneRead?.()).toEqual(cena);
    expect(ports.sceneTexture?.('Bricks003:color')).toEqual({ mime: 'image/jpeg', bytes: new Uint8Array([15]) });
    expect(sceneRead).toHaveBeenCalledTimes(1);
    expect(sceneTexture).toHaveBeenCalledWith('Bricks003:color');
  });

  it('sem concessão de scene.read, a porta nega; sem fonte, as portas não existem', () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const scene = { read: () => ({}) };
    const semGrant = scriptPortsFactory(model, data, { scene })('dev.teste.cena', ['model.read']);
    expect(() => semGrant.sceneRead?.()).toThrow(/permission_denied: scene\.read/);
    const semFonte = scriptPortsFactory(model, data)('dev.teste.cena', ['scene.read']);
    expect(semFonte.sceneRead).toBeUndefined();
    expect(semFonte.sceneTexture).toBeUndefined();
  });

  it('SupplementRuntime repassa a cena ao Worker e o script lê ctx.scene.read()', async () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const registry = new ContributionRegistry();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.cena', name: 'Teste de cena', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['scene.read'],
    };
    const code = `export async function ler(ctx) {
      if (!ctx.scene) return 'sem';
      const s = await ctx.scene.read();
      return s.projectId + ':' + s.entities[0].kind;
    }`;
    const bytes = createZip([{ path: 'manifest.json', data: JSON.stringify(manifest) }, { path: 'main.js', data: code }]);
    const rt = new SupplementRuntime({
      store: new KvPackageStore(new MemoryKv()),
      createWorker: () => inMemoryWorker(),
      registry, model, data,
      scene: { read: () => ({ projectId: 'prj_1', projectName: 'P', entities: [{ id: 'g1', kind: 'generic' }], materials: [], textures: [] }) },
      setInfoResolver: setPluginInfoResolver,
      defer: (fn) => fn(),
    });
    expect((await rt.install({ kind: 'package', bytes })).ok).toBe(true);
    expect(await rt.approve('dev.teste.cena', ['scene.read'])).toEqual({ ok: true, state: 'active' });
    expect(await rt.runHandler('dev.teste.cena', 'ler')).toEqual({ ok: true, value: 'prj_1:generic' });
  });
});

describe('scriptPortsFactory e runtime: arquivos (`io.file` / ctx.fs)', () => {
  it('a fábrica expõe fs.* e confere io.file a cada chamada; release chama a limpeza', async () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const release = vi.fn(async () => undefined);
    const fs = {
      pick: vi.fn(async () => ({ name: 'a.txt', bytes: new Uint8Array([1]) })),
      saveBegin: vi.fn(async () => ({ id: 's1' })),
      saveChunk: vi.fn(async () => undefined),
      saveEnd: vi.fn(async () => ({ name: 'a.txt' })),
      saveAbort: vi.fn(async () => undefined),
      release,
    };
    const sem = scriptPortsFactory(model, data, { fs })('dev.teste.fs', ['model.read']);
    expect(sem.fsPick).toBeDefined();
    await expect(sem.fsPick!({})).rejects.toThrow(/permission_denied: io\.file/);
    expect(fs.pick).not.toHaveBeenCalled();
    sem.release?.();
    expect(release).toHaveBeenCalledWith('dev.teste.fs');

    const com = scriptPortsFactory(model, data, { fs })('dev.teste.fs', ['io.file']);
    expect(await com.fsPick!({ extensions: ['txt'] })).toEqual({ name: 'a.txt', bytes: new Uint8Array([1]) });
    const semPorta = scriptPortsFactory(model, data)('dev.teste.fs', ['io.file']);
    expect(semPorta.fsPick).toBeUndefined();
    expect(semPorta.release).toBeUndefined();
  });

  it('runtime repassa ctx.fs ao Worker e limpa sessão órfã ao desativar', async () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const registry = new ContributionRegistry();
    const entregues: FsDeliverFile[] = [];
    const backend = createBrowserFsBackend({
      showSaveFilePicker: null,
      pick: async () => ({ name: 'entrada.txt', bytes: new TextEncoder().encode('oi') }),
      deliver: async (f) => {
        entregues.push(f);
        return 'baixado' as const;
      },
    });
    const abortSpy = vi.spyOn(backend, 'saveAbort');
    const fs = new FsBridge({ backend });
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.fs', name: 'Teste de arquivos', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['io.file'],
    };
    const code = `export async function abrir(ctx) {
      if (!ctx.fs) return 'sem';
      const p = await ctx.fs.pick({ extensions: ['txt'] });
      return p ? p.name + ':' + new TextDecoder().decode(p.bytes) : 'cancelado';
    }
    export async function salvar(ctx) {
      const r = await ctx.fs.save('saida.txt', 'conteúdo', 'text/plain');
      return r.name;
    }
    export async function iniciar(ctx) {
      const b = await ctx.fs.saveBegin({ name: 'orfa.txt' });
      return b ? b.id : 'cancelado';
    }`;
    const bytes = createZip([{ path: 'manifest.json', data: JSON.stringify(manifest) }, { path: 'main.js', data: code }]);
    const rt = new SupplementRuntime({
      store: new KvPackageStore(new MemoryKv()),
      createWorker: () => inMemoryWorker(),
      registry, model, data, fs,
      setInfoResolver: setPluginInfoResolver,
      defer: (fn) => fn(),
    });
    expect((await rt.install({ kind: 'package', bytes })).ok).toBe(true);
    expect(await rt.approve('dev.teste.fs', ['io.file'])).toEqual({ ok: true, state: 'active' });
    expect(await rt.runHandler('dev.teste.fs', 'abrir')).toEqual({ ok: true, value: 'entrada.txt:oi' });
    expect(await rt.runHandler('dev.teste.fs', 'salvar')).toEqual({ ok: true, value: 'saida.txt' });
    expect(entregues).toHaveLength(1);
    expect(entregues[0]!.name).toBe('saida.txt');
    expect(new TextDecoder().decode(entregues[0]!.bytes)).toBe('conteúdo');

    const aberto = await rt.runHandler('dev.teste.fs', 'iniciar');
    expect(aberto.ok).toBe(true);
    await rt.setEnabled('dev.teste.fs', false);
    await new Promise((r) => setTimeout(r, 5));
    expect(abortSpy).toHaveBeenCalledTimes(1);
  });

  it('sem grant io.file o ctx.fs não existe no Worker', async () => {
    const store = new ProjectStore(createEmptyProject());
    const { model, data } = createModelPort(() => store);
    const fs = {
      pick: vi.fn(async () => null),
      saveBegin: vi.fn(async () => null),
      saveChunk: vi.fn(async () => undefined),
      saveEnd: vi.fn(async () => ({ name: 'x' })),
      saveAbort: vi.fn(async () => undefined),
    };
    const ports = scriptPortsFactory(model, data, { fs })('dev.teste.semfs', ['model.read']);
    const host = new ScriptHost({
      pluginId: 'dev.teste.semfs',
      code: 'export function tem(ctx) { return ctx.fs ? "sim" : "nao"; }',
      limits: { timeoutMs: 2000, memoryMiB: 64, maxCommandsPerAction: 100 },
      grants: ['model.read'],
      ports,
      createWorker: () => inMemoryWorker(),
      log: () => undefined,
      onFailed: () => undefined,
    });
    expect(await host.call('tem')).toBe('nao');
    host.stop();
  });
});

describe('scriptPortsFactory e runtime: dados de plugin por elemento', () => {
  it('ctx.data.element grava, lê, lista e apaga dados ligados a um elemento', async () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }),
    });
    const { model, data } = createModelPort(() => store);
    const registry = new ContributionRegistry();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.dados', name: 'Teste de dados', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['plugindata.rw'],
    };
    const code = `export async function usar(ctx) {
      await ctx.data.element.set('w1', 'carga', { kN: 12.5 });
      const v = await ctx.data.element.get('w1', 'carga');
      const k = await ctx.data.element.keys('w1');
      await ctx.data.element.delete('w1', 'carga');
      return JSON.stringify({ v, k, depois: await ctx.data.element.get('w1', 'carga') ?? null });
    }`;
    const bytes = createZip([{ path: 'manifest.json', data: JSON.stringify(manifest) }, { path: 'main.js', data: code }]);
    const rt = new SupplementRuntime({
      store: new KvPackageStore(new MemoryKv()),
      createWorker: () => inMemoryWorker(),
      registry, model, data,
      setInfoResolver: setPluginInfoResolver,
      defer: (fn) => fn(),
    });
    expect((await rt.install({ kind: 'package', bytes })).ok).toBe(true);
    expect(await rt.approve('dev.teste.dados', ['plugindata.rw'])).toEqual({ ok: true, state: 'active' });
    expect(await rt.runHandler('dev.teste.dados', 'usar')).toEqual({
      ok: true,
      value: JSON.stringify({ v: { kN: 12.5 }, k: ['carga'], depois: null }),
    });
    expect(pluginElementData(store.project, 'dev.teste.dados', 'w1') ?? {}).toEqual({});
  });
});
