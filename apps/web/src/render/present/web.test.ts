/**
 * Testes da fábrica web (F1.14/F1.17): sem WebGPU não há Canvas2D silencioso (B7), a não ser que
 * a composição injete um apresentador (ex.: o caminho `unsupported` da F1.17).
 */

import { describe, expect, it, vi } from 'vitest';

import type { ContextoDesenho2d } from './frame.ts';
import { criarApresentacaoWeb } from './web.ts';

function canvasFalso(): { width: number; height: number; getContext(tipo: '2d'): ContextoDesenho2d | null } {
  const contexto: ContextoDesenho2d = {
    createImageData: (largura, altura) => ({ width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) }),
    putImageData: () => {},
  };
  return { width: 0, height: 0, getContext: () => contexto };
}

const comum = () => ({
  canvas: canvasFalso(),
  sessao: { primeiroFrameApresentado: vi.fn() },
  aoFps: () => {},
});

describe('criarApresentacaoWeb', () => {
  it('sem WebGPU devolve null (estado unsupported é da F1.17)', () => {
    expect(criarApresentacaoWeb({ ...comum(), webgpu: false })).toBeNull();
  });

  it('com WebGPU (ou não declarado) usa Canvas2D e canal none', () => {
    const controlador = criarApresentacaoWeb({ ...comum(), webgpu: true });
    expect(controlador).not.toBeNull();
    expect(controlador!.canal()).toBe('none');
    expect(controlador!.stats().apresentador).toBe('canvas2d');
  });

  it('apresentador injetado vence a ausência de WebGPU', () => {
    const apresentador = { descricao: 'duble', desenhar: () => true, redimensionar: () => {}, destruir: () => {} };
    const controlador = criarApresentacaoWeb({ ...comum(), webgpu: false, apresentador });
    expect(controlador).not.toBeNull();
    expect(controlador!.stats().apresentador).toBe('duble');
  });
});
