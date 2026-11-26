/**
 * Testes da apresentação no canvas (F1.14) — pixels crus, BGRA, linear→sRGB, buffer e descarte.
 * Sem DOM: o canvas/contexto são dublês estruturais.
 */

import { describe, expect, it, vi } from 'vitest';

import {
  ApresentadorCanvas2d,
  criarApresentadorCanvas2d,
  prepararRgba,
  type ContextoDesenho2d,
  type ImagemDesenho,
  type QuadroApresentavel,
} from './frame.ts';

interface DublêCanvas {
  width: number;
  height: number;
  getContext(tipo: '2d'): ContextoDesenho2d | null;
}

function quadro(over: Partial<QuadroApresentavel> = {}): QuadroApresentavel {
  const width = over.width ?? 2;
  const height = over.height ?? 1;
  const pixels = over.pixels ?? new Uint8Array(width * height * 4);
  return {
    frameId: 1,
    width,
    height,
    stride: width * 4,
    format: 'rgba8',
    colorSpace: 'srgb',
    pixels,
    ...over,
  };
}

function canvasFalso(suporta2d = true): { canvas: DublêCanvas; desenhos: ImagemDesenho[]; contexto: ContextoDesenho2d } {
  const desenhos: ImagemDesenho[] = [];
  const contexto: ContextoDesenho2d = {
    createImageData: (largura, altura) => ({ width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) }),
    putImageData: (imagem) => {
      desenhos.push({ width: imagem.width, height: imagem.height, data: new Uint8ClampedArray(imagem.data) });
    },
  };
  const canvas: DublêCanvas = {
    width: 0,
    height: 0,
    getContext: (tipo) => (suporta2d && tipo === '2d' ? contexto : null),
  };
  return { canvas, desenhos, contexto };
}

describe('prepararRgba', () => {
  it('copia RGBA/sRGB em bloco', () => {
    const pixels = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const destino = new Uint8ClampedArray(8);
    expect(prepararRgba(quadro({ width: 2, height: 1, pixels }), destino)).toBe(true);
    expect([...destino]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('W36: quadro sRGB com tons escuros não passa pela LUT (o tonemap já codificou)', () => {
    // 13/22/28 são os níveis que a quantização linear antiga gerava para a mesma penumbra; se a
    // prévia aplicasse a LUT de novo eles subiriam para ~59/75/85 e o escuro clarearia.
    const pixels = Uint8Array.from([13, 22, 28, 255]);
    const destino = new Uint8ClampedArray(4);
    expect(prepararRgba(quadro({ width: 1, height: 1, colorSpace: 'srgb', pixels }), destino)).toBe(true);
    expect([...destino]).toEqual([13, 22, 28, 255]);
  });

  it('troca BGRA→RGBA sem perder alpha', () => {
    const pixels = Uint8Array.from([10, 20, 30, 255, 40, 50, 60, 128]);
    const destino = new Uint8ClampedArray(8);
    expect(prepararRgba(quadro({ width: 2, height: 1, format: 'bgra8', pixels }), destino)).toBe(true);
    expect([...destino]).toEqual([30, 20, 10, 255, 60, 50, 40, 128]);
  });

  it('converte linear→sRGB quando o canal anuncia linear', () => {
    const pixels = Uint8Array.from([0, 255, 128, 255]);
    const destino = new Uint8ClampedArray(4);
    expect(prepararRgba(quadro({ width: 1, height: 1, colorSpace: 'linear', pixels }), destino)).toBe(true);
    expect(destino[0]).toBe(0);
    expect(destino[1]).toBe(255);
    expect(destino[2]).toBeGreaterThan(128);
    expect(destino[3]).toBe(255);
  });

  it('recusa dimensões/pixels inválidos', () => {
    expect(prepararRgba(quadro({ width: 0 }), new Uint8ClampedArray(4))).toBe(false);
    expect(prepararRgba(quadro({ width: 2, height: 2, pixels: new Uint8Array(4) }), new Uint8ClampedArray(16))).toBe(false);
  });
});

describe('ApresentadorCanvas2d', () => {
  it('desenha no buffer real e reaproveita a imagem', () => {
    const { canvas, desenhos } = canvasFalso();
    const apresentador = criarApresentadorCanvas2d(canvas);
    expect(apresentador).not.toBeNull();
    expect(apresentador!.descricao).toBe('canvas2d');

    const pixels = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(apresentador!.desenhar(quadro({ width: 2, height: 1, pixels }))).toBe(true);
    expect(canvas.width).toBe(2);
    expect(canvas.height).toBe(1);
    expect([...desenhos[0]!.data]).toEqual([...pixels]);

    expect(apresentador!.desenhar(quadro({ frameId: 2, width: 2, height: 1, pixels }))).toBe(true);
    expect(desenhos).toHaveLength(2);
    expect(apresentador!.desenhar(quadro({ width: 2, height: 1, pixels: new Uint8Array(2) }))).toBe(false);
  });

  it('redimensiona sem recriar o contexto e recria só a imagem', () => {
    const { canvas, desenhos } = canvasFalso();
    const apresentador = new ApresentadorCanvas2d(canvas, canvas.getContext('2d')!);
    apresentador.desenhar(quadro({ width: 2, height: 1 }));
    apresentador.redimensionar(4, 2);
    expect(canvas.width).toBe(4);
    expect(canvas.height).toBe(2);
    apresentador.desenhar(quadro({ width: 4, height: 2, pixels: new Uint8Array(32) }));
    expect(desenhos.at(-1)).toMatchObject({ width: 4, height: 2 });
  });

  it('W33a: no palco adota a resolução do quadro (1,0 ou 0,5) para putImageData 1:1', () => {
    const { canvas, desenhos } = canvasFalso();
    canvas.width = 1920;
    canvas.height = 1080;
    const apresentador = new ApresentadorCanvas2d(canvas, canvas.getContext('2d')!, undefined, true);
    expect(apresentador.desenhar(quadro({ width: 960, height: 540, pixels: new Uint8Array(960 * 540 * 4) }))).toBe(true);
    expect(canvas.width).toBe(960);
    expect(canvas.height).toBe(540);
    expect(desenhos[0]).toMatchObject({ width: 960, height: 540 });
    expect(apresentador.desenhar(quadro({ frameId: 2, width: 1920, height: 1080, pixels: new Uint8Array(1920 * 1080 * 4) }))).toBe(true);
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
  });

  it('não troca o buffer do palco pela resolução do quadro (B6)', () => {
    const { canvas, desenhos, contexto } = canvasFalso();
    canvas.width = 1920;
    canvas.height = 1080;
    const apresentador = new ApresentadorCanvas2d(canvas, contexto);
    expect(apresentador.desenhar(quadro({ width: 2, height: 1 }))).toBe(true);
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
    expect(desenhos[0]).toMatchObject({ width: 2, height: 1 });
    // O buffer explícito continua sendo o dono do tamanho.
    apresentador.redimensionar(1366, 768);
    expect(canvas.width).toBe(1366);
    expect(canvas.height).toBe(768);
  });

  it('devolve null quando o canvas não tem contexto 2D (backend anunciado)', () => {
    const { canvas } = canvasFalso(false);
    expect(criarApresentadorCanvas2d(canvas)).toBeNull();
  });

  it('não propaga exceção do putImageData', () => {
    const { canvas, contexto } = canvasFalso();
    contexto.putImageData = vi.fn(() => {
      throw new Error('contexto perdido');
    });
    const apresentador = new ApresentadorCanvas2d(canvas, contexto);
    expect(apresentador.desenhar(quadro())).toBe(false);
  });

  it('destruir solta a imagem sem tocar no canvas', () => {
    const { canvas } = canvasFalso();
    const apresentador = new ApresentadorCanvas2d(canvas, canvas.getContext('2d')!);
    apresentador.desenhar(quadro());
    apresentador.destruir();
    expect(canvas.getContext('2d')).not.toBeNull();
  });
});
