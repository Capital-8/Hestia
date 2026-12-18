/**
 * Testkit da plataforma (Onda 4): simula sem abrir o app as portas novas do runtime `script` — cena, arquivos (`ctx.fs`),
 * tarefas (`ctx.jobs`), sobreposição (`ctx.overlay`), eventos/updaters (`ctx.events`), assets `.wasm` (`ctx.assets`) e
 * geometria básica (`ctx.geometry`) — usando o Worker real em memória e os portões do `@hestia/plugin-api`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { carregarArquivos, carregarPasta, criarTeste } from '../sdk/testkit.ts';

const RAIZ = path.resolve(import.meta.dirname, '..');
const EXEMPLOS = path.join(RAIZ, 'plugins-exemplo');
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const manifestoOk = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  manifestVersion: 2, id: 'dev.teste.plataforma', name: 'Teste plataforma', version: '1.0.0', hestiaApi: '1.0',
  runtime: 'script', entry: 'main.js', capabilities: ['model.read'], ...over,
});
const arq = (
  m: Record<string, unknown>,
  codigo: string,
  extras: Array<{ path: string; data: Uint8Array }> = [],
): Array<{ path: string; data: Uint8Array }> => [
  { path: 'manifest.json', data: enc(JSON.stringify(m)) },
  { path: 'main.js', data: enc(codigo) },
  ...extras,
];

const identidade = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const cenaTeste = {
  projectId: 'prj_teste', projectName: 'Casa Teste',
  entities: [
    {
      id: 'w1', kind: 'wall', name: 'Parede 1', transform: identidade, visible: true,
      mesh: { vertexCount: 3, indexCount: 3, positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2], groups: [], hash: 'h_w1' },
    },
    { id: 'g1', kind: 'generic', name: 'Agrupador', transform: identidade, visible: true, mesh: null },
  ],
  materials: [],
  textures: [],
};

describe('testkit: ctx.scene', () => {
  it('exemplo cena-resumo lê a cena estática configurada em OpcoesTeste.scene', async () => {
    const t = await criarTeste(carregarPasta(path.join(EXEMPLOS, 'cena-resumo')), { scene: cenaTeste });
    const r = (await t.call('resumirCena')) as { message: { pt: string } };
    expect(r.message.pt).toContain('Projeto: Casa Teste (prj_teste)');
    expect(r.message.pt).toContain('Entidades: 2 (com malha: 1; sem malha: 1)');
    expect(r.message.pt).toContain('Vértices: 3; triângulos: 1');
    expect(r.message.pt).toContain('generic: 1, wall: 1');
    expect(t.scene).not.toBeNull();
    expect(await t.scene!.read()).toMatchObject({ projectId: 'prj_teste' });
    t.fechar();
  });

  it('aceita fonte { read, texture } e repassa bytes de textura', async () => {
    const codigo = `
      export async function ler(ctx) {
        const c = await ctx.scene.read();
        const t = await ctx.scene.texture('tex1');
        return { pid: c.projectId, mime: t?.mime ?? null, len: t?.bytes?.length ?? 0 };
      }`;
    const sup = carregarArquivos(arq(manifestoOk({ capabilities: ['scene.read'] }), codigo));
    const t = await criarTeste(sup, {
      scene: {
        read: () => ({ ...cenaTeste, projectId: 'prj_fonte' }),
        texture: (id: string) => (id === 'tex1' ? { mime: 'image/png', bytes: new Uint8Array([1, 2, 3]) } : null),
      },
    });
    expect(await t.call('ler')).toEqual({ pid: 'prj_fonte', mime: 'image/png', len: 3 });
    t.fechar();
  });
});

describe('testkit: ctx.fs', () => {
  it('pick lê de arquivos configurados e save/saveChunk capturam em arquivosSalvos', async () => {
    const codigo = `
      export async function abrir(ctx) {
        const a = await ctx.fs.pick({ title: 'CSV', extensions: ['csv'] });
        return a ? { name: a.name, texto: new TextDecoder().decode(a.bytes) } : null;
      }
      export async function salvar(ctx) {
        return await ctx.fs.save('saida.txt', 'olá mundo', 'text/plain');
      }
      export async function emBlocos(ctx) {
        const s = await ctx.fs.saveBegin({ name: 'blocos.bin', mime: 'application/octet-stream' });
        if (!s) return null;
        await ctx.fs.saveChunk(s.id, new Uint8Array([1, 2]));
        await ctx.fs.saveChunk(s.id, new Uint8Array([3]));
        return await ctx.fs.saveEnd(s.id);
      }`;
    const sup = carregarArquivos(arq(manifestoOk({ capabilities: ['io.file'] }), codigo));
    const t = await criarTeste(sup, { arquivos: { 'notas.csv': 'a;b\n1;2\n', 'outro.txt': 'x' } });
    expect(await t.call('abrir')).toEqual({ name: 'notas.csv', texto: 'a;b\n1;2\n' });
    expect(await t.call('salvar')).toEqual({ name: 'saida.txt' });
    expect(await t.call('emBlocos')).toEqual({ name: 'blocos.bin' });
    expect(t.arquivosSalvos).toHaveLength(2);
    const txt = t.arquivosSalvos[0]!;
    expect(txt).toMatchObject({ name: 'saida.txt', mime: 'text/plain' });
    expect(new TextDecoder().decode(txt.bytes)).toBe('olá mundo');
    const bin = t.arquivosSalvos[1]!;
    expect(bin.name).toBe('blocos.bin');
    expect(Array.from(bin.bytes)).toEqual([1, 2, 3]);
    t.fechar();
  });

  it('sem io.file concedida, ctx.fs não existe', async () => {
    const codigo = 'export async function f(ctx) { return typeof ctx.fs; }';
    const t = await criarTeste(carregarArquivos(arq(manifestoOk({ capabilities: ['io.file'] }), codigo)), { grants: [] });
    expect(await t.call('f')).toBe('undefined');
    t.fechar();
  });
});

describe('testkit: ctx.jobs', () => {
  it('executa job, registra progresso e resultado e permite aguardar', async () => {
    const codigo = `
      export async function iniciar(ctx) {
        const h = await ctx.jobs.run({
          name: 'Somar',
          run: async (signal, progress) => {
            progress(0.25, 'quarto');
            await new Promise((r) => setTimeout(r, 5));
            if (signal.aborted) throw new Error('cancelado');
            progress({ done: 1, total: 1, message: 'fim' });
            return { soma: 7 };
          },
        });
        return h.id;
      }`;
    const t = await criarTeste(carregarArquivos(arq(manifestoOk({ capabilities: ['jobs.run'] }), codigo)));
    const id = (await t.call('iniciar')) as string;
    expect(typeof id).toBe('string');
    const job = await t.aguardarJob(id);
    expect(job).toMatchObject({ id, pluginId: 'dev.teste.plataforma', name: 'Somar', state: 'succeeded', result: { soma: 7 } });
    expect(job.progress).toMatchObject({ fraction: 1, done: 1, total: 1, message: 'fim' });
    expect(t.jobs.map((j) => j.id)).toContain(id);
    t.fechar();
  });

  it('cancela job ativo abortando o signal no Worker', async () => {
    const codigo = `
      export async function longo(ctx) {
        const h = await ctx.jobs.run({
          name: 'Longo',
          run: (signal) => new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('cancelado')), { once: true });
          }),
        });
        h.done.catch(() => undefined);
        return h.id;
      }`;
    const t = await criarTeste(carregarArquivos(arq(manifestoOk({ capabilities: ['jobs.run'] }), codigo)));
    const id = (await t.call('longo')) as string;
    expect(t.cancelarJob(id)).toBe(true);
    const job = await t.aguardarJob(id);
    expect(job.state).toBe('cancelled');
    t.fechar();
  });
});

describe('testkit: ctx.overlay e limpeza no fechar', () => {
  it('set/update/clear aparecem em t.overlays e fechar limpa a sobreposição', async () => {
    const codigo = `
      export async function pintar(ctx) {
        const rev = await ctx.overlay.set({
          elements: { w1: '#ff0000' },
          legend: { title: 'Tensão', items: [{ color: '#ff0000', label: 'Alta' }] },
        });
        await ctx.overlay.update({ legend: null });
        return rev;
      }
      export async function limpar(ctx) { await ctx.overlay.clear(); return 'ok'; }`;
    const t = await criarTeste(carregarArquivos(arq(manifestoOk({ capabilities: ['view.overlay', 'model.read'] }), codigo)));
    await t.call('pintar');
    const ov = t.overlays.get();
    expect(ov?.layers[0]).toMatchObject({ kind: 'elements', colors: { w1: '#ff0000' } });
    expect(ov?.legend).toBeUndefined();
    expect(t.overlays.version()).toBeGreaterThan(0);
    expect(await t.call('limpar')).toBe('ok');
    expect(t.overlays.get()).toBeNull();
    await t.call('pintar');
    expect(t.overlays.get()).not.toBeNull();
    t.fechar();
    expect(t.overlays.get()).toBeNull();
  });
});

describe('testkit: ctx.events (updater transacional)', () => {
  it('ouvinte de model.commit reage ao aplicar() e a reação vira um lote registrado', async () => {
    const codigo = `
      export async function ativar(ctx) {
        ctx.events.on('model.commit', (change) => {
          if (change.origin === 'plugin') return;
          return {
            label: 'reagir ao commit',
            commands: [{ type: 'setPluginData', key: 'eco', value: change.label ?? 'sim' }],
          };
        });
        return 'ok';
      }
      export async function estado(ctx) { return (await ctx.data.get('eco')) ?? null; }`;
    const sup = carregarArquivos(arq(manifestoOk({ capabilities: ['events.model', 'model.read', 'model.write', 'plugindata.rw'] }), codigo));
    const t = await criarTeste(sup);
    expect(await t.call('ativar')).toBe('ok');
    t.aplicar([{ type: 'setProjectName', name: 'Casa' }], 'Renomear projeto');
    await t.aguardarEventos();
    expect(await t.call('estado')).toBe('Renomear projeto');
    expect(t.dados().eco).toBe('Renomear projeto');
    expect(t.lotes.some((l) => l.label === 'reagir ao commit' && l.resultado.ok)).toBe(true);
    t.fechar();
  });
});

describe('testkit: ctx.assets (wasm do próprio pacote)', () => {
  it('lista e entrega os bytes .wasm do suplemento sem permissão extra', async () => {
    const codigo = `
      export async function ler(ctx) {
        const nomes = await ctx.assets.list();
        const b = await ctx.assets.bytes('wasm/mini.wasm');
        return { nomes, len: b ? b.byteLength : 0 };
      }`;
    const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    const sup = carregarArquivos(arq(manifestoOk({ capabilities: [] }), codigo, [{ path: 'wasm/mini.wasm', data: wasm }]));
    const t = await criarTeste(sup);
    expect(await t.call('ler')).toEqual({ nomes: ['wasm/mini.wasm'], len: 8 });
    expect(t.assets.list()).toEqual(['wasm/mini.wasm']);
    t.fechar();
  });
});

describe('testkit: ctx.geometry básico', () => {
  it('deriva bbox/mesh/inBox/raycast da cena e informa kernel indisponível', async () => {
    const codigo = `
      export async function consultar(ctx) {
        const cx = await ctx.geometry.bbox();
        const malha = await ctx.geometry.mesh('e1');
        const naCaixa = await ctx.geometry.inBox([-1, -1, -1], [3, 3, 1]);
        const hit = await ctx.geometry.raycast([0.2, 0.2, -1], [0, 0, 1]);
        let kernel = '';
        try {
          await ctx.geometry.kernel.area([[[[0, 0], [1, 0], [0, 1]]]]);
        } catch (e) {
          kernel = String(e?.message ?? e);
        }
        return { cx, verts: malha?.positions?.length ?? 0, naCaixa, hit, kernel };
      }`;
    const cena = {
      ...cenaTeste,
      entities: [
        { id: 'e1', kind: 'generic', transform: identidade, visible: true,
          mesh: { vertexCount: 3, indexCount: 3, positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2], groups: [], hash: 'h_e1' } },
      ],
    };
    const sup = carregarArquivos(arq(manifestoOk({ capabilities: ['model.read', 'geometry.query', 'geometry.kernel'] }), codigo));
    const t = await criarTeste(sup, { scene: cena });
    const r = await t.call('consultar') as {
      cx: Record<string, { min: number[]; max: number[] }>;
      verts: number;
      naCaixa: string[];
      hit: { elementId: string; faceIndex: number; distance: number; point: number[] };
      kernel: string;
    };
    expect(r.cx).toEqual({ e1: { min: [0, 0, 0], max: [2, 2, 0] } });
    expect(r.verts).toBe(9);
    expect(r.naCaixa).toEqual(['e1']);
    expect(r.hit).toMatchObject({ elementId: 'e1', faceIndex: 0, distance: 1 });
    expect(r.hit.point).toEqual([0.2, 0.2, 0]);
    expect(r.kernel).toContain('unavailable');
    t.fechar();
  });
});

describe('testkit: concessão parcial das portas novas', () => {
  it('só expõe as portas concedidas no ctx do script', async () => {
    const codigo = `
      export async function ver(ctx) {
        return {
          scene: typeof ctx.scene, fs: typeof ctx.fs, jobs: typeof ctx.jobs,
          events: typeof ctx.events, overlay: typeof ctx.overlay, geometry: typeof ctx.geometry,
          assets: typeof ctx.assets,
        };
      }`;
    const sup = carregarArquivos(arq(manifestoOk({
      capabilities: ['scene.read', 'io.file', 'jobs.run', 'events.model', 'view.overlay', 'geometry.query', 'model.read'],
    }), codigo));
    const t = await criarTeste(sup, { grants: ['model.read'] });
    expect(await t.call('ver')).toEqual({
      scene: 'undefined', fs: 'undefined', jobs: 'undefined', events: 'undefined',
      overlay: 'undefined', geometry: 'undefined', assets: 'object',
    });
    t.fechar();
  });
});
