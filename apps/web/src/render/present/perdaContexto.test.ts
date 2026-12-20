import { describe, expect, it, vi } from 'vitest';
import { t, type Lang } from '../../editor/i18n.ts';
import { criarApresentadorPrevia } from './apresentador.ts';
import type { ApresentadorPrevia, CanvasDesenho, ContextoDesenho2d, QuadroApresentavel } from './frame.ts';
import type { ContextoGl, EventoContextoGl } from './webgl.ts';

const CONSTANTES = {
  TEXTURE_2D: 0x0de1,
  RGBA: 0x1908,
  UNSIGNED_BYTE: 0x1401,
  RGBA8: 0x8058,
  TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_MAG_FILTER: 0x2800,
  LINEAR: 0x2601,
  TEXTURE_WRAP_S: 0x2802,
  TEXTURE_WRAP_T: 0x2803,
  CLAMP_TO_EDGE: 0x812f,
  TEXTURE0: 0x84c0,
  ARRAY_BUFFER: 0x8892,
  STATIC_DRAW: 0x88e4,
  FLOAT: 0x1406,
  TRIANGLE_STRIP: 0x0005,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82,
  UNPACK_ALIGNMENT: 0x0cf5,
  UNPACK_FLIP_Y_WEBGL: 0x9240,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
  UNPACK_COLORSPACE_CONVERSION_WEBGL: 0x9243,
  NONE: 0,
} as const;

function cenario() {
  const estado = { perdido: false };
  const gl: ContextoGl = {
    ...CONSTANTES,
    createShader: () => ({}),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    deleteShader: () => {},
    createProgram: () => ({}),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    deleteProgram: () => {},
    useProgram: () => {},
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
    uniform1i: () => {},
    createBuffer: () => ({}),
    bindBuffer: () => {},
    bufferData: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    deleteBuffer: () => {},
    createTexture: () => ({}),
    activeTexture: () => {},
    bindTexture: () => {},
    texParameteri: () => {},
    texImage2D: () => {},
    texSubImage2D: () => {},
    pixelStorei: () => {},
    viewport: () => {},
    drawArrays: () => {},
    deleteTexture: () => {},
    isContextLost: () => estado.perdido,
  };
  const contexto2d: ContextoDesenho2d = {
    createImageData: (largura, altura) => ({ width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) }),
    putImageData: () => {},
  };
  const ouvintes = new Map<string, (evento: EventoContextoGl) => void>();
  const canvas = {
    width: 4,
    height: 4,
    getContext(tipo: string) {
      if (tipo === 'webgl2') return gl;
      if (tipo === '2d') return contexto2d;
      return null;
    },
    addEventListener(tipo: string, ouvinte: (evento: EventoContextoGl) => void) {
      ouvintes.set(tipo, ouvinte);
    },
    removeEventListener(tipo: string) {
      ouvintes.delete(tipo);
    },
  };
  return {
    canvas: canvas as unknown as CanvasDesenho,
    estado,
    disparar(tipo: 'webglcontextlost' | 'webglcontextrestored', evento: EventoContextoGl = {}) {
      ouvintes.get(tipo)?.(evento);
    },
  };
}

function quadro(frameId: number): QuadroApresentavel {
  return {
    frameId,
    width: 2,
    height: 2,
    stride: 8,
    format: 'rgba8',
    colorSpace: 'srgb',
    pixels: new Uint8Array(16),
  };
}

describe('apresentador WebGL avisa a interface na perda/restauro/fallback', () => {
  it('perde, restaura e recria o programa sem recriar o canvas', () => {
    const c = cenario();
    const eventos: string[] = [];
    const ap = criarApresentadorPrevia(c.canvas, { aoPerdaContexto: (e) => eventos.push(e) });
    expect(ap).not.toBeNull();
    expect(ap!.desenhar(quadro(1))).toBe(true);
    c.estado.perdido = true;
    c.disparar('webglcontextlost', { preventDefault: () => {} });
    expect(ap!.desenhar(quadro(2))).toBe(false);
    c.estado.perdido = false;
    c.disparar('webglcontextrestored');
    expect(ap!.desenhar(quadro(3))).toBe(true);
    expect(eventos).toEqual(['perdido', 'restaurado']);
  });

  it('ao esgotar o restauro cai para o apresentador simples e avisa fallback uma vez', () => {
    const c = cenario();
    const eventos: string[] = [];
    const fallback: ApresentadorPrevia = {
      descricao: 'canvas2d',
      desenhar: vi.fn(() => true),
      redimensionar: vi.fn(),
      destruir: vi.fn(),
    };
    const ap = criarApresentadorPrevia(c.canvas, {
      criarFallback: () => fallback,
      tentativasRestauro: 2,
      aoPerdaContexto: (e) => eventos.push(e),
    });
    expect(ap).not.toBeNull();
    c.estado.perdido = true;
    c.disparar('webglcontextlost', { preventDefault: () => {} });
    expect(ap!.desenhar(quadro(2))).toBe(false);
    expect(ap!.desenhar(quadro(3))).toBe(true);
    expect(fallback.desenhar).toHaveBeenCalledTimes(1);
    expect(eventos).toEqual(['perdido', 'fallback']);
    expect(ap!.descricao).toBe('canvas2d');
  });

  it('textos de aviso existem nos sete idiomas e não caem na chave', () => {
    const idiomas: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    const chaves = ['rv_preview_gpu_lost', 'rv_preview_gpu_restored', 'rv_preview_gpu_fallback'] as const;
    for (const lang of idiomas) {
      for (const chave of chaves) {
        const texto = t(lang, chave);
        expect(texto.length).toBeGreaterThan(0);
        expect(texto).not.toBe(chave);
      }
    }
    expect(t('pt', 'rv_preview_gpu_fallback')).toContain('visualização simples');
    expect(t('en', 'rv_preview_gpu_fallback')).toContain('simple view');
  });
});
