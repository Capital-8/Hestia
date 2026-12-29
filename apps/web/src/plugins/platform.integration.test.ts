/**
 * Plataforma (docs/plugins/11): integração ponta a ponta de jobs, eventos/updaters e assets wasm com o Worker real
 * (duplo em memória), o `SupplementRuntime` e o `JobManager`/`ModelEventBroker`.
 */
import { createZip } from '@hestia/io';
import { PluginIdIssuer, ProjectStore, applyPluginBatch, createEmptyProject } from '@hestia/model';
import { ContributionRegistry, installWorkerRuntime, type WorkerLike } from '@hestia/plugin-api';
import { afterEach, describe, expect, it } from 'vitest';
import { createModelPort, setPluginInfoResolver } from './appModelPort.ts';
import { OverlayStore } from './overlayBridge.ts';
import { KvPackageStore, MemoryKv } from './supStore.ts';
import { SupplementRuntime } from './supRuntime.ts';
import { getWebviewHostProvider } from './webviewBridge.ts';

function inMemoryWorker(): WorkerLike {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  let dead = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      if (!dead) setTimeout(() => scope.onmessage?.({ data: m }), 0);
    },
    terminate: () => {
      dead = true;
    },
  };
  scope.postMessage = (m) => {
    if (!dead) setTimeout(() => w.onmessage?.({ data: m }), 0);
  };
  installWorkerRuntime(scope, {
    loadModule: (code) =>
      import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

function pkgBytes(manifest: Record<string, unknown>, files: Record<string, string | Uint8Array>): Uint8Array {
  return createZip([
    { path: 'manifest.json', data: JSON.stringify(manifest) },
    ...Object.entries(files).map(([path, data]) => ({ path, data })),
  ]);
}

function makeRuntime(extra: Partial<ConstructorParameters<typeof SupplementRuntime>[0]> = {}) {
  const store = new ProjectStore(createEmptyProject());
  const issuer = new PluginIdIssuer();
  const { model, data } = createModelPort(() => store, issuer);
  const registry = new ContributionRegistry();
  const rt = new SupplementRuntime({
    store: new KvPackageStore(new MemoryKv()),
    createWorker: () => inMemoryWorker(),
    registry,
    model,
    data,
    modelIssuer: issuer,
    setInfoResolver: setPluginInfoResolver,
    defer: (fn) => fn(),
    ...extra,
  });
  return { rt, store, model, data, registry };
}

async function waitFor(check: () => boolean, timeoutMs = 1000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  if (!check()) throw new Error('condição não atingida a tempo');
}

afterEach(() => {
  setPluginInfoResolver((p) => ({ name: p, dataSchema: 1, version: '' }));
});

describe('plataforma: jobs no Worker + JobManager', () => {
  it('ctx.jobs.run executa, informa progresso e devolve o resultado ao Worker e ao JobManager', async () => {
    const { rt } = makeRuntime();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.jobs', name: 'Jobs', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['jobs.run'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const code = `export async function iniciar(ctx) {
      const h = await ctx.jobs.run({
        name: 'Somar',
        run: async (signal, progress) => {
          progress(0.25, 'meio');
          await new Promise((r) => setTimeout(r, 5));
          progress({ done: 2, total: 2, message: 'fim' });
          return { soma: 2 };
        },
      });
      const v = await h.done;
      return { id: h.id, soma: v.soma };
    }`;
    expect((await rt.install({ kind: 'package', bytes: pkgBytes(manifest, { 'main.js': code }) })).ok).toBe(true);
    expect(await rt.approve('dev.teste.jobs', ['jobs.run'])).toEqual({ ok: true, state: 'active' });
    const r = await rt.runHandler('dev.teste.jobs', 'iniciar');
    expect(r).toMatchObject({ ok: true, value: { soma: 2 } });
    await waitFor(() => rt.jobs.list().some((j) => j.state === 'succeeded'));
    const job = rt.jobs.list().find((j) => j.state === 'succeeded');
    expect(job?.result).toEqual({ soma: 2 });
  });

  it('cancelar um job em execução aborta o signal e termina como cancelado', async () => {
    const { rt } = makeRuntime();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.jobs.cancel', name: 'Jobs', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['jobs.run'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const code = `export async function iniciar(ctx) {
      const h = await ctx.jobs.run({
        name: 'Longo',
        run: async (signal) => {
          await new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('cancelado')), { once: true });
          });
          return 'nunca';
        },
      });
      h.done.catch(() => undefined);
      return h.id;
    }`;
    expect((await rt.install({ kind: 'package', bytes: pkgBytes(manifest, { 'main.js': code }) })).ok).toBe(true);
    expect(await rt.approve('dev.teste.jobs.cancel', ['jobs.run'])).toEqual({ ok: true, state: 'active' });
    const r = await rt.runHandler('dev.teste.jobs.cancel', 'iniciar');
    expect(r.ok).toBe(true);
    const id = (r as { ok: true; value: string }).value;
    await waitFor(() => rt.jobs.get(id)?.state === 'running');
    expect(rt.jobs.cancel(id)).toBe(true);
    await waitFor(() => ['cancelled', 'failed'].includes(rt.jobs.get(id)?.state ?? ''));
    expect(rt.jobs.get(id)?.state).toBe('cancelled');
  });

  it('o painel webview só cancela job do próprio suplemento (jobs.cancel de outro id é ignorado)', async () => {
    const { rt } = makeRuntime();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.jobs.dono', name: 'Jobs', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['jobs.run'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const code = `export async function iniciar(ctx) {
      const h = await ctx.jobs.run({ name: 'Longo', run: async (signal) => { await new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('cancelado')), { once: true }); }); return 'nunca'; } });
      h.done.catch(() => undefined);
      return h.id;
    }`;
    expect((await rt.install({ kind: 'package', bytes: pkgBytes(manifest, { 'main.js': code }) })).ok).toBe(true);
    expect(await rt.approve('dev.teste.jobs.dono', ['jobs.run'])).toEqual({ ok: true, state: 'active' });
    const r = await rt.runHandler('dev.teste.jobs.dono', 'iniciar');
    const id = (r as { ok: true; value: string }).value;
    await waitFor(() => rt.jobs.get(id)?.state === 'running');
    const host = getWebviewHostProvider();
    const ctx = { nonce: 'x' } as never;
    const outro = host?.methods('dev.outro.plugin', 'p')?.['jobs.cancel'];
    expect(await outro?.({ id }, ctx)).toBe(false);
    expect(rt.jobs.get(id)?.state).toBe('running');
    const dono = host?.methods('dev.teste.jobs.dono', 'p')?.['jobs.cancel'];
    expect(await dono?.({ id }, ctx)).toBe(true);
    await waitFor(() => ['cancelled', 'failed'].includes(rt.jobs.get(id)?.state ?? ''));
  });
});

describe('plataforma: eventos do modelo/updaters no Worker', () => {
  it('ouvinte de model.commit reage com comandos aplicados em um passo de desfazer', async () => {
    const store = new ProjectStore(createEmptyProject());
    const issuer = new PluginIdIssuer();
    const { model, data } = createModelPort(() => store, issuer);
    const registry = new ContributionRegistry();
    const rt = new SupplementRuntime({
      store: new KvPackageStore(new MemoryKv()),
      createWorker: () => inMemoryWorker(),
      registry, model, data,
      eventStore: store,
      modelIssuer: issuer,
      setInfoResolver: setPluginInfoResolver,
      defer: (fn) => fn(),
    });
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.eventos', name: 'Eventos', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js',
      capabilities: ['events.model', 'model.read', 'model.write', 'plugindata.rw'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const code = `export async function ativar(ctx) {
      ctx.events.on('model.commit', (change) => {
        if (change.origin === 'plugin' && change.pluginId === 'dev.teste.eventos') return;
        return { commands: [{ type: 'setPluginData', key: 'eco', value: change.label ?? 'sim' }], label: 'reagir ao commit' };
      });
      return 'ok';
    }
    export async function estado(ctx) { return (await ctx.data.get('eco')) ?? null; }`;
    expect((await rt.install({ kind: 'package', bytes: pkgBytes(manifest, { 'main.js': code }) })).ok).toBe(true);
    expect(await rt.approve('dev.teste.eventos', manifest.capabilities)).toEqual({ ok: true, state: 'active' });
    expect((await rt.runHandler('dev.teste.eventos', 'ativar')).ok).toBe(true);

    // Outro plugin altera o modelo: o evento deve chegar ao nosso Worker, que reage.
    const r = applyPluginBatch(store, {
      pluginId: 'outro.plugin', label: 'Outro: mudou', commands: [{ type: 'setPluginData', key: 'x', value: 1 }],
      isIssuedId: () => false, dataSchema: 1, version: '1.0.0',
    });
    expect(r.ok).toBe(true);
    await waitFor(() => rt.events !== null);
    await rt.events!.idle();
    let value: unknown = null;
    for (let i = 0; i < 20 && !value; i++) {
      const res = await rt.runHandler('dev.teste.eventos', 'estado');
      value = res.ok ? res.value : null;
      if (!value) await new Promise((r) => setTimeout(r, 10));
    }
    expect(String(value)).toContain('Outro: mudou');
  });
});

describe('plataforma: overlay efêmero no Worker', () => {
  it('ctx.overlay.set/update/clear grava no OverlayStore sem tocar no modelo', async () => {
    const overlays = new OverlayStore();
    const { rt } = makeRuntime({ overlays });
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.overlay', name: 'Overlay', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: ['view.overlay', 'model.read'],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const code = `export async function pintar(ctx) {
      await ctx.overlay.set({ elements: { w1: '#ff0000' }, legend: { title: 'Tensão', items: [{ color: '#ff0000', label: 'Alta' }] } });
      await ctx.overlay.update({ legend: null });
      return 'ok';
    }
    export async function limpar(ctx) { await ctx.overlay.clear(); return 'limpo'; }`;
    expect((await rt.install({ kind: 'package', bytes: pkgBytes(manifest, { 'main.js': code }) })).ok).toBe(true);
    expect(await rt.approve('dev.teste.overlay', ['view.overlay', 'model.read'])).toEqual({ ok: true, state: 'active' });
    expect(await rt.runHandler('dev.teste.overlay', 'pintar')).toEqual({ ok: true, value: 'ok' });
    const ov = overlays.get('dev.teste.overlay');
    expect(ov?.layers[0]).toMatchObject({ kind: 'elements', colors: { w1: '#ff0000' } });
    expect(ov?.legend).toBeUndefined();
    expect(await rt.runHandler('dev.teste.overlay', 'limpar')).toEqual({ ok: true, value: 'limpo' });
    expect(overlays.get('dev.teste.overlay')).toBeNull();
  });
});

describe('plataforma: assets wasm no Worker', () => {
  it('ctx.assets lista e devolve os bytes do .wasm do próprio pacote', async () => {
    const { rt } = makeRuntime();
    const manifest = {
      manifestVersion: 2, id: 'dev.teste.wasm', name: 'Wasm', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js', capabilities: [],
      limits: { timeoutMs: 5000, memoryMiB: 64 },
    };
    const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    const code = `export async function ler(ctx) {
      const nomes = await ctx.assets.list();
      const b = await ctx.assets.bytes('wasm/mini.wasm');
      return { nomes, len: b ? b.length : 0 };
    }`;
    const bytes = pkgBytes(manifest, { 'main.js': code, 'wasm/mini.wasm': wasm });
    expect((await rt.install({ kind: 'package', bytes })).ok).toBe(true);
    expect(await rt.approve('dev.teste.wasm', [])).toEqual({ ok: true, state: 'active' });
    expect(await rt.runHandler('dev.teste.wasm', 'ler')).toEqual({
      ok: true,
      value: { nomes: ['wasm/mini.wasm'], len: 8 },
    });
  });
});
