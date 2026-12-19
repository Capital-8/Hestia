import { describe, expect, it } from 'vitest';
import { ScriptHost, type WorkerLike } from './scriptHost.ts';
import { blockDynamicImports, hardenWorkerScope, installWorkerRuntime } from './workerRuntime.ts';
import { resolveLimits } from './limits.ts';

const REDE = 'http://127.0.0.1:9/rede';

/** Worker em memória com o escopo/protótipos reais de rede e o runtime real do Worker; rede conta tentativas. */
function workerComRede(tentativas: { n: number }): WorkerLike {
  const escopoProto: Record<string, unknown> = {
    fetch: () => { tentativas.n += 1; return Promise.resolve(); },
    XMLHttpRequest: class { constructor() { tentativas.n += 1; } },
    WebSocket: class { constructor() { tentativas.n += 1; } },
    EventSource: class { constructor() { tentativas.n += 1; } },
    importScripts: () => { tentativas.n += 1; },
    FontFace: class { load() { tentativas.n += 1; return Promise.resolve(); } },
  };
  const navProto = { sendBeacon: () => { tentativas.n += 1; return true; } };
  const navigator = Object.create(navProto) as Record<string, unknown>;
  const escopo = Object.assign(Object.create(escopoProto) as Record<string, unknown>, {
    navigator,
    postMessage: (_m: unknown) => undefined,
    onmessage: null as ((e: { data: unknown }) => void) | null,
  });
  let morto = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => { if (!morto) setTimeout(() => escopo.onmessage?.({ data: m }), 0); },
    terminate: () => { morto = true; },
  };
  escopo.postMessage = (m: unknown) => { if (!morto) setTimeout(() => w.onmessage?.({ data: m }), 0); };
  installWorkerRuntime(escopo as never, {
    loadModule: async (code) => {
      const transformado = blockDynamicImports(code).replace(/export\s+/g, '');
      const montar = new Function(
        'escopo',
        `const __hestiaImportBloqueado = () => { throw new Error('import() bloqueado'); };
         with (escopo) { ${transformado} return { atacar }; }`,
      ) as (s: object) => Record<string, unknown>;
      return montar(escopo);
    },
    harden: () => hardenWorkerScope(escopo),
  });
  return w;
}

describe('Worker de suplemento sem rede (S2)', () => {
  it('neutraliza rede/fonte/beacon na instância e nos protótipos, inclusive navigator', () => {
    const escopoProto: Record<string, unknown> = {
      fetch: () => 'rede', XMLHttpRequest: class {}, WebSocket: class {}, EventSource: class {},
      importScripts: () => 'rede', FontFace: class {},
    };
    const navProto = { sendBeacon: () => true };
    const navigator = Object.create(navProto) as Record<string, unknown>;
    const escopo = Object.assign(Object.create(escopoProto) as Record<string, unknown>, { navigator });
    hardenWorkerScope(escopo);
    for (const nome of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'FontFace']) {
      expect(escopo[nome], nome).toBeUndefined();
      expect(escopoProto[nome], `proto.${nome}`).toBeUndefined();
    }
    expect(navigator.sendBeacon).toBeUndefined();
    expect((navProto as Record<string, unknown>).sendBeacon).toBeUndefined();
  });

  it('transforma import() dinâmico em chamada bloqueada sem mexer em strings nem em imports estáticos', () => {
    const fonte = `import x from './x.js';
// import("https://nao-conta.invalid/")
export async function a() { return import("https://exemplo.invalid/a.js"); }
export const texto = 'import("https://exemplo.invalid/")';
export async function b() { return import(\`https://exemplo.invalid/\${1}.js\`); }`;
    const saida = blockDynamicImports(fonte);
    expect(saida).toContain("import x from './x.js';");
    expect(saida).toContain('// import("https://nao-conta.invalid/")');
    expect(saida).toContain('texto = \'import("https://exemplo.invalid/")\'');
    expect(saida).toContain('return __hestiaImportBloqueado("https://exemplo.invalid/a.js");');
    expect(saida).toContain('return __hestiaImportBloqueado(`https://exemplo.invalid/${1}.js`);');
    expect(saida).not.toContain('return import(');
    expect(saida.match(/__hestiaImportBloqueado\(/g)).toHaveLength(2);
  });

  it('plugin só com model.read não alcança a rede por fetch/XHR/WebSocket/EventSource/importScripts/FontFace/beacon/import()', async () => {
    const tentativas = { n: 0 };
    const codigo = `export async function atacar() {
      const saida = [];
      const tentar = async (nome, fn) => { try { await fn(); saida.push(nome + ':saiu'); } catch { saida.push(nome + ':bloqueado'); } };
      await tentar('fetch', () => fetch('${REDE}/fetch'));
      await tentar('xhr', () => new XMLHttpRequest());
      await tentar('ws', () => new WebSocket('ws://127.0.0.1:9/ws'));
      await tentar('es', () => new EventSource('${REDE}/es'));
      await tentar('importScripts', () => importScripts('${REDE}/i.js'));
      await tentar('font', () => new FontFace('x', 'url(${REDE}/f)').load());
      await tentar('beacon', () => navigator.sendBeacon('${REDE}/b'));
      await tentar('import', () => import('${REDE}/m.js'));
      return saida;
    }`;
    const host = new ScriptHost({
      pluginId: 'dev.teste.sonda',
      code: codigo,
      limits: resolveLimits(),
      grants: ['model.read'],
      ports: { modelRead: () => ({ levels: [] }) },
      createWorker: () => workerComRede(tentativas),
      log: () => undefined,
      onFailed: () => undefined,
    });
    const saida = await host.call('atacar', []) as string[];
    expect(saida).toEqual([
      'fetch:bloqueado', 'xhr:bloqueado', 'ws:bloqueado', 'es:bloqueado',
      'importScripts:bloqueado', 'font:bloqueado', 'beacon:bloqueado', 'import:bloqueado',
    ]);
    expect(tentativas.n).toBe(0);
    host.stop();
  });
});
