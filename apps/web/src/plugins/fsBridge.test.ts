import { describe, expect, it, vi } from 'vitest';
import {
  FsBridge,
  createAppFsBackend,
  createBrowserFsBackend,
  createTauriFsBackend,
  type FsBackend,
  type FsDeliverFile,
  type FsFileHandle,
  type FsWritableStream,
} from './fsBridge.ts';

/** Backend em memória para exercitar o FsBridge (posse por plugin, limpeza). */
function backendFake(): FsBackend & {
  sessoes: Map<string, { chunks: Uint8Array[]; aborted: boolean; ended: boolean }>;
  aborted: string[];
} {
  let n = 0;
  const sessoes = new Map<string, { chunks: Uint8Array[]; aborted: boolean; ended: boolean }>();
  const aborted: string[] = [];
  return {
    sessoes,
    aborted,
    pick: vi.fn(async () => ({ name: 'in.txt', bytes: new Uint8Array([7, 8]) })),
    saveBegin: vi.fn(async () => {
      const id = `bk${++n}`;
      sessoes.set(id, { chunks: [], aborted: false, ended: false });
      return id;
    }),
    saveChunk: vi.fn(async (id, bytes) => {
      const s = sessoes.get(id);
      if (!s) throw new Error('sem sessão');
      s.chunks.push(bytes.slice());
    }),
    saveEnd: vi.fn(async (id) => {
      const s = sessoes.get(id);
      if (!s) throw new Error('sem sessão');
      s.ended = true;
      return { name: 'saida.bin' };
    }),
    saveAbort: vi.fn(async (id) => {
      const s = sessoes.get(id);
      if (s) s.aborted = true;
      aborted.push(id);
    }),
  };
}

describe('FsBridge: posse e ciclo de vida das sessões', () => {
  it('begin/chunk/end agregam os blocos e devolvem o nome', async () => {
    const backend = backendFake();
    const bridge = new FsBridge({ backend });
    const begin = await bridge.saveBegin('dev.a', { name: 'saida.bin' });
    expect(begin).not.toBeNull();
    const id = begin!.id;
    await bridge.saveChunk('dev.a', id, new Uint8Array([1, 2]));
    await bridge.saveChunk('dev.a', id, new Uint8Array([3]));
    expect(await bridge.saveEnd('dev.a', id)).toEqual({ name: 'saida.bin' });
    expect(backend.sessoes.get('bk1')?.chunks).toEqual([new Uint8Array([1, 2]), new Uint8Array([3])]);
    expect(backend.sessoes.get('bk1')?.ended).toBe(true);
  });

  it('begin cancelado devolve null', async () => {
    const backend = backendFake();
    backend.saveBegin = vi.fn(async () => null);
    const bridge = new FsBridge({ backend });
    expect(await bridge.saveBegin('dev.a', { name: 'x.txt' })).toBeNull();
  });

  it('abort descarta a sessão sem publicar', async () => {
    const backend = backendFake();
    const bridge = new FsBridge({ backend });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'x.txt' }))!;
    await bridge.saveChunk('dev.a', id, new Uint8Array([1]));
    await bridge.saveAbort('dev.a', id);
    expect(backend.sessoes.get('bk1')?.aborted).toBe(true);
    // idempotente
    await bridge.saveAbort('dev.a', id);
  });

  it('um plugin não usa o id de gravação de outro', async () => {
    const backend = backendFake();
    const bridge = new FsBridge({ backend });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'x.txt' }))!;
    await expect(bridge.saveChunk('dev.b', id, new Uint8Array([1]))).rejects.toThrow(/permission_denied/);
    await expect(bridge.saveEnd('dev.b', id)).rejects.toThrow(/permission_denied/);
    await expect(bridge.saveAbort('dev.b', id)).rejects.toThrow(/permission_denied/);
    expect(backend.saveChunk).not.toHaveBeenCalled();
    expect(backend.sessoes.get('bk1')?.aborted).not.toBe(true);
  });

  it('release descarta só as sessões do plugin (cleanup de stop/falha)', async () => {
    const backend = backendFake();
    const bridge = new FsBridge({ backend });
    const a = (await bridge.saveBegin('dev.a', { name: 'a.txt' }))!;
    const b = (await bridge.saveBegin('dev.b', { name: 'b.txt' }))!;
    await bridge.release('dev.a');
    expect(backend.sessoes.get('bk1')?.aborted).toBe(true);
    expect(backend.sessoes.get('bk2')?.aborted).not.toBe(true);
    await bridge.saveChunk('dev.a', a.id, new Uint8Array([1])).catch(() => undefined);
    await expect(bridge.saveChunk('dev.a', a.id, new Uint8Array([1]))).rejects.toThrow(/desconhecida/);
    await bridge.saveChunk('dev.b', b.id, new Uint8Array([2]));
  });

  it('pick repassa opções e bytes; limites de bloco e total são conferidos', async () => {
    const backend = backendFake();
    const bridge = new FsBridge({ backend, maxChunkBytes: 4, maxFileBytes: 5 });
    expect(await bridge.pick('dev.a', { title: 'Abrir', extensions: ['txt'] })).toEqual({ name: 'in.txt', bytes: new Uint8Array([7, 8]) });
    expect(backend.pick).toHaveBeenCalledWith({ title: 'Abrir', extensions: ['txt'] });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'x.txt' }))!;
    await expect(bridge.saveChunk('dev.a', id, new Uint8Array(5))).rejects.toThrow(/bloco acima/);
    await bridge.saveChunk('dev.a', id, new Uint8Array(4));
    await expect(bridge.saveChunk('dev.a', id, new Uint8Array(2))).rejects.toThrow(/arquivo acima/);
  });
});

describe('backend do navegador', () => {
  it('sem File System Access acumula em memória e entrega no saveEnd via fallback', async () => {
    const entregues: FsDeliverFile[] = [];
    const backend = createBrowserFsBackend({
      showSaveFilePicker: null,
      deliver: async (f) => {
        entregues.push(f);
        return 'baixado' as const;
      },
    });
    const bridge = new FsBridge({ backend });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'relatorio.csv', mime: 'text/csv' }))!;
    await bridge.saveChunk('dev.a', id, new TextEncoder().encode('a;b\n'));
    await bridge.saveChunk('dev.a', id, new TextEncoder().encode('1;2\n'));
    expect(await bridge.saveEnd('dev.a', id)).toEqual({ name: 'relatorio.csv' });
    expect(entregues).toHaveLength(1);
    expect(entregues[0]!.name).toBe('relatorio.csv');
    expect(entregues[0]!.mime).toBe('text/csv');
    expect(new TextDecoder().decode(entregues[0]!.bytes)).toBe('a;b\n1;2\n');
  });

  it('fallback: abort não entrega e excesso de tamanho descarta', async () => {
    const deliver = vi.fn(async () => 'baixado' as const);
    const backend = createBrowserFsBackend({ showSaveFilePicker: null, deliver, maxFileBytes: 4 });
    const bridge = new FsBridge({ backend });
    const a = (await bridge.saveBegin('dev.a', { name: 'a.bin' }))!;
    await bridge.saveChunk('dev.a', a.id, new Uint8Array([1, 2]));
    await bridge.saveAbort('dev.a', a.id);
    expect(deliver).not.toHaveBeenCalled();

    const b = (await bridge.saveBegin('dev.a', { name: 'b.bin' }))!;
    await expect(bridge.saveChunk('dev.a', b.id, new Uint8Array(5))).rejects.toThrow(/arquivo acima/);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('com showSaveFilePicker escreve em stream e fecha; cancelar devolve null', async () => {
    const escritos: Uint8Array[] = [];
    const close = vi.fn(async () => undefined);
    const abort = vi.fn(async () => undefined);
    const writable: FsWritableStream = {
      write: async (b) => {
        escritos.push(b);
      },
      close,
      abort,
    };
    const picker = vi.fn(async (): Promise<FsFileHandle> => ({
      name: 'escolhido.bin',
      createWritable: async () => writable,
    }));
    const browser = createBrowserFsBackend({ showSaveFilePicker: picker, deliver: async () => 'baixado' as const });
    const backend = browser;
    const bridge = new FsBridge({ backend });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'sugerido.bin' }))!;
    expect(picker).toHaveBeenCalledWith({ suggestedName: 'sugerido.bin' });
    await bridge.saveChunk('dev.a', id, new Uint8Array([9]));
    expect(await bridge.saveEnd('dev.a', id)).toEqual({ name: 'escolhido.bin' });
    expect(escritos).toEqual([new Uint8Array([9])]);
    expect(close).toHaveBeenCalledTimes(1);

    const cancelado = Object.assign(new Error('cancelado'), { name: 'AbortError' });
    const pickerCancela = vi.fn(async () => {
      throw cancelado;
    });
    const b2 = createBrowserFsBackend({ showSaveFilePicker: pickerCancela });
    const bridge2 = new FsBridge({ backend: b2 });
    expect(await bridge2.saveBegin('dev.a', { name: 'x.bin' })).toBeNull();

    // Falha que não é cancelamento (ex.: falta de gesto/segurança) cai no fallback em memória.
    const deliver = vi.fn(async () => 'baixado' as const);
    const pickerNegado = vi.fn(async () => {
      throw new Error('SecurityError');
    });
    const b3 = createBrowserFsBackend({ showSaveFilePicker: pickerNegado, deliver });
    const bridge3 = new FsBridge({ backend: b3 });
    const r3 = (await bridge3.saveBegin('dev.a', { name: 'y.bin' }))!;
    await bridge3.saveChunk('dev.a', r3.id, new Uint8Array([4]));
    expect(await bridge3.saveEnd('dev.a', r3.id)).toEqual({ name: 'y.bin' });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('pick usa o seletor injetado', async () => {
    const pick = vi.fn(async () => ({ name: 'a.txt', bytes: new Uint8Array([1]) }));
    const backend = createBrowserFsBackend({ pick });
    const bridge = new FsBridge({ backend });
    expect(await bridge.pick('dev.a', { title: 'Abrir', extensions: ['txt'] })).toEqual({ name: 'a.txt', bytes: new Uint8Array([1]) });
    expect(pick).toHaveBeenCalledWith({ title: 'Abrir', extensions: ['txt'] });
  });
});

describe('backend Tauri', () => {
  it('usa os comandos fs_salvar_* e converte bytes para array', async () => {
    const chamadas: Array<[string, Record<string, unknown> | undefined]> = [];
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      chamadas.push([cmd, args]);
      if (cmd === 'fs_salvar_iniciar') return 'id-rust';
      if (cmd === 'fs_salvar_fim') return 'final.bin';
      return null;
    });
    const backend = createTauriFsBackend(invoke, { pick: async () => ({ name: 'p.txt', bytes: new Uint8Array([1]) }) });
    const bridge = new FsBridge({ backend });
    expect(await bridge.pick('dev.a')).toEqual({ name: 'p.txt', bytes: new Uint8Array([1]) });
    const { id } = (await bridge.saveBegin('dev.a', { name: 'final.bin', mime: 'application/octet-stream' }))!;
    await bridge.saveChunk('dev.a', id, new Uint8Array([1, 2, 3]));
    expect(await bridge.saveEnd('dev.a', id)).toEqual({ name: 'final.bin' });
    await bridge.saveAbort('dev.a', 'outro-id');
    expect(chamadas[0]).toEqual(['fs_salvar_iniciar', { nome: 'final.bin', mime: 'application/octet-stream', suplemento: null }]);
    expect(chamadas[1]).toEqual(['fs_salvar_bloco', { id: 'id-rust', bytes: [1, 2, 3] }]);
    expect(chamadas[2]).toEqual(['fs_salvar_fim', { id: 'id-rust' }]);
  });

  it('saveBegin devolve null quando o usuário cancela no diálogo', async () => {
    const invoke = vi.fn(async () => null);
    const bridge = new FsBridge({ backend: createTauriFsBackend(invoke) });
    expect(await bridge.saveBegin('dev.a', { name: 'x.bin' })).toBeNull();
  });

  it('createAppFsBackend escolhe Tauri quando há invoke', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'fs_salvar_iniciar' ? 'id-1' : null));
    const backend = createAppFsBackend({ invoke, pick: async () => null });
    const bridge = new FsBridge({ backend });
    expect((await bridge.saveBegin('dev.a', { name: 'a.txt' }))!.id).toMatch(/^fs_/);
    expect(invoke).toHaveBeenCalledWith('fs_salvar_iniciar', { nome: 'a.txt', mime: null, suplemento: null });
  });

  it('passa o nome do suplemento ao diálogo nativo de salvar', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'fs_salvar_iniciar' ? 'id-2' : null));
    const backend = createAppFsBackend({ invoke, pick: async () => null });
    const bridge = new FsBridge({ backend, pluginName: (id) => (id === 'dev.a' ? 'Relatório HTML' : undefined) });
    expect((await bridge.saveBegin('dev.a', { name: 'a.txt' }))!.id).toMatch(/^fs_/);
    expect(invoke).toHaveBeenCalledWith('fs_salvar_iniciar', { nome: 'a.txt', mime: null, suplemento: 'Relatório HTML' });
  });
});
