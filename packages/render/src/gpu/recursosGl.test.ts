import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { wrap } from './contexto.ts';
import { registrarRecursosGl } from './recursosGl.ts';

function glFalso() {
  const ordem: string[] = [];
  let perdido = false;
  const ouvintes = new Map<string, Set<(e: unknown) => void>>();
  const tela = {
    width: 800,
    height: 600,
    addEventListener: (t: string, fn: (e: unknown) => void) => {
      if (!ouvintes.has(t)) ouvintes.set(t, new Set());
      ouvintes.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: (e: unknown) => void) => ouvintes.get(t)?.delete(fn),
  };
  const gl = {
    createTexture: () => ({ tipo: 'textura' }),
    deleteTexture: vi.fn(() => ordem.push('apaga')),
    createBuffer: () => ({ tipo: 'buffer' }),
    deleteBuffer: vi.fn(() => ordem.push('apaga')),
    finish: vi.fn(() => ordem.push('espera')),
    isContextLost: () => perdido,
    getExtension: () => ({ loseContext: () => ordem.push('perde'), restoreContext: () => undefined }),
  };
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    cru: gl,
    tela: tela as unknown as HTMLCanvasElement,
    ordem,
    perder: () => {
      perdido = true;
      for (const fn of ouvintes.get('webglcontextlost') ?? []) fn({ preventDefault: () => undefined });
    },
    voltar: () => (perdido = false),
  };
}

describe('registro dos objetos de placa', () => {
  it('fechar a vista apaga o que sobrou e encolhe a tela antes de perder o contexto', () => {
    const { gl, cru, tela, ordem } = glFalso();
    const r = { domElement: tela, getContext: () => gl, dispose: vi.fn() } as unknown as THREE.WebGLRenderer;
    const ctx = wrap(r, 'webgl2');
    const usada = gl.createTexture();
    gl.createTexture();
    gl.createBuffer();
    gl.deleteTexture(usada);
    ordem.length = 0;

    ctx.dispose();

    expect(ordem).toEqual(['apaga', 'apaga', 'espera', 'perde']);
    expect(cru.deleteTexture).toHaveBeenCalledTimes(2);
    expect(cru.deleteBuffer).toHaveBeenCalledTimes(1);
    expect([tela.width, tela.height]).toEqual([1, 1]);
  });

  it('devolve as funções originais', () => {
    const { gl, tela } = glFalso();
    const criar = gl.createTexture;
    const reg = registrarRecursosGl(gl, tela);
    expect(gl.createTexture).not.toBe(criar);
    reg.liberar();
    expect(gl.createTexture).toBe(criar);
  });

  it('contexto que caiu e voltou só apaga os objetos novos', async () => {
    const { gl, cru, tela, perder, voltar } = glFalso();
    const r = { domElement: tela, getContext: () => gl, dispose: vi.fn() } as unknown as THREE.WebGLRenderer;
    const ctx = wrap(r, 'webgl2');
    ctx.onLost(() => undefined);
    gl.createTexture();
    perder();
    voltar();
    gl.createTexture();
    ctx.dispose();
    expect(cru.deleteTexture).toHaveBeenCalledTimes(1);
  });

  it('contexto já perdido não recebe nenhuma chamada', () => {
    const { gl, cru, tela, perder } = glFalso();
    const reg = registrarRecursosGl(gl, tela);
    gl.createBuffer();
    perder();
    reg.liberar();
    expect(cru.deleteBuffer).not.toHaveBeenCalled();
    expect(cru.finish).not.toHaveBeenCalled();
  });
});
