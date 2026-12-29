import { describe, expect, it, vi } from 'vitest';
import { approxBytes } from './limits.ts';
import {
  CAP_IO_FILE,
  FS_MAX_CHUNK_BYTES,
  FS_SAVE_SLICE_BYTES,
  normalizeFsName,
  pluginFsApi,
  sanitizeFsPickOptions,
  type FsPort,
} from './fsPort.ts';

describe('approxBytes com binários', () => {
  it('conta TypedArray/ArrayBuffer por byteLength sem JSON.stringify', () => {
    const bytes = new Uint8Array(1024);
    expect(approxBytes(bytes)).toBeGreaterThanOrEqual(1024);
    expect(approxBytes(bytes)).toBeLessThan(2048);
    expect(approxBytes(bytes.buffer)).toBe(1024 + 8);
    // Uma view pequena sobre um buffer grande: o structured clone leva o buffer inteiro.
    const grande = new Uint8Array(4096);
    expect(approxBytes(grande.subarray(0, 8))).toBeGreaterThanOrEqual(4096);
  });

  it('mantém a estimativa de JSON para objetos e devolve Infinity para ciclo/função', () => {
    expect(approxBytes({ a: 'oi', n: 1 })).toBeGreaterThan(0);
    const ciclo: Record<string, unknown> = {};
    ciclo.self = ciclo;
    expect(approxBytes(ciclo)).toBe(Infinity);
    expect(approxBytes({ f: () => 1 })).toBe(Infinity);
  });
});

describe('normalização da porta fs', () => {
  it('higieniza nome, extensões e opções de pick', () => {
    expect(normalizeFsName('pasta/arquivo.csv')).toBe('arquivo.csv');
    expect(() => normalizeFsName('..')).toThrow(/nome/);
    expect(() => normalizeFsName('a:b.txt')).toThrow(/nome/);
    expect(sanitizeFsPickOptions({ title: '  Abrir  ', extensions: ['.CSV', 'csv', '../x', 'json', 7] })).toEqual({
      title: 'Abrir',
      extensions: ['csv', 'json'],
    });
  });

  it('recusa nomes de executáveis, scripts e atalhos, e nomes que o Windows normalizaria para eles', () => {
    for (const ruim of ['a.exe', 'A.BAT', 'run.sh', 'app.desktop', 'x.ps1', 'atalho.lnk', 'a.bat.', 'a.sh ', 'pasta/x.cmd', 'tema.reg']) {
      expect(() => normalizeFsName(ruim), ruim).toThrow(/nome|tipo/);
    }
    for (const boa of ['relatorio.html', 'projeto.igz', 'dados.csv', 'sem-extensao', 'Relatório açaí.txt']) expect(normalizeFsName(boa)).toBe(boa);
  });

  it('pluginFsApi exige io.file em cada chamada', async () => {
    const port: FsPort = {
      pick: vi.fn(async () => null),
      saveBegin: vi.fn(async () => null),
      saveChunk: vi.fn(async () => undefined),
      saveEnd: vi.fn(async () => ({ name: 'x' })),
      saveAbort: vi.fn(async () => undefined),
    };
    const sem = pluginFsApi(port, 'dev.teste', () => []);
    await expect(sem.pick()).rejects.toThrow(`permission_denied: ${CAP_IO_FILE}`);
    expect(port.pick).not.toHaveBeenCalled();
    const com = pluginFsApi(port, 'dev.teste', () => [CAP_IO_FILE]);
    await com.saveAbort('id');
    expect(port.saveAbort).toHaveBeenCalledWith('dev.teste', 'id');
  });

  it('save fatia em blocos e aborta em erro', async () => {
    const chunks: number[] = [];
    const abort = vi.fn(async () => undefined);
    const port: FsPort = {
      pick: async () => null,
      saveBegin: async () => ({ id: 's1' }),
      saveChunk: async (_p, _id, bytes) => {
        chunks.push(bytes.byteLength);
        if (chunks.length === 2) throw new Error('falha no disco');
      },
      saveEnd: async () => ({ name: 'saida.bin' }),
      saveAbort: abort,
    };
    const api = pluginFsApi(port, 'dev.teste', () => [CAP_IO_FILE]);
    const total = FS_SAVE_SLICE_BYTES * 2 + 10;
    await expect(api.save('saida.bin', new Uint8Array(total))).rejects.toThrow('falha no disco');
    expect(chunks).toEqual([FS_SAVE_SLICE_BYTES, FS_SAVE_SLICE_BYTES]);
    expect(abort).toHaveBeenCalledWith('dev.teste', 's1');
    expect(FS_MAX_CHUNK_BYTES).toBeGreaterThan(FS_SAVE_SLICE_BYTES);
  });

  it('save converte string para UTF-8 e devolve o nome final', async () => {
    const recebido: Uint8Array[] = [];
    const port: FsPort = {
      pick: async () => null,
      saveBegin: async () => ({ id: 's2' }),
      saveChunk: async (_p, _id, bytes) => {
        recebido.push(bytes);
      },
      saveEnd: async () => ({ name: 'nota.txt' }),
      saveAbort: async () => undefined,
    };
    const api = pluginFsApi(port, 'dev.teste', () => [CAP_IO_FILE]);
    expect(await api.save('nota.txt', 'olá')).toEqual({ name: 'nota.txt' });
    expect(new TextDecoder().decode(recebido[0])).toBe('olá');
  });
});
