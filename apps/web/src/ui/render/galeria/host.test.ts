/**
 * Porta dos comandos Tauri da galeria (W10c): nomes dos comandos, argumentos e normalização das
 * respostas. Nenhum `invoke` real: o dublê registra as chamadas.
 */

import { describe, expect, it } from 'vitest';
import { criarHostGaleria } from './host.ts';

interface Chamada {
  comando: string;
  args?: Record<string, unknown>;
}

function dublê(respostas: Record<string, unknown>): { invoke: (comando: string, args?: Record<string, unknown>) => Promise<unknown>; chamadas: Chamada[] } {
  const chamadas: Chamada[] = [];
  return {
    chamadas,
    invoke: async (comando, args) => {
      chamadas.push({ comando, args });
      return respostas[comando];
    },
  };
}

describe('criarHostGaleria', () => {
  it('sem invoke (navegador) a galeria não existe e os métodos recusam', async () => {
    const host = criarHostGaleria(null);
    expect(host.disponivel()).toBe(false);
    await expect(host.listar()).rejects.toThrow('só existe no app desktop');
    await expect(host.ler('a.png')).rejects.toThrow('só existe no app desktop');
    await expect(host.excluir('a.png')).rejects.toThrow('só existe no app desktop');
  });

  it('lista pelo comando render_listar_capturas e normaliza os campos', async () => {
    const { invoke, chamadas } = dublê({
      render_listar_capturas: [
        { nome: 'render-20261123-120000.png', tamanhoBytes: 2048, modificadoEpochMs: 1_795_435_200_000 },
        { nome: '', tamanhoBytes: 1, modificadoEpochMs: 2 },
        { tamanhoBytes: 3 },
        { nome: 'b.exr', tamanhoBytes: 'x', modificadoEpochMs: null },
      ],
    });
    const capturas = await criarHostGaleria(invoke).listar();
    expect(chamadas).toEqual([{ comando: 'render_listar_capturas' }]);
    expect(capturas).toEqual([
      { nome: 'render-20261123-120000.png', tamanhoBytes: 2048, modificadoEpochMs: 1_795_435_200_000 },
      { nome: 'b.exr', tamanhoBytes: 0, modificadoEpochMs: 0 },
    ]);
  });

  it('lê bytes crus com o nome exato e recusa resposta sem bytes', async () => {
    const { invoke, chamadas } = dublê({ render_ler_captura: new Uint8Array([1, 2, 3]).buffer });
    const host = criarHostGaleria(invoke);
    expect(await host.ler('a.png')).toEqual(new Uint8Array([1, 2, 3]));
    expect(chamadas).toEqual([{ comando: 'render_ler_captura', args: { nome: 'a.png' } }]);

    const semBytes = criarHostGaleria(async () => null);
    await expect(semBytes.ler('a.png')).rejects.toThrow('não devolveu bytes');
  });

  it('exclui pelo comando render_excluir_captura', async () => {
    const { invoke, chamadas } = dublê({ render_excluir_captura: null });
    await criarHostGaleria(invoke).excluir('antiga.png');
    expect(chamadas).toEqual([{ comando: 'render_excluir_captura', args: { nome: 'antiga.png' } }]);
  });
});
