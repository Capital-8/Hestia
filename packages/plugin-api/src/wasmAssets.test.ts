import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  PLUGIN_ASSET_PORT_METHODS,
  WASM_ASSET_MIME,
  WasmAssetError,
  compileWasmAsset,
  createPluginAssetsApi,
  createWasmAssetStore,
  createWasmObjectUrl,
  isValidWasmAssetName,
  loadWasmAsset,
  parsePluginAssetUrl,
  pluginAssetUrl,
  pluginWasmScriptPorts,
  revokeWasmObjectUrl,
  sha256Hex,
  validateWasmAssetBytes,
  wasmHeaderIssue,
} from './wasmAssets.ts';

const WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof WasmAssetError) return e.code;
    throw e;
  }
  return 'ok';
}

describe('wasmAssets: nomes e cabeçalho', () => {
  it('aceita caminhos relativos simples e recusa travessia/ocultos/extensão errada', () => {
    for (const ok of ['calc.wasm', 'wasm/calc.wasm', 'a/b/calc_2-v1.wasm']) expect(isValidWasmAssetName(ok)).toBe(true);
    for (const bad of [
      '', '.wasm', 'calc', 'calc.WASM', '../calc.wasm', 'a/../calc.wasm', '/calc.wasm', 'C:/calc.wasm',
      'a\\calc.wasm', 'wasm/.oculto.wasm', 'wasm/calc tool.wasm', 'wasm/con.wasm', 'wasm//calc.wasm', 'wasm/calc.wasm/',
    ]) expect(isValidWasmAssetName(bad), bad).toBe(false);
  });

  it('confere assinatura \\0asm e versão 1', () => {
    expect(wasmHeaderIssue(WASM)).toBeNull();
    expect(validateWasmAssetBytes(WASM, 'calc.wasm')).toBeUndefined();
    expect(wasmHeaderIssue(new Uint8Array(4))).toMatch(/menor que 8/);
    expect(wasmHeaderIssue(new Uint8Array([1, 0x61, 0x73, 0x6d, 1, 0, 0, 0]))).toMatch(/\\0asm/);
    expect(wasmHeaderIssue(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 2, 0, 0, 0]))).toMatch(/versão 2/);
    expect(codeOf(() => validateWasmAssetBytes(new Uint8Array([1, 0x61, 0x73, 0x6d, 1, 0, 0, 0])))).toBe('bad_magic');
    expect(codeOf(() => validateWasmAssetBytes(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0, 1, 0, 0])))).toBe('bad_version');
  });

  it('sha256Hex bate com o SHA-256 conhecido', () => {
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex(WASM)).toBe(sha(WASM));
  });
});

describe('wasmAssets: armazenamento do host', () => {
  it('ignora arquivos que não são .wasm e guarda metadados/hash', () => {
    const files = new Map<string, Uint8Array>([
      ['main.js', new TextEncoder().encode('export const x = 1;')],
      ['README.md', new TextEncoder().encode('# oi')],
      ['wasm/calc.wasm', WASM],
      ['outro.wasm', new Uint8Array([...WASM, 0x01])],
    ]);
    const store = createWasmAssetStore(files);
    expect(store.count).toBe(2);
    expect(store.totalBytes).toBe(WASM.length + WASM.length + 1);
    expect(store.list()).toEqual(['outro.wasm', 'wasm/calc.wasm']);
    expect(store.has('main.js')).toBe(false);
    expect(store.info('wasm/calc.wasm')).toEqual({
      name: 'wasm/calc.wasm', size: WASM.length, mime: WASM_ASSET_MIME, sha256: sha(WASM),
    });
    expect(store.infos().map((i) => i.name)).toEqual(['outro.wasm', 'wasm/calc.wasm']);
    expect(store.size('wasm/calc.wasm')).toBe(8);
    expect(store.sha256('wasm/calc.wasm')).toBe(sha(WASM));
    expect(store.bytes('wasm/calc.wasm')).toEqual(WASM);
  });

  it('devolve cópias defensivas na entrada e na saída', () => {
    const entrada = WASM.slice();
    const store = createWasmAssetStore({ 'a.wasm': entrada });
    entrada[0] = 0xff;
    expect(store.bytes('a.wasm')).toEqual(WASM);
    const saida = store.bytes('a.wasm')!;
    saida[0] = 0xff;
    expect(store.bytes('a.wasm')).toEqual(WASM);
    expect(store.require('a.wasm')).toEqual(WASM);
  });

  it('valida limites e nomes ao criar', () => {
    expect(codeOf(() => createWasmAssetStore({ '../x.wasm': WASM }))).toBe('bad_name');
    expect(codeOf(() => createWasmAssetStore({ 'x.wasm': new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0]) }))).toBe('bad_magic');
    expect(codeOf(() => createWasmAssetStore({ 'x.wasm': WASM }, { maxBytes: 7 }))).toBe('too_big');
    expect(codeOf(() => createWasmAssetStore({ 'a.wasm': WASM, 'b.wasm': WASM }, { maxAssets: 1 }))).toBe('too_many');
    expect(codeOf(() => createWasmAssetStore({ 'a.wasm': WASM, 'b.wasm': WASM }, { maxTotalBytes: 15 }))).toBe('too_big_total');
  });

  it('acesso por nome é seguro: null para inválido/ausente e erro tipado em require', () => {
    const store = createWasmAssetStore({ 'a.wasm': WASM });
    expect(store.bytes('../a.wasm')).toBeNull();
    expect(store.bytes('nao-existe.wasm')).toBeNull();
    expect(store.require('a.wasm')).toEqual(WASM);
    expect(codeOf(() => store.require('nao-existe.wasm'))).toBe('not_found');
    expect(codeOf(() => store.require('../a.wasm'))).toBe('bad_name');
  });

  it('metadados sobrevivem a structuredClone/serialização JSON', () => {
    const store = createWasmAssetStore({ 'wasm/calc.wasm': WASM });
    const clonado = structuredClone(store.infos());
    expect(clonado).toEqual(store.infos());
    expect(JSON.parse(JSON.stringify(store.infos()))).toEqual(store.infos());
    expect(structuredClone(store.bytes('wasm/calc.wasm'))).toEqual(WASM);
  });
});

describe('wasmAssets: porta do runtime script', () => {
  it('pluginWasmScriptPorts expõe lista e cópia dos bytes', () => {
    const ports = pluginWasmScriptPorts(createWasmAssetStore({ 'wasm/calc.wasm': WASM }));
    expect(ports.assetsList()).toEqual(['wasm/calc.wasm']);
    expect(ports.assetsGet('wasm/calc.wasm')).toEqual(WASM);
    expect(ports.assetsGet('../x.wasm')).toBeNull();
    expect(ports.assetsGet('nao.wasm')).toBeNull();
  });

  it('createPluginAssetsApi usa assets.list/assets.get e valida a resposta', async () => {
    const request = vi.fn(async (method: string, args: unknown[]) => {
      if (method === PLUGIN_ASSET_PORT_METHODS.list) return ['wasm/b.wasm', 'wasm/a.wasm'];
      if (method === PLUGIN_ASSET_PORT_METHODS.get) return args[0] === 'wasm/a.wasm' ? WASM.slice() : null;
      throw new Error('método inesperado');
    });
    const api = createPluginAssetsApi(request);
    expect(await api.list()).toEqual(['wasm/a.wasm', 'wasm/b.wasm']);
    expect(request).toHaveBeenCalledWith('assets.list', []);
    expect(await api.bytes('wasm/a.wasm')).toEqual(WASM);
    expect(request).toHaveBeenCalledWith('assets.get', ['wasm/a.wasm']);
    expect(await api.bytes('wasm/ausente.wasm')).toBeNull();
    await expect(api.bytes('../x.wasm')).rejects.toMatchObject({ code: 'bad_name' });
  });

  it('createPluginAssetsApi recusa respostas malformadas do host', async () => {
    await expect(createPluginAssetsApi(async () => ['../x.wasm']).list()).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createPluginAssetsApi(async () => ['a.wasm', 'a.wasm']).list()).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createPluginAssetsApi(async () => 'texto').bytes('a.wasm')).rejects.toMatchObject({ code: 'bad_response' });
    await expect(createPluginAssetsApi(async () => new Uint8Array(4)).bytes('a.wasm')).rejects.toMatchObject({ code: 'bad_magic' });
    await expect(createPluginAssetsApi(async () => new Uint8Array([1, 0x61, 0x73, 0x6d, 1, 0, 0, 0])).bytes('a.wasm')).rejects.toMatchObject({ code: 'bad_magic' });
  });

  it('compileWasmAsset/loadWasmAsset usam os bytes do pacote', async () => {
    const api = createPluginAssetsApi(async (method, args) => (method === 'assets.get' && args[0] === 'calc.wasm' ? WASM.slice() : null));
    expect(await compileWasmAsset(api, 'calc.wasm')).toBeInstanceOf(WebAssembly.Module);
    expect(await loadWasmAsset(api, 'calc.wasm')).toBeInstanceOf(WebAssembly.Instance);
    await expect(compileWasmAsset(api, 'ausente.wasm')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('wasmAssets: helpers de URL', () => {
  it('URL virtual plugin-asset:// valida id e nome', () => {
    const url = pluginAssetUrl('dev.exemplo.calc', 'wasm/calc.wasm');
    expect(url).toBe('plugin-asset://dev.exemplo.calc/wasm/calc.wasm');
    expect(parsePluginAssetUrl(url)).toEqual({ pluginId: 'dev.exemplo.calc', name: 'wasm/calc.wasm' });
    expect(parsePluginAssetUrl('plugin-asset://MAIUSCULO/a.wasm')).toBeNull();
    expect(parsePluginAssetUrl('plugin-asset://dev.exemplo.calc/../a.wasm')).toBeNull();
    expect(parsePluginAssetUrl('https://exemplo/a.wasm')).toBeNull();
    expect(codeOf(() => pluginAssetUrl('Invalido', 'a.wasm'))).toBe('bad_name');
  });

  it('blob: URL com application/wasm quando o ambiente oferece URL.createObjectURL', () => {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
    const url = createWasmObjectUrl(WASM);
    expect(url.startsWith('blob:')).toBe(true);
    revokeWasmObjectUrl(url);
    expect(codeOf(() => createWasmObjectUrl(new Uint8Array(4)))).toBe('bad_magic');
  });
});
