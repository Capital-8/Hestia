import { createHash } from 'node:crypto';
import { createZip, type ZipEntryData } from '@hestia/io';
import { describe, expect, it } from 'vitest';
import { Installer, MemoryPackageStore } from './installer.ts';
import { KvPackageStore, MemoryKv } from './supStore.ts';
import { validateManifestForInstall } from './supSink.ts';

const enc = new TextEncoder();
const WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const MANIFEST = {
  manifestVersion: 2,
  id: 'dev.exemplo.wasm',
  name: 'Exemplo wasm',
  version: '1.0.0',
  hestiaApi: '1.0',
  runtime: 'script',
  entry: 'main.js',
  capabilities: ['model.read'],
};

function arquivos(extra: Array<{ path: string; data: Uint8Array | string }> = []): ZipEntryData[] {
  const todos = [
    { path: 'manifest.json', data: enc.encode(JSON.stringify(MANIFEST)) },
    { path: 'main.js', data: enc.encode('export async function f() { return 1; }') },
    ...extra,
  ];
  return todos.map((a) => ({ path: a.path, data: typeof a.data === 'string' ? enc.encode(a.data) : a.data }));
}

const zipCom = (extra: Array<{ path: string; data: Uint8Array | string }> = []): Uint8Array => createZip(arquivos(extra));

describe('Installer com assets .wasm', () => {
  it('instala .hestiapkg e preserva bytes/metadados no armazenamento (inclusive após "reiniciar")', async () => {
    const kv = new MemoryKv();
    const store = new KvPackageStore(kv);
    const installer = new Installer({ store, validateManifest: validateManifestForInstall });
    const r = await installer.installBytes(zipCom([{ path: 'wasm/calc.wasm', data: WASM }]));
    expect(r).toMatchObject({ ok: true, id: 'dev.exemplo.wasm', replaced: false });

    const salvo = await store.get('dev.exemplo.wasm');
    expect(salvo?.files['wasm/calc.wasm']).toBeInstanceOf(Uint8Array);
    expect(salvo?.files['wasm/calc.wasm']).toEqual(WASM);
    expect(salvo?.wasm).toEqual([{
      name: 'wasm/calc.wasm',
      size: WASM.length,
      mime: 'application/wasm',
      sha256: createHash('sha256').update(WASM).digest('hex'),
    }]);

    // Outra instância sobre o mesmo backend lê o registro clonado (como IndexedDB/structuredClone fazem).
    const depois = await new KvPackageStore(kv).get('dev.exemplo.wasm');
    expect(depois?.files['wasm/calc.wasm']).toEqual(WASM);
    expect(depois?.wasm).toEqual(salvo?.wasm);
  });

  it('instala por pasta com .wasm e mantém pacotes sem .wasm compatíveis', async () => {
    const store = new MemoryPackageStore();
    const installer = new Installer({ store });
    const r = await installer.installFolder(arquivos([{ path: 'wasm/calc.wasm', data: WASM }]));
    expect(r.ok).toBe(true);
    const salvo = await store.get('dev.exemplo.wasm');
    expect(salvo?.files['wasm/calc.wasm']).toEqual(WASM);
    expect(salvo?.wasm?.[0]?.name).toBe('wasm/calc.wasm');

    const semWasm = await installer.installFolder(arquivos());
    expect(semWasm.ok).toBe(true);
    expect((await store.get('dev.exemplo.wasm'))?.wasm).toBeUndefined();
  });

  it('recusa wasm inválido (cabeçalho/versão) e nome com travessia sem instalar', async () => {
    const store = new MemoryPackageStore();
    const installer = new Installer({ store, validateManifest: validateManifestForInstall });

    const ruim = await installer.installBytes(zipCom([{ path: 'calc.wasm', data: new Uint8Array([1, 0x61, 0x73, 0x6d, 1, 0, 0, 0]) }]));
    expect(ruim).toMatchObject({ ok: false, code: 'wasm' });
    const versao = await installer.installFolder(arquivos([{ path: 'calc.wasm', data: new Uint8Array([0, 0x61, 0x73, 0x6d, 2, 0, 0, 0]) }]));
    expect(versao).toMatchObject({ ok: false, code: 'wasm' });
    const travessia = await installer.installFolder(arquivos([{ path: '../calc.wasm', data: WASM }]));
    expect(travessia).toMatchObject({ ok: false, code: 'bad_path' });
    expect(await store.list()).toEqual([]);
  });
});
