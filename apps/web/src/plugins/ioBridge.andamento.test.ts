import { afterEach, describe, expect, it, vi } from 'vitest';
import { IO_HANDLER_TIMEOUT_MS, ScriptError, type ScriptCallOptions } from '@hestia/plugin-api';
import { IoBridge, type IoBridgeDeps, type IoOutcome, type IoProgress, type SavedFile } from './ioBridge.ts';
import { createBrowserFsBackend, createTauriFsBackend, FsBridge, saveWholeFile } from './fsBridge.ts';
import { rememberSaved, withSaved } from './pluginResult.ts';

function ponte(over: Partial<IoBridgeDeps> = {}) {
  const outcomes: IoOutcome[] = [];
  const andamento: Array<IoProgress | null> = [];
  const falhas: string[] = [];
  const registry = {
    exporters: () => [{ pluginId: 'dev.a', id: 'x', extension: 'txt', mime: 'text/plain', handler: 'exportar' }],
    importers: () => [],
    isGranted: () => false,
  } as unknown as IoBridgeDeps['registry'];
  const io = new IoBridge({
    registry,
    call: async () => 'conteudo',
    model: { read: () => ({ name: 'Casa' }) } as unknown as IoBridgeDeps['model'],
    deliver: async (name) => ({ name }),
    nameOf: () => 'Exportador',
    onOutcome: (o) => outcomes.push(o),
    onProgress: (p) => andamento.push(p),
    onHandlerError: (_id, d) => falhas.push(d ?? ''),
    ...over,
  });
  return { io, outcomes, andamento, falhas };
}

describe('exportação de suplemento: tempo, cancelamento e destino', () => {
  it('usa o limite próprio de arquivo e avisa início e fim', async () => {
    const call = vi.fn(async (_p: string, _h: string, _a: unknown[], _o?: ScriptCallOptions) => 'conteudo');
    const { io, andamento } = ponte({ call });
    expect(await io.exportWith('dev.a', 'x')).toMatchObject({ kind: 'exported', fileName: 'Casa.txt', file: { name: 'Casa.txt' } });
    expect(call.mock.calls[0]![3]!.timeoutMs).toBe(IO_HANDLER_TIMEOUT_MS);
    expect(IO_HANDLER_TIMEOUT_MS).toBeGreaterThan(30_000);
    expect(andamento.map((p) => p?.kind ?? null)).toEqual(['export', null]);
  });

  it('Cancelar interrompe sem aviso de falha, sem arquivo e libera a próxima', async () => {
    const deliver = vi.fn(async (name: string) => ({ name }));
    let rodada = 0;
    const { io, andamento, outcomes, falhas } = ponte({
      deliver,
      call: (_p, _h, _a, o) => (rodada++ > 0 ? Promise.resolve('ok') : new Promise((_r, rej) => {
        o!.signal!.addEventListener('abort', () => rej(new ScriptError('cancelled', 'cancelado')));
      })),
    });
    const p = io.exportWith('dev.a', 'x');
    await vi.waitFor(() => expect(andamento[0]).toBeTruthy());
    andamento[0]!.cancel();
    expect(await p).toEqual({ kind: 'cancelled', pluginName: 'Exportador', operation: 'export' });
    expect(deliver).not.toHaveBeenCalled();
    expect(falhas).toEqual([]);
    expect(andamento.at(-1)).toBeNull();
    expect((await io.exportWith('dev.a', 'x')).kind).toBe('exported');
    expect(outcomes).toHaveLength(2);
  });

  it('estourar o limite explica o motivo', async () => {
    const { io, falhas } = ponte({ call: () => Promise.reject(new ScriptError('timeout', 'tempo esgotado (600000 ms)')) });
    expect(await io.exportWith('dev.a', 'x')).toMatchObject({ kind: 'error', code: 'handler', detail: 'passou de 10 minutos e foi interrompido' });
    expect(falhas).toEqual(['passou de 10 minutos e foi interrompido']);
  });

  it('cancelar a escolha do destino não é erro', async () => {
    const { io } = ponte({ deliver: async () => null });
    expect(await io.exportWith('dev.a', 'x')).toMatchObject({ kind: 'cancelled', operation: 'export' });
  });
});

describe('destino do arquivo', () => {
  it('no app de mesa grava em blocos, informa o caminho e abre a pasta', async () => {
    const chamadas: string[] = [];
    let total = 0;
    const invoke = async (cmd: string, args?: Record<string, unknown>): Promise<unknown> => {
      chamadas.push(cmd);
      if (cmd === 'fs_salvar_iniciar') return 'id-1';
      if (cmd === 'fs_salvar_bloco') { total += (args!.bytes as number[]).length; return null; }
      if (cmd === 'fs_salvar_fim') return 'casa.igz';
      if (cmd === 'fs_caminho_salvo') return '/obras/casa.igz';
      return null;
    };
    const f = await saveWholeFile(createTauriFsBackend(invoke, { maxChunkBytes: 8 * 1024 * 1024 }), 'casa.igz', new Uint8Array(8 * 1024 * 1024 + 5), 'application/zip', 'Exportador');
    expect(total).toBe(8 * 1024 * 1024 + 5);
    expect(f).toMatchObject({ name: 'casa.igz', path: '/obras/casa.igz' });
    await f!.reveal!();
    expect(chamadas).toEqual(['fs_salvar_iniciar', 'fs_salvar_bloco', 'fs_salvar_bloco', 'fs_salvar_fim', 'fs_caminho_salvo', 'fs_mostrar_na_pasta']);
  });

  it('erro no meio descarta o arquivo parcial', async () => {
    const chamadas: string[] = [];
    const invoke = async (cmd: string): Promise<unknown> => {
      chamadas.push(cmd);
      if (cmd === 'fs_salvar_iniciar') return 'id-1';
      if (cmd === 'fs_salvar_bloco') throw new Error('disco cheio');
      return null;
    };
    await expect(saveWholeFile(createTauriFsBackend(invoke), 'a.txt', new Uint8Array(3), 'text/plain', 'X')).rejects.toThrow('disco cheio');
    expect(chamadas.at(-1)).toBe('fs_salvar_abortar');
  });

  it('no navegador sem a janela de salvar, diz que foi para a pasta de downloads', async () => {
    const f = await saveWholeFile(createBrowserFsBackend({ showSaveFilePicker: null, deliver: () => 'baixado' }), 'a.txt', new Uint8Array(3), 'text/plain', 'X');
    expect(f).toEqual({ name: 'a.txt', downloaded: true });
  });

  it('o suplemento recebe só o nome; o caminho completo fica no app', async () => {
    const salvos: SavedFile[] = [];
    const invoke = async (cmd: string): Promise<unknown> => (cmd === 'fs_salvar_iniciar' ? 'id-1' : cmd === 'fs_salvar_fim' ? 'a.txt' : cmd === 'fs_caminho_salvo' ? '/segredo/a.txt' : null);
    const fs = new FsBridge({ backend: createTauriFsBackend(invoke), onSaved: (_id, f) => salvos.push(f) });
    const { id } = (await fs.saveBegin('dev.a', { name: 'a.txt' }))!;
    expect(await fs.saveEnd('dev.a', id)).toEqual({ name: 'a.txt' });
    expect(salvos[0]!.path).toBe('/segredo/a.txt');
  });
});

describe('resultado com o arquivo gravado', () => {
  afterEach(() => { withSaved({ pluginId: 'dev.a', pluginName: 'A', message: '' }); });
  const r = { pluginId: 'dev.a', pluginName: 'A', message: 'ok', startedAt: 100 };

  it('mostra o arquivo gravado durante a ação e só uma vez', () => {
    rememberSaved('dev.a', { name: 'a.txt' }, 150);
    expect(withSaved(r).saved).toEqual({ name: 'a.txt' });
    expect(withSaved(r).saved).toBeUndefined();
  });

  it('não mostra o arquivo de uma ação anterior nem o de outro suplemento', () => {
    rememberSaved('dev.a', { name: 'velho.txt' }, 50);
    expect(withSaved(r).saved).toBeUndefined();
    rememberSaved('dev.b', { name: 'b.txt' }, 150);
    expect(withSaved(r).saved).toBeUndefined();
  });
});
