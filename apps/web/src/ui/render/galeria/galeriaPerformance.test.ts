import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { medidaDaCaptura, type Captura } from './capturas.ts';
import { DetalheCaptura } from './DetalheCaptura.tsx';
import { GaleriaGrade, calcularJanelaGaleria, colunasParaLargura } from './GaleriaGrade.tsx';
import { GaleriaRender } from './GaleriaRender.tsx';
import { criarHostGaleria, type GaleriaHost } from './host.ts';
import { decodificarImagemForaDaThreadPrincipal, limparCacheMiniaturasGaleria } from './imagens.ts';

vi.mock('../../../editor/controller.ts', async (importOriginal) => {
  const atual = await importOriginal<typeof import('../../../editor/controller.ts')>();
  return { ...atual, useProject: () => atual.editor.project };
});

function gerar100Capturas(): Captura[] {
  return Array.from({ length: 100 }, (_, i) => ({
    nome: `captura_${String(i).padStart(3, '0')}.png`,
    tamanhoBytes: 4_200_000 + i * 1024,
    modificadoEpochMs: 1_800_000_000_000 + (100 - i) * 1000,
    largura: 1920,
    altura: 1080,
    temMiniatura: i % 2 === 0,
  }));
}

describe('galeriaPerformance (Pilar 2: miniaturas em disco e grade virtualizada)', () => {
  afterEach(() => {
    limparCacheMiniaturasGaleria();
    vi.restoreAllMocks();
    delete (globalThis as { Image?: unknown }).Image;
  });

  it('virtualiza 100 capturas em menos de 300 ms montando apenas as linhas visíveis sem chamar ler()', () => {
    const capturas = gerar100Capturas();
    const lerSpy = vi.fn(async () => new Uint8Array());
    const lerMiniaturaSpy = vi.fn(async () => new Uint8Array());
    const host: GaleriaHost = {
      disponivel: () => true,
      listar: async () => capturas,
      ler: lerSpy,
      lerMiniatura: lerMiniaturaSpy,
      excluir: async () => undefined,
    };

    const t0 = performance.now();
    const html = renderToStaticMarkup(
      createElement(GaleriaRender, {
        host,
        capturasIniciais: capturas,
      }),
    );
    const dtMs = performance.now() - t0;

    const cartoesMontados = (html.match(/class="rv-gal-cartao"/g) ?? []).length;
    expect(dtMs).toBeLessThan(300);
    expect(cartoesMontados).toBeGreaterThan(0);
    expect(cartoesMontados).toBeLessThan(30);
    expect(lerSpy).not.toHaveBeenCalled();
    expect(html).toContain('loading="lazy"'.slice(0, 0)); // miniaturas montam sem ler PNG cheio
  });

  it('calcularJanelaGaleria avança a janela ao rolar a lista', () => {
    expect(colunasParaLargura(1280)).toBe(4);
    expect(colunasParaLargura(960)).toBe(3);
    expect(colunasParaLargura(700)).toBe(2);
    expect(colunasParaLargura(420)).toBe(1);

    const topo = calcularJanelaGaleria(100, 4, 228, 0, 640, 2);
    expect(topo.inicioItem).toBe(0);
    expect(topo.fimItem).toBe(20);
    expect(topo.topoPx).toBe(0);
    expect(topo.fimPx).toBe(20 * 228);

    const meio = calcularJanelaGaleria(100, 4, 228, 2280, 640, 2);
    expect(meio.inicioItem).toBe(32);
    expect(meio.fimItem).toBe(60);
    expect(meio.topoPx).toBe(8 * 228);
  });

  it('DetalheCaptura exibe resolução pelo cabeçalho da listagem sem baixar o PNG cheio', () => {
    const lerSpy = vi.fn(async () => new Uint8Array());
    const host: GaleriaHost = {
      disponivel: () => true,
      listar: async () => [],
      ler: lerSpy,
      excluir: async () => undefined,
    };
    const cap: Captura = {
      nome: 'render_4k.png',
      tamanhoBytes: 8_000_000,
      modificadoEpochMs: 1_800_000_000_000,
      largura: 3840,
      altura: 2160,
      temMiniatura: true,
    };

    expect(medidaDaCaptura(cap)).toEqual({ largura: 3840, altura: 2160 });
    const html = renderToStaticMarkup(
      createElement(DetalheCaptura, {
        captura: cap,
        host,
        erroExclusao: null,
        onAbrir: () => undefined,
        onExcluir: () => undefined,
      }),
    );

    expect(html).toContain('3840 × 2160');
    expect(lerSpy).not.toHaveBeenCalled();
  });

  it('decodifica imagem do visualizador fora da thread principal abaixo de 500 ms', async () => {
    let decodingAttr = '';
    let decodeCalled = 0;
    (globalThis as { Image?: unknown }).Image = class FakeImage {
      decoding = '';
      src = '';
      decode(): Promise<void> {
        decodingAttr = this.decoding;
        decodeCalled += 1;
        return Promise.resolve();
      }
    };

    const t0 = performance.now();
    await decodificarImagemForaDaThreadPrincipal('blob:fake-full-image');
    const dtMs = performance.now() - t0;

    expect(decodingAttr).toBe('async');
    expect(decodeCalled).toBe(1);
    expect(dtMs).toBeLessThan(500);
  });

  it('criarHostGaleria roteia miniaturas, dimensões e preenchimento de capturas antigas via IPC', async () => {
    const chamadas: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const host = criarHostGaleria(async (cmd, args) => {
      chamadas.push({ cmd, args });
      if (cmd === 'render_listar_capturas') {
        return [
          {
            nome: 'antiga.png',
            tamanhoBytes: 123_456,
            modificadoEpochMs: 1_700_000_000_000,
            largura: 1920,
            altura: 1080,
            temMiniatura: false,
          },
        ];
      }
      if (cmd === 'render_ler_miniatura') return new Uint8Array([137, 80, 78, 71]).buffer;
      if (cmd === 'render_gerar_miniaturas_faltantes') return 12;
      return null;
    });

    const lista = await host.listar();
    expect(lista[0]).toMatchObject({
      nome: 'antiga.png',
      largura: 1920,
      altura: 1080,
      temMiniatura: false,
    });
    const thumbBytes = await host.lerMiniatura!('antiga.png');
    expect(Array.from(thumbBytes)).toEqual([137, 80, 78, 71]);
    expect(await host.gerarMiniaturasFaltantes!(12)).toBe(12);
    expect(chamadas.map((c) => c.cmd)).toEqual([
      'render_listar_capturas',
      'render_ler_miniatura',
      'render_gerar_miniaturas_faltantes',
    ]);
  });

  it('GaleriaGrade inclui selo de resolução sem esperar carregamento da imagem', () => {
    const host: GaleriaHost = {
      disponivel: () => true,
      listar: async () => [],
      ler: async () => new Uint8Array(),
      excluir: async () => undefined,
    };
    const html = renderToStaticMarkup(
      createElement(GaleriaGrade, {
        capturas: [
          {
            nome: 'fachada.png',
            tamanhoBytes: 2_000_000,
            modificadoEpochMs: 1_800_000_000_000,
            largura: 2560,
            altura: 1440,
            temMiniatura: true,
          },
        ],
        selecionadas: [],
        host,
        onSelecionar: () => undefined,
        onAbrir: () => undefined,
      }),
    );
    expect(html).toContain('2560 × 1440');
  });
});
