/**
 * Testes do apresentador WebGL (W33b): escolha de contexto, textura reaproveitada por resolução,
 * upload sem cópia no caminho nativo, repack BGRA/linear, perda/restauração de contexto e fallback.
 *
 * Sem DOM: o contexto GL e o canvas são dublês estruturais; os números das enumerações são os
 * literais do WebGL (`RGBA8 = 0x8058`, `RGBA = 0x1908`, `LINEAR = 0x2601`), independentes do código.
 */

import { describe, expect, it, vi } from 'vitest';

import type { ApresentadorPrevia, CanvasDesenho, ContextoDesenho2d, QuadroApresentavel } from './frame.ts';
import { criarApresentadorPrevia } from './apresentador.ts';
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

interface Upload {
  textura: object | null;
  largura: number;
  altura: number;
  pixels: ArrayBufferView;
}

interface Alocacao {
  formatoInterno: number;
  largura: number;
  altura: number;
}

interface RegistroGl {
  programas: number;
  texturas: number;
  texturasApagadas: number;
  shaders: number;
  texImage2D: Alocacao[];
  uploads: Upload[];
  viewports: Array<[number, number, number, number]>;
  parametrosTextura: Array<[number, number]>;
  pixelStore: Array<[number, number]>;
  drawArrays: Array<[number, number, number]>;
  pedidosContexto: string[];
  ligada: object | null;
}

function criarGl(): { gl: ContextoGl; registro: RegistroGl; estado: { perdido: boolean } } {
  const registro: RegistroGl = {
    programas: 0,
    texturas: 0,
    texturasApagadas: 0,
    shaders: 0,
    texImage2D: [],
    uploads: [],
    viewports: [],
    parametrosTextura: [],
    pixelStore: [],
    drawArrays: [],
    pedidosContexto: [],
    ligada: null,
  };
  const estado = { perdido: false };
  const gl: ContextoGl = {
    ...CONSTANTES,
    createShader: () => {
      registro.shaders += 1;
      return { shader: registro.shaders };
    },
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => true,
    deleteShader: () => {},
    createProgram: () => {
      registro.programas += 1;
      return { programa: registro.programas };
    },
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => true,
    deleteProgram: () => {},
    useProgram: () => {},
    getAttribLocation: () => 0,
    getUniformLocation: () => ({ uniforme: 'u_tex' }),
    uniform1i: () => {},
    createBuffer: () => ({ buffer: 1 }),
    bindBuffer: () => {},
    bufferData: () => {},
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    deleteBuffer: () => {},
    createTexture: () => {
      registro.texturas += 1;
      return { textura: registro.texturas };
    },
    activeTexture: () => {},
    bindTexture: (_alvo, textura) => {
      if (textura) registro.ligada = textura;
    },
    texParameteri: (_alvo, pname, valor) => {
      registro.parametrosTextura.push([pname, valor]);
    },
    texImage2D: (_alvo, _nivel, formatoInterno, largura, altura) => {
      registro.texImage2D.push({ formatoInterno, largura, altura });
    },
    texSubImage2D: (_alvo, _nivel, _x, _y, largura, altura, _formato, _tipo, pixels) => {
      registro.uploads.push({ textura: registro.ligada, largura, altura, pixels });
    },
    pixelStorei: (pname, valor) => {
      registro.pixelStore.push([pname, valor]);
    },
    viewport: (x, y, largura, altura) => {
      registro.viewports.push([x, y, largura, altura]);
    },
    drawArrays: (modo, primeiro, quantidade) => {
      registro.drawArrays.push([modo, primeiro, quantidade]);
    },
    deleteTexture: () => {
      registro.texturasApagadas += 1;
    },
    isContextLost: () => estado.perdido,
  };
  return { gl, registro, estado };
}

interface Cenario {
  canvas: CanvasDesenho;
  gl: ContextoGl;
  registro: RegistroGl;
  estado: { perdido: boolean };
  putImageData: ReturnType<typeof vi.fn>;
  ouvintes: Map<string, (evento: EventoContextoGl) => void>;
  disparar(tipo: 'webglcontextlost' | 'webglcontextrestored', evento?: EventoContextoGl): void;
}

function criarCenario(
  opcoes: { gl2?: boolean; gl1?: boolean; canvas2d?: boolean; largura?: number; altura?: number } = {},
): Cenario {
  const { gl, registro, estado } = criarGl();
  const ouvintes = new Map<string, (evento: EventoContextoGl) => void>();
  const putImageData = vi.fn();
  const contexto2d: ContextoDesenho2d = {
    createImageData: (largura, altura) => ({ width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) }),
    putImageData: (imagem, x, y) => putImageData(imagem, x, y),
  };
  const canvas = {
    width: opcoes.largura ?? 0,
    height: opcoes.altura ?? 0,
    getContext(tipo: string) {
      registro.pedidosContexto.push(tipo);
      if (tipo === 'webgl2') return (opcoes.gl2 ?? true) ? gl : null;
      if (tipo === 'webgl') return (opcoes.gl1 ?? false) ? gl : null;
      if (tipo === '2d') return (opcoes.canvas2d ?? true) ? contexto2d : null;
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
    gl,
    registro,
    estado,
    putImageData,
    ouvintes,
    disparar(tipo, evento = {}) {
      ouvintes.get(tipo)?.(evento);
    },
  };
}

function quadro(over: Partial<QuadroApresentavel> = {}): QuadroApresentavel {
  const width = over.width ?? 2;
  const height = over.height ?? 1;
  return {
    frameId: 1,
    width,
    height,
    stride: width * 4,
    format: 'rgba8',
    colorSpace: 'srgb',
    pixels: new Uint8Array(width * height * 4),
    ...over,
  };
}

function apresentador(cenario: Cenario, opcoes: Parameters<typeof criarApresentadorPrevia>[1] = {}): ApresentadorPrevia {
  const criado = criarApresentadorPrevia(cenario.canvas, opcoes);
  expect(criado).not.toBeNull();
  return criado!;
}

describe('criarApresentadorPrevia — escolha do backend', () => {
  it('prefere WebGL2 quando disponível', () => {
    const cenario = criarCenario({ gl2: true, gl1: true });
    const ap = apresentador(cenario);
    expect(ap.descricao).toBe('webgl2');
    expect(cenario.registro.pedidosContexto).toEqual(['webgl2']);
  });

  it('cai para WebGL1 quando não há WebGL2', () => {
    const cenario = criarCenario({ gl2: false, gl1: true });
    const ap = apresentador(cenario);
    expect(ap.descricao).toBe('webgl1');
    expect(cenario.registro.pedidosContexto).toEqual(['webgl2', 'webgl']);
    expect(ap.desenhar(quadro())).toBe(true);
    expect(cenario.registro.texImage2D[0]!.formatoInterno).toBe(0x1908); // RGBA
  });

  it('sem WebGL usa o Canvas2D atual', () => {
    const cenario = criarCenario({ gl2: false, gl1: false, canvas2d: true });
    const ap = apresentador(cenario);
    expect(ap.descricao).toBe('canvas2d');
    expect(ap.desenhar(quadro())).toBe(true);
    expect(cenario.putImageData).toHaveBeenCalledTimes(1);
  });

  it('sem WebGL e sem Canvas2D devolve null (backend ausente)', () => {
    const cenario = criarCenario({ gl2: false, gl1: false, canvas2d: false });
    expect(criarApresentadorPrevia(cenario.canvas)).toBeNull();
  });
});

describe('ApresentadorWebgl — textura e quad', () => {
  it('usa RGBA8 no WebGL2 e passa os bytes nativos sem cópia', () => {
    const cenario = criarCenario({ largura: 1920, altura: 1080 });
    const ap = apresentador(cenario);
    const pixels = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(ap.desenhar(quadro({ pixels }))).toBe(true);

    const upload = cenario.registro.uploads[0]!;
    expect(upload.pixels).toBe(pixels); // mesma referência: nenhuma cópia no JS
    expect([upload.largura, upload.altura]).toEqual([2, 1]);
    expect(cenario.registro.texImage2D[0]).toMatchObject({ formatoInterno: 0x8058, largura: 2, altura: 1 });
    // Filtro linear e clamp (upscale suave da meia resolução da W33a).
    expect(cenario.registro.parametrosTextura).toContainEqual([0x2801, 0x2601]);
    expect(cenario.registro.parametrosTextura).toContainEqual([0x2800, 0x2601]);
    expect(cenario.registro.parametrosTextura).toContainEqual([0x2802, 0x812f]);
    expect(cenario.registro.parametrosTextura).toContainEqual([0x2803, 0x812f]);
    // O buffer do palco manda: quadro de 2×1 não encolhe o canvas de 1920×1080.
    expect(`${cenario.canvas.width}×${cenario.canvas.height}`).toBe('1920×1080');
    expect(cenario.registro.viewports).toEqual([[0, 0, 1920, 1080]]);
    expect(cenario.registro.drawArrays).toEqual([[0x0005, 0, 4]]);
  });

  it('reaproveita a textura por resolução e recria quando ela muda', () => {
    const cenario = criarCenario({ largura: 1920, altura: 1080 });
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro({ width: 2, height: 1 }))).toBe(true);
    expect(ap.desenhar(quadro({ width: 2, height: 1 }))).toBe(true);
    expect(ap.desenhar(quadro({ width: 4, height: 2 }))).toBe(true);

    expect(cenario.registro.texturas).toBe(2);
    expect(cenario.registro.texturasApagadas).toBe(1);
    expect(cenario.registro.texImage2D.map((t) => [t.largura, t.altura])).toEqual([[2, 1], [4, 2]]);
    expect(cenario.registro.uploads.map((u) => [u.largura, u.altura])).toEqual([[2, 1], [2, 1], [4, 2]]);
    expect(cenario.registro.uploads[0]!.textura).toBe(cenario.registro.uploads[1]!.textura);
    expect(cenario.registro.uploads[2]!.textura).not.toBe(cenario.registro.uploads[0]!.textura);
  });

  it('repacka BGRA e linear no scratch (a EOTF exata do Canvas2D)', () => {
    const cenario = criarCenario();
    const ap = apresentador(cenario);

    const bgra = Uint8Array.from([10, 20, 30, 255, 40, 50, 60, 128]);
    expect(ap.desenhar(quadro({ width: 2, height: 1, format: 'bgra8', pixels: bgra }))).toBe(true);
    const bgraUpload = cenario.registro.uploads[0]!.pixels;
    expect(bgraUpload).not.toBe(bgra);
    expect(Array.from(bgraUpload as Uint8Array).slice(0, 8)).toEqual([30, 20, 10, 255, 60, 50, 40, 128]);

    const linear = Uint8Array.from([0, 255, 128, 255]);
    expect(ap.desenhar(quadro({ width: 1, height: 1, colorSpace: 'linear', pixels: linear }))).toBe(true);
    const linearUpload = cenario.registro.uploads[1]!.pixels;
    expect(Array.from(linearUpload as Uint8Array).slice(0, 4)).toEqual([0, 255, 188, 255]); // 128/255 → sRGB 188 (literal)
  });

  it('adota a resolução do quadro só quando o canvas não tem buffer', () => {
    const cenario = criarCenario();
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro({ width: 3, height: 2 }))).toBe(true);
    expect(`${cenario.canvas.width}×${cenario.canvas.height}`).toBe('3×2');
    expect(cenario.registro.viewports).toEqual([[0, 0, 3, 2]]);
  });

  it('redimensionar troca o buffer/viewport sem recriar a textura', () => {
    const cenario = criarCenario({ largura: 1920, altura: 1080 });
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro())).toBe(true);
    ap.redimensionar(1366, 768);
    expect(`${cenario.canvas.width}×${cenario.canvas.height}`).toBe('1366×768');
    expect(ap.desenhar(quadro({ frameId: 2 }))).toBe(true);
    expect(cenario.registro.texturas).toBe(1);
    expect(cenario.registro.viewports.at(-1)).toEqual([0, 0, 1366, 768]);
    ap.redimensionar(0, 768); // inválido: ignora
    expect(cenario.canvas.width).toBe(1366);
  });

  it('recusa quadros inválidos sem tocar no GL', () => {
    const cenario = criarCenario();
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro({ width: 0 }))).toBe(false);
    expect(ap.desenhar(quadro({ width: 2, height: 2, pixels: new Uint8Array(4) }))).toBe(false);
    expect(cenario.registro.uploads).toHaveLength(0);
  });
});

describe('ApresentadorWebgl — perda de contexto', () => {
  it('para de desenhar enquanto perdido e recria ao restaurar', () => {
    const cenario = criarCenario({ largura: 1920, altura: 1080 });
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro())).toBe(true);

    const preventDefault = vi.fn();
    cenario.disparar('webglcontextlost', { preventDefault });
    cenario.estado.perdido = true;
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(ap.desenhar(quadro({ frameId: 2 }))).toBe(false);
    expect(cenario.registro.uploads).toHaveLength(1);

    cenario.estado.perdido = false;
    cenario.disparar('webglcontextrestored');
    expect(ap.desenhar(quadro({ frameId: 3 }))).toBe(true);
    expect(cenario.registro.uploads).toHaveLength(2);
    expect(cenario.registro.programas).toBe(2); // programa recriado
    expect(cenario.registro.texturas).toBe(2); // textura recriada
  });

  it('restaura sem o evento quando isContextLost volta a false', () => {
    const cenario = criarCenario({ largura: 4, altura: 4 });
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro())).toBe(true);
    cenario.disparar('webglcontextlost');
    cenario.estado.perdido = false; // o navegador restaurou, mas o evento não chegou
    expect(ap.desenhar(quadro({ frameId: 2 }))).toBe(true);
    expect(cenario.registro.uploads).toHaveLength(2);
  });

  it('cai para o Canvas2D injetado quando o contexto não volta', () => {
    const cenario = criarCenario({ largura: 1920, altura: 1080 });
    const fallback: ApresentadorPrevia & { desenhar: ReturnType<typeof vi.fn> } = {
      descricao: 'canvas2d',
      desenhar: vi.fn(() => true),
      redimensionar: vi.fn(),
      destruir: vi.fn(),
    };
    const ap = apresentador(cenario, { criarFallback: () => fallback, tentativasRestauro: 2 });
    expect(ap.desenhar(quadro())).toBe(true);

    cenario.disparar('webglcontextlost');
    cenario.estado.perdido = true;
    expect(ap.desenhar(quadro({ frameId: 2 }))).toBe(false); // tentativa 1
    expect(ap.desenhar(quadro({ frameId: 3 }))).toBe(true); // tentativa 2 → fallback
    expect(fallback.desenhar).toHaveBeenCalledTimes(1);
    expect(fallback.redimensionar).toHaveBeenCalledWith(1920, 1080);
    expect(ap.descricao).toBe('canvas2d');
    expect(cenario.registro.uploads).toHaveLength(1);
  });

  it('destruir solta recursos e ouvintes', () => {
    const cenario = criarCenario({ largura: 4, altura: 4 });
    const ap = apresentador(cenario);
    expect(ap.desenhar(quadro())).toBe(true);
    ap.destruir();
    expect(cenario.ouvintes.size).toBe(0);
    expect(cenario.registro.texturasApagadas).toBe(1);
    expect(ap.desenhar(quadro({ frameId: 2 }))).toBe(false);
    expect(cenario.registro.uploads).toHaveLength(1);
  });
});
