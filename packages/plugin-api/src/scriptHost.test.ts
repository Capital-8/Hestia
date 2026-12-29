import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCRIPT_LIMITS, MAX_SCRIPT_LIMITS, resolveLimits, type ScriptLimits } from './limits.ts';
import { ScriptError, ScriptHost, type ScriptPorts, type WorkerLike } from './scriptHost.ts';
import { installWorkerRuntime, type HostToWorker, type WorkerToHost } from './workerRuntime.ts';

/** Worker em memória: roda o runtime real do Worker no mesmo thread, com o código carregado por `data:`. */
function inMemoryWorker(): WorkerLike & { terminated: boolean } {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  const w: WorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      if (w.terminated) return;
      setTimeout(() => scope.onmessage?.({ data: m }), 0);
    },
    terminate: () => {
      w.terminated = true;
    },
  };
  scope.postMessage = (m) => {
    if (!w.terminated) setTimeout(() => w.onmessage?.({ data: m }), 0);
  };
  installWorkerRuntime(scope, {
    loadModule: (code) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

/** Worker que nunca responde (simula laço infinito: o runtime real não consegue ser interrompido no mesmo thread). */
function hungWorker(): WorkerLike & { terminated: boolean } {
  const w: WorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      const msg = m as HostToWorker;
      if (msg.t === 'load') setTimeout(() => w.onmessage?.({ data: { t: 'loaded', ok: true, exports: [] } }), 0);
    },
    terminate: () => {
      w.terminated = true;
    },
  };
  return w;
}

function make(code: string, over: { grants?: string[]; ports?: ScriptPorts; limits?: Partial<ScriptLimits>; worker?: () => WorkerLike; now?: () => number } = {}) {
  const logs: string[] = [];
  const failed = vi.fn();
  const created: WorkerLike[] = [];
  const host = new ScriptHost({
    pluginId: 'dev.exemplo.t',
    code,
    limits: resolveLimits(over.limits),
    grants: over.grants ?? [],
    ports: over.ports ?? {},
    createWorker: () => {
      const w = (over.worker ?? inMemoryWorker)();
      created.push(w);
      return w;
    },
    log: (l, t) => logs.push(`${l}:${t}`),
    onFailed: failed,
    ...(over.now ? { now: over.now } : {}),
  });
  return { host, logs, failed, created };
}

describe('resolveLimits', () => {
  it('usa padrões e limita ao teto', () => {
    expect(resolveLimits()).toEqual(DEFAULT_SCRIPT_LIMITS);
    expect(resolveLimits({ timeoutMs: 999999, memoryMiB: 9999, maxCommandsPerAction: 10 ** 9 })).toEqual(MAX_SCRIPT_LIMITS);
    expect(resolveLimits({ timeoutMs: -5, memoryMiB: Number.NaN }).timeoutMs).toBe(2000);
    expect(resolveLimits({ timeoutMs: 3000 }).timeoutMs).toBe(3000);
  });
});

describe('ScriptHost', () => {
  it('chama handler com ctx e devolve o valor', async () => {
    const { host } = make('export function soma(ctx, a, b) { ctx.log.info("oi"); return a + b; }');
    expect(await host.call('soma', [2, 3])).toBe(5);
  });

  it('esconde e nega portas sem concessão; permite com concessão', async () => {
    const ports: ScriptPorts = { modelRead: () => ({ levels: [{ id: 'n1' }] }), modelApply: (_l, c) => ({ ok: true, applied: c.length }) };
    const code = `export async function ler(ctx) { return ctx.model ? (await ctx.model.read()).levels[0].id : 'sem'; }
      export async function gravar(ctx) { return await ctx.model.apply('x', [{}, {}]); }`;
    const sem = make(code, { ports });
    expect(await sem.host.call('ler')).toBe('sem');
    const com = make(code, { ports, grants: ['model.read', 'model.write'] });
    expect(await com.host.call('ler')).toBe('n1');
    expect(await com.host.call('gravar')).toEqual({ ok: true, applied: 2 });
    // Só leitura concedida: apply nem existe no ctx.
    const ro = make(code, { ports, grants: ['model.read'] });
    await expect(ro.host.call('gravar')).rejects.toMatchObject({ code: 'script_error' });
  });

  it('scene.read: com grant, ctx.scene.read/texture chegam ao stub; sem grant, ctx.scene não existe', async () => {
    const cena = {
      projectId: 'prj_1',
      projectName: 'Projeto',
      entities: [{ id: 'g1', kind: 'generic', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh: { vertexCount: 3, indexCount: 3, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], groups: [{ start: 0, count: 3, materialId: null }], hash: 'HSM1:x' }, visible: true }],
      materials: [], textures: [],
    };
    const sceneRead = vi.fn(() => cena);
    const sceneTexture = vi.fn(() => ({ mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }));
    const code = `export async function cena(ctx) {
      if (!ctx.scene) return 'sem';
      const s = await ctx.scene.read();
      const t = await ctx.scene.texture('Bricks003:color');
      return { projectId: s.projectId, kind: s.entities[0].kind, pos: s.entities[0].mesh.positions[0], mime: t.mime };
    }`;
    const com = make(code, { grants: ['scene.read'], ports: { sceneRead, sceneTexture } });
    expect(await com.host.call('cena')).toEqual({ projectId: 'prj_1', kind: 'generic', pos: 0, mime: 'image/jpeg' });
    expect(sceneRead).toHaveBeenCalledTimes(1);
    expect(sceneTexture).toHaveBeenCalledWith('Bricks003:color');

    const sem = make(code, { ports: { sceneRead, sceneTexture } });
    expect(await sem.host.call('cena')).toBe('sem');
    expect(sceneRead).toHaveBeenCalledTimes(1);
  });

  it('scene.read/scene.texture forjados sem concessão são negados pelo ScriptHost', async () => {
    const sceneRead = vi.fn(() => ({}));
    const sceneTexture = vi.fn(() => null);
    const respostas: Array<Extract<HostToWorker, { t: 'reply' }>> = [];
    const forjado = (): WorkerLike => {
      const w: WorkerLike = {
        onmessage: null, onerror: null, terminate: () => undefined,
        postMessage: (m) => {
          const msg = m as HostToWorker;
          const send = (x: WorkerToHost): void => { setTimeout(() => w.onmessage?.({ data: x }), 0); };
          if (msg.t === 'load') send({ t: 'loaded', ok: true, exports: ['atacar'] });
          else if (msg.t === 'reply') respostas.push(msg);
          else if (msg.t === 'call') {
            send({ t: 'port', id: 1, method: 'scene.read', args: [] });
            send({ t: 'port', id: 2, method: 'scene.texture', args: ['tex'] });
            setTimeout(() => send({ t: 'result', id: msg.id, ok: true, value: null }), 30);
          }
        },
      };
      return w;
    };
    const { host } = make('', { grants: ['model.read'], ports: { sceneRead, sceneTexture }, worker: forjado });
    await host.call('atacar');
    expect(respostas.find((r) => r.id === 1)).toMatchObject({ ok: false, error: 'permission_denied: scene.read' });
    expect(respostas.find((r) => r.id === 2)).toMatchObject({ ok: false, error: 'permission_denied: scene.read' });
    expect(sceneRead).not.toHaveBeenCalled();
    expect(sceneTexture).not.toHaveBeenCalled();
  });

  it('o host confere a permissão mesmo se o script forjar a mensagem', async () => {
    const modelRead = vi.fn(() => 1);
    const { host, created } = make('export function f() { return 1; }', { ports: { modelRead } });
    await host.call('f');
    const w = created[0]!;
    w.onmessage?.({ data: { t: 'port', id: 99, method: 'model.read', args: [] } });
    await new Promise((r) => setTimeout(r, 5));
    expect(modelRead).not.toHaveBeenCalled();
  });

  it('recusa lote acima de maxCommandsPerAction', async () => {
    const { host } = make('export async function f(ctx) { return await ctx.model.apply("x", new Array(11).fill({})); }', {
      grants: ['model.write'],
      limits: { maxCommandsPerAction: 10 },
      ports: { modelApply: () => ({ ok: true }) },
    });
    await expect(host.call('f')).rejects.toMatchObject({ code: 'script_error' });
  });

  it('exceção do script rejeita com script_error sem derrubar o host', async () => {
    const { host, logs } = make('export function ruim() { throw new Error("boom"); } export function bom() { return "ok"; }');
    await expect(host.call('ruim')).rejects.toMatchObject({ code: 'script_error', message: 'boom' });
    expect(await host.call('bom')).toBe('ok');
    expect(logs.some((l) => l.includes('boom'))).toBe(true);
  });

  it('erro de sintaxe no carregamento vira load_failed', async () => {
    const { host } = make('export function (');
    await expect(host.call('x')).rejects.toBeInstanceOf(ScriptError);
    await expect(host.call('x')).rejects.toMatchObject({ code: 'load_failed' });
  });

  it('timeout encerra o Worker, recria na próxima chamada e conta falha', async () => {
    let first = true;
    const { host, created } = make('export function f() { return 1; }', {
      limits: { timeoutMs: 30 },
      worker: () => {
        if (first) {
          first = false;
          return hungWorker();
        }
        return inMemoryWorker();
      },
    });
    const p = host.call('f');
    // O hung responde "loaded" mas nunca o resultado.
    await expect(p).rejects.toMatchObject({ code: 'timeout' });
    expect((created[0] as unknown as { terminated: boolean }).terminated).toBe(true);
    expect(await host.call('f')).toBe(1);
    expect(created).toHaveLength(2);
  });

  it('tempo atendendo a porta do host não conta no timeout', async () => {
    const slow: ScriptPorts = { modelRead: () => new Promise((r) => setTimeout(() => r('lento'), 120)) };
    const { host } = make('export async function f(ctx) { return await ctx.model.read(); }', { grants: ['model.read'], ports: slow, limits: { timeoutMs: 60 } });
    expect(await host.call('f')).toBe('lento');
  });

  it('mensagem acima da memória encerra o Worker', async () => {
    const { host, created } = make('export function grande() { return "x".repeat(2 * 1024 * 1024); }', { limits: { memoryMiB: 1 } });
    await expect(host.call('grande')).rejects.toMatchObject({ code: 'memory' });
    expect((created[0] as unknown as { terminated: boolean }).terminated).toBe(true);
  });

  it('três falhas em 60000 ms levam a failed e avisam uma vez', async () => {
    let t = 1000;
    const { host, failed } = make('export function ruim() { throw new Error("x"); }', { now: () => t });
    for (let i = 0; i < 3; i += 1) {
      await expect(host.call('ruim')).rejects.toBeInstanceOf(ScriptError);
      t += 1000;
    }
    expect(host.state).toBe('failed');
    expect(failed).toHaveBeenCalledTimes(1);
    await expect(host.call('ruim')).rejects.toMatchObject({ code: 'failed' });
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('falhas espaçadas além da janela não acumulam', async () => {
    let t = 0;
    const { host, failed } = make('export function ruim() { throw new Error("x"); }', { now: () => t });
    for (let i = 0; i < 4; i += 1) {
      await expect(host.call('ruim')).rejects.toBeInstanceOf(ScriptError);
      t += 61000;
    }
    expect(host.state).not.toBe('failed');
    expect(failed).not.toHaveBeenCalled();
  });

  it('stop encerra o Worker e recusa novas chamadas', async () => {
    const { host, created } = make('export function f() { return 1; }');
    await host.call('f');
    host.stop();
    expect((created[0] as unknown as { terminated: boolean }).terminated).toBe(true);
    await expect(host.call('f')).rejects.toMatchObject({ code: 'stopped' });
  });

  it('ctx.fs só existe com io.file; pick devolve bytes e saveChunk/saveEnd chegam ao host', async () => {
    const fsPick = vi.fn(() => ({ name: 'entrada.txt', bytes: new Uint8Array([1, 2, 3]) }));
    const fsSaveBegin = vi.fn(() => ({ id: 'sessao-1' }));
    const fsSaveChunk = vi.fn();
    const fsSaveEnd = vi.fn(() => ({ name: 'saida.txt' }));
    const ports: ScriptPorts = { fsPick, fsSaveBegin, fsSaveChunk, fsSaveEnd, fsSaveAbort: vi.fn() };
    const code = `export async function usa(ctx) {
      if (!ctx.fs) return 'sem';
      const p = await ctx.fs.pick({ title: 'Abrir', extensions: ['.txt'] });
      const b = await ctx.fs.saveBegin({ name: 'saida.txt', mime: 'text/plain' });
      if (!b) return 'cancelado';
      await ctx.fs.saveChunk(b.id, new Uint8Array([10, 20]));
      const e = await ctx.fs.saveEnd(b.id);
      return { nome: p.name, n: p.bytes.byteLength, primeiro: p.bytes[0], fim: e.name };
    }`;
    const com = make(code, { grants: ['io.file'], ports });
    expect(await com.host.call('usa')).toEqual({ nome: 'entrada.txt', n: 3, primeiro: 1, fim: 'saida.txt' });
    expect(fsPick).toHaveBeenCalledWith({ title: 'Abrir', extensions: ['txt'] });
    expect(fsSaveBegin).toHaveBeenCalledWith({ name: 'saida.txt', mime: 'text/plain' });
    expect(fsSaveChunk).toHaveBeenCalledWith('sessao-1', new Uint8Array([10, 20]));
    expect(fsSaveEnd).toHaveBeenCalledWith('sessao-1');

    const sem = make(code, { ports });
    expect(await sem.host.call('usa')).toBe('sem');
    expect(fsPick).toHaveBeenCalledTimes(1);
  });

  it('fs.* forjado sem io.file é negado pelo ScriptHost', async () => {
    const fsPick = vi.fn(() => null);
    const respostas: Array<Extract<HostToWorker, { t: 'reply' }>> = [];
    const wRef: WorkerLike = {
      onmessage: null, onerror: null, terminate: () => undefined,
      postMessage: (m) => {
        const msg = m as HostToWorker;
        const send = (x: WorkerToHost): void => { setTimeout(() => wRef.onmessage?.({ data: x }), 0); };
        if (msg.t === 'load') send({ t: 'loaded', ok: true, exports: ['atacar'] });
        else if (msg.t === 'reply') respostas.push(msg);
        else if (msg.t === 'call') {
          send({ t: 'port', id: 1, method: 'fs.pick', args: [] });
          send({ t: 'port', id: 2, method: 'fs.saveBegin', args: [{ name: 'a.txt' }] });
          setTimeout(() => send({ t: 'result', id: msg.id, ok: true, value: null }), 30);
        }
      },
    };
    const { host } = make('', { grants: ['model.read'], ports: { fsPick }, worker: () => wRef });
    await host.call('atacar');
    expect(respostas.find((r) => r.id === 1)).toMatchObject({ ok: false, error: 'permission_denied: io.file' });
    expect(respostas.find((r) => r.id === 2)).toMatchObject({ ok: false, error: 'permission_denied: io.file' });
    expect(fsPick).not.toHaveBeenCalled();
  });

  it('fs.save fatia o arquivo em blocos, devolve o nome e aborta se um bloco falhar', async () => {
    const chunks: Uint8Array[] = [];
    const fsSaveBegin = vi.fn(() => ({ id: 's1' }));
    const fsSaveAbort = vi.fn();
    const ports: ScriptPorts = {
      fsSaveBegin,
      fsSaveChunk: (_id, bytes) => {
        chunks.push(bytes);
      },
      fsSaveEnd: () => ({ name: 'grande.bin' }),
      fsSaveAbort,
    };
    const code = `export async function salvar(ctx) {
      const r = await ctx.fs.save('grande.bin', new Uint8Array(${2 * 1024 * 1024 + 5}), 'application/octet-stream');
      return r.name;
    }`;
    const com = make(code, { grants: ['io.file'], ports, limits: { timeoutMs: 5000 } });
    expect(await com.host.call('salvar')).toBe('grande.bin');
    expect(chunks.map((c) => c.byteLength)).toEqual([2 * 1024 * 1024, 5]);

    const falha: ScriptPorts = {
      fsSaveBegin: () => ({ id: 's2' }),
      fsSaveChunk: (_id, bytes) => {
        if (bytes.byteLength === 5) throw new Error('disco cheio');
      },
      fsSaveEnd: () => ({ name: 'x' }),
      fsSaveAbort,
    };
    const codeFalha = `export async function salvar(ctx) {
      return await ctx.fs.save('x', new Uint8Array(${2 * 1024 * 1024 + 5}));
    }`;
    const f = make(codeFalha, { grants: ['io.file'], ports: falha, limits: { timeoutMs: 5000 } });
    await expect(f.host.call('salvar')).rejects.toMatchObject({ code: 'script_error', message: /disco cheio/ });
    expect(fsSaveAbort).toHaveBeenCalledWith('s2');
  });

  it('fs.saveChunk recusa bloco acima de 8 MiB e id inválido; release roda ao parar', async () => {
    const fsSaveChunk = vi.fn();
    const release = vi.fn();
    const ports: ScriptPorts = { fsSaveChunk, release };
    const code = `export async function grande(ctx) {
      await ctx.fs.saveChunk('id-ok', new Uint8Array(${8 * 1024 * 1024 + 1}));
    }`;
    const { host } = make(code, { grants: ['io.file'], ports, limits: { timeoutMs: 5000 } });
    await expect(host.call('grande')).rejects.toMatchObject({ code: 'script_error', message: /bloco acima de 8 MiB/ });
    expect(fsSaveChunk).not.toHaveBeenCalled();

    const semId = make('export async function f(ctx) { await ctx.fs.saveChunk(123, new Uint8Array(1)); }', { grants: ['io.file'], ports });
    await expect(semId.host.call('f')).rejects.toMatchObject({ code: 'script_error', message: /id de gravação inválido/ });

    const ok = make('export function f() { return 1; }', { ports });
    await ok.host.call('f');
    ok.host.stop();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('limite e cancelamento por chamada', () => {
  it('uma chamada com limite próprio passa do teto do manifesto; as outras continuam no teto', async () => {
    vi.useFakeTimers();
    try {
      const { host } = make('', { worker: hungWorker, limits: { timeoutMs: 1000 } });
      let fim: unknown = null;
      const longa = host.call('x', [], { timeoutMs: 60_000 }).catch((e: unknown) => { fim = e; });
      await vi.advanceTimersByTimeAsync(59_000);
      expect(fim).toBeNull();
      await vi.advanceTimersByTimeAsync(2_000);
      await longa;
      expect(fim).toMatchObject({ code: 'timeout', message: 'tempo esgotado (60000 ms)' });

      const curta = host.call('x').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1_100);
      expect(await curta).toMatchObject({ code: 'timeout', message: 'tempo esgotado (1000 ms)' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancelar encerra o Worker, não conta como falha e a próxima chamada funciona', async () => {
    let n = 0;
    const { host, failed, created } = make('export const ok = () => 7;', { worker: () => (n++ < 4 ? hungWorker() : inMemoryWorker()) });
    for (let i = 0; i < 4; i += 1) {
      const c = new AbortController();
      const p = host.call('x', [], { signal: c.signal });
      await vi.waitFor(() => expect(host.state).toBe('running'));
      c.abort();
      await expect(p).rejects.toMatchObject({ code: 'cancelled' });
      expect((created[i] as { terminated?: boolean }).terminated).toBe(true);
    }
    expect(failed).not.toHaveBeenCalled();
    expect(await host.call('ok')).toBe(7);
  });

  it('cancelar uma chamada na fila responde na hora e não derruba a que está rodando', async () => {
    let soltar = (): void => undefined;
    const espera = new Promise<void>((r) => { soltar = r; });
    const { host, created } = make("export const lenta = async (ctx) => { await ctx.model.read(); return 'fim'; }; export const outra = () => 'nunca';", {
      grants: ['model.read'], ports: { modelRead: async () => { await espera; return {}; } },
    });
    const primeira = host.call('lenta');
    const c = new AbortController();
    const segunda = host.call('outra', [], { signal: c.signal });
    c.abort();
    await expect(segunda).rejects.toMatchObject({ code: 'cancelled' });
    soltar();
    expect(await primeira).toBe('fim');
    expect(created).toHaveLength(1);
  });
});
