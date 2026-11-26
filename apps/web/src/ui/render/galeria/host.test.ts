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

  // ── W35b: contexto do projeto, metadados e ações novas ─────────────────────

  const PROJETO = { raiz: '/home/ana/Projetos', pasta: 'Casa da Praça' };

  const METADADOS = {
    versao: 1,
    criadoEmEpochMs: 1_795_435_200_000,
    imagem: 'render-20261126-120000.png',
    formato: 'png',
    resolucao: { largura: 3840, altura: 2160 },
    camera: {
      projection: 'perspective',
      position: { x: 1, y: 2, z: 3 },
      target: { x: 0, y: 0, z: 1 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 1.0471975511965976,
      orthoHeight: 0,
      near: 0.05,
      far: 500,
    },
    atmosfera: { date: '2026-11-26', timeOfDay: 12, timeZone: -3, latitude: -23.55, longitude: -46.63, trueNorthOffset: 0 },
    nuvens: { auto: false, density: 0.4, variety: 0.5, cirrus: 0.3, contrails: 0, baseHeight: 1200, thickness: 800, offsetX: 0, offsetZ: 0 },
    qualidade: { capture: 'capture', atmosphere: 'high', shadows: 'high', denoise: false, samples: 64, preview: 'balanced', temporalAA: true },
    projetoNome: 'Casa da Praça',
    vista: { slot: 3 },
  };

  it('W35b: manda o projeto aberto nos comandos e normaliza os metadados da listagem', async () => {
    const { invoke, chamadas } = dublê({
      render_listar_capturas: [
        { nome: 'render-20261126-120000.png', tamanhoBytes: 2048, modificadoEpochMs: 1_795_435_200_000, metadados: METADADOS },
        { nome: 'antiga.png', tamanhoBytes: 1, modificadoEpochMs: 2, metadados: null },
      ],
      render_ler_captura: new Uint8Array([1]).buffer,
      render_pasta_capturas: '/home/ana/Projetos/Casa da Praça/Renders',
      render_salvar_captura_como: '/home/ana/Imagens/render.png',
      render_preferencias_ler: { ultimaPasta: '/home/ana/Imagens', salvarSemPerguntar: true },
      render_mover_capturas_do_padrao: 2,
      render_listar_capturas_padrao: [],
    });
    const host = criarHostGaleria(invoke, () => PROJETO);
    const capturas = await host.listar();
    expect(chamadas[0]).toEqual({ comando: 'render_listar_capturas', args: { projeto: PROJETO } });
    expect(capturas[0]?.metadados?.qualidade.samples).toBe(64);
    expect(capturas[0]?.metadados?.vista).toEqual({ slot: 3 });
    expect(capturas[1]?.metadados).toBeUndefined();
    expect(await host.pastaAtual?.()).toBe('/home/ana/Projetos/Casa da Praça/Renders');
    expect(await host.salvarComo?.('render-20261126-120000.png')).toBe('/home/ana/Imagens/render.png');
    expect(await host.preferencias?.()).toEqual({ ultimaPasta: '/home/ana/Imagens', salvarSemPerguntar: true });
    expect(await host.moverDoPadrao?.()).toBe(2);
    await host.abrirPasta?.();
    expect(chamadas.map((c) => c.comando)).toEqual([
      'render_listar_capturas',
      'render_pasta_capturas',
      'render_salvar_captura_como',
      'render_preferencias_ler',
      'render_mover_capturas_do_padrao',
      'render_abrir_pasta',
    ]);
    expect(chamadas[2]?.args).toEqual({ imagem: 'render-20261126-120000.png', projeto: PROJETO });
    expect(chamadas[5]?.args).toEqual({ projeto: PROJETO });
  });

  it('W35b: "Salvar como" cancela sem destino e atualiza a preferência de auto-salvar', async () => {
    const { invoke, chamadas } = dublê({ render_salvar_captura_como: null, render_preferencias_gravar: null });
    const host = criarHostGaleria(invoke, () => PROJETO);
    expect(await host.salvarComo?.('a.png')).toBeNull();
    await host.definirSalvarSemPerguntar?.(true);
    expect(chamadas[1]).toEqual({ comando: 'render_preferencias_gravar', args: { salvarSemPerguntar: true } });
  });
});
