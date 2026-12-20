/**
 * Apresentação do quadro de prévia por WebGL2 (fallback WebGL1) — W33b.
 *
 * O quadro chega do canal como bytes RGBA compactos. Aqui ele sobe direto para uma textura RGBA8
 * reaproveitada por resolução (`texSubImage2D` sem cópia extra no caminho nativo RGBA/sRGB) e é
 * desenhado num quad de tela cheia com filtro linear — o upscale da meia resolução (W33a) fica
 * suave e o custo de CPU do `putImageData` sai do caminho.
 *
 * Cor: os bytes já vêm em sRGB. A textura usa o formato interno **RGBA** (não `SRGB8_ALPHA8`) e o
 * shader só passa o texel adiante; o framebuffer padrão do canvas já é sRGB, então nenhum encode
 * de gama é aplicado de novo. Quadros `linear`/`bgra8` (caminho não nativo) são repackados em um
 * scratch reaproveitado com `prepararRgba` (a mesma EOTF exata do Canvas2D).
 *
 * Perda de contexto: `webglcontextlost` é interceptado com `preventDefault` (é o que habilita a
 * restauração), os handles são esquecidos e `desenhar` para de mexer no GL. Em
 * `webglcontextrestored` (ou quando `isContextLost()` volta a `false`) o programa/buffer/textura
 * são recriados. Se o contexto não voltar, o apresentador delega a um Canvas2D injetado
 * (`criarFallback`) — o mesmo canvas não pode voltar a ser 2D depois de ter recebido um contexto
 * WebGL, por isso o substituto é responsabilidade de quem injeta. Sem injetor, `desenhar` devolve
 * `false` e o palco anuncia a ausência.
 *
 * Tipos estruturais (`ContextoGl`/`CanvasGl`) deixam o teste rodar em `node` com dublês, sem DOM.
 *
 * Como medir o custo por quadro (não roda no portão): no app real, WebKitGTK em 1920×1080, medir
 * `performance.now()` em volta de `controlador.apresentar(quadro)` com 300 quadros sintéticos e
 * comparar p50/p95 do caminho WebGL com o Canvas2D injetado por `deps.criarApresentador`
 * (`criarApresentadorCanvas2d`). O teste em node só verifica chamadas/handles; o relógio de GPU
 * pertence à janela de GPU do coordenador.
 */

import {
  prepararRgba,
  type ApresentadorPrevia,
  type ContextoDesenho2d,
  type QuadroApresentavel,
} from './frame.ts';

/** Handle opaco do GL (shader/programa/buffer/textura/local de uniforme). */
export type HandleGl = object;

/** Evento mínimo de perda/restauração de contexto. */
export interface EventoContextoGl {
  preventDefault?(): void;
}

/** O subconjunto do contexto WebGL que o apresentador usa (constantes + chamadas). */
export interface ContextoGl {
  readonly TEXTURE_2D: number;
  readonly RGBA: number;
  readonly UNSIGNED_BYTE: number;
  readonly RGBA8?: number;
  readonly TEXTURE_MIN_FILTER: number;
  readonly TEXTURE_MAG_FILTER: number;
  readonly LINEAR: number;
  readonly TEXTURE_WRAP_S: number;
  readonly TEXTURE_WRAP_T: number;
  readonly CLAMP_TO_EDGE: number;
  readonly TEXTURE0: number;
  readonly ARRAY_BUFFER: number;
  readonly STATIC_DRAW: number;
  readonly FLOAT: number;
  readonly TRIANGLE_STRIP: number;
  readonly VERTEX_SHADER: number;
  readonly FRAGMENT_SHADER: number;
  readonly COMPILE_STATUS: number;
  readonly LINK_STATUS: number;
  readonly UNPACK_ALIGNMENT: number;
  readonly UNPACK_FLIP_Y_WEBGL: number;
  readonly UNPACK_PREMULTIPLY_ALPHA_WEBGL: number;
  readonly UNPACK_COLORSPACE_CONVERSION_WEBGL: number;
  readonly NONE: number;

  createShader(tipo: number): HandleGl | null;
  shaderSource(shader: HandleGl, fonte: string): void;
  compileShader(shader: HandleGl): void;
  getShaderParameter(shader: HandleGl, pname: number): boolean;
  deleteShader(shader: HandleGl): void;
  createProgram(): HandleGl | null;
  attachShader(programa: HandleGl, shader: HandleGl): void;
  linkProgram(programa: HandleGl): void;
  getProgramParameter(programa: HandleGl, pname: number): boolean;
  deleteProgram(programa: HandleGl): void;
  useProgram(programa: HandleGl | null): void;
  getAttribLocation(programa: HandleGl, nome: string): number;
  getUniformLocation(programa: HandleGl, nome: string): HandleGl | null;
  uniform1i(local: HandleGl, valor: number): void;
  createBuffer(): HandleGl | null;
  bindBuffer(alvo: number, buffer: HandleGl | null): void;
  bufferData(alvo: number, dados: Float32Array, uso: number): void;
  enableVertexAttribArray(indice: number): void;
  vertexAttribPointer(indice: number, tamanho: number, tipo: number, normalizado: boolean, passo: number, deslocamento: number): void;
  deleteBuffer(buffer: HandleGl): void;
  createTexture(): HandleGl | null;
  activeTexture(unidade: number): void;
  bindTexture(alvo: number, textura: HandleGl | null): void;
  texParameteri(alvo: number, pname: number, valor: number): void;
  texImage2D(
    alvo: number,
    nivel: number,
    formatoInterno: number,
    largura: number,
    altura: number,
    borda: number,
    formato: number,
    tipo: number,
    pixels: ArrayBufferView | null,
  ): void;
  texSubImage2D(
    alvo: number,
    nivel: number,
    x: number,
    y: number,
    largura: number,
    altura: number,
    formato: number,
    tipo: number,
    pixels: ArrayBufferView,
  ): void;
  pixelStorei(pname: number, valor: number): void;
  viewport(x: number, y: number, largura: number, altura: number): void;
  drawArrays(modo: number, primeiro: number, quantidade: number): void;
  deleteTexture(textura: HandleGl): void;
  isContextLost?(): boolean;
}

/** Canvas com os contextos GL e os eventos de contexto (o `<canvas>` real satisfaz). */
export interface CanvasGl {
  width: number;
  height: number;
  getContext(tipo: '2d'): ContextoDesenho2d | null;
  getContext(tipo: 'webgl2' | 'webgl', atributos?: Record<string, unknown>): ContextoGl | null;
  addEventListener?(tipo: 'webglcontextlost' | 'webglcontextrestored', ouvinte: (evento: EventoContextoGl) => void): void;
  removeEventListener?(tipo: 'webglcontextlost' | 'webglcontextrestored', ouvinte: (evento: EventoContextoGl) => void): void;
}

/** Evento de contexto do apresentador (perda, restauro ou fallback para o modo simples). */
export type EstadoContextoGl = 'perdido' | 'restaurado' | 'fallback';

export interface OpcoesApresentadorGl {
  /** `true` = contexto WebGL2 (formato interno `RGBA8`); `false` = WebGL1 (`RGBA`). */
  gl2: boolean;
  /** Canvas2D substituto quando o contexto não volta; ausente = sem fallback possível. */
  criarFallback?: () => ApresentadorPrevia | null;
  /** Quadros sem restauração antes de tentar o fallback (default 120, ~2 s a 60 Hz). */
  tentativasRestauro?: number;
  /** Aviso de ciclo de vida do contexto para a interface mostrar a mensagem traduzida. */
  aoPerdaContexto?: (estado: EstadoContextoGl) => void;
}

/** Atributos de criação: sem alpha/depth/stencil, sem antialias (o filtro linear é da textura). */
export const ATRIBUTOS_GL: Readonly<Record<string, unknown>> = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  // Os bytes chegam com a primeira linha no topo; v=0 é o topo da tela (+1 no clip space).
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D u_tex;
varying vec2 v_uv;
void main() {
  // Pass-through: os bytes já estão em sRGB; nenhum encode de gama aqui.
  gl_FragColor = vec4(texture2D(u_tex, v_uv).rgb, 1.0);
}`;

/** Quad em triangle strip (2 triângulos, 4 vértices) cobrindo o clip space. */
const VERTICES_QUAD = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);

const TENTATIVAS_RESTAURO_PADRAO = 120;

interface TexturaReaproveitada {
  id: HandleGl;
  largura: number;
  altura: number;
}

function inteiroPositivo(valor: number): boolean {
  return Number.isInteger(valor) && valor > 0;
}

/** Compila um shader; `null` = falha (o chamador decide o fallback). */
function compilar(gl: ContextoGl, tipo: number, fonte: string): HandleGl | null {
  const shader = gl.createShader(tipo);
  if (!shader) return null;
  gl.shaderSource(shader, fonte);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

interface ProgramaGl {
  programa: HandleGl;
  atributo: number;
  uniforme: HandleGl;
}

function criarPrograma(gl: ContextoGl): ProgramaGl | null {
  const vs = compilar(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  if (!vs) return null;
  const fs = compilar(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!fs) {
    gl.deleteShader(vs);
    return null;
  }
  const programa = gl.createProgram();
  if (!programa) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(programa, vs);
  gl.attachShader(programa, fs);
  gl.linkProgram(programa);
  // Os shaders já estão ligados ao programa; podem ser liberados em ambos os caminhos.
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) {
    gl.deleteProgram(programa);
    return null;
  }
  const uniforme = gl.getUniformLocation(programa, 'u_tex');
  if (uniforme === null) {
    gl.deleteProgram(programa);
    return null;
  }
  return { programa, atributo: gl.getAttribLocation(programa, 'a_pos'), uniforme };
}

/**
 * Apresentador WebGL. Crie por `ApresentadorWebgl.criar` ou, preferencialmente, pela fábrica
 * `criarApresentadorPrevia` (escolhe WebGL2 → WebGL1 → Canvas2D).
 */
export class ApresentadorWebgl implements ApresentadorPrevia {
  private readonly rotulo: 'webgl2' | 'webgl1';
  private programa: ProgramaGl | null = null;
  private buffer: HandleGl | null = null;
  private textura: TexturaReaproveitada | null = null;
  private scratch: Uint8ClampedArray | null = null;
  private perdido = false;
  private destruido = false;
  private tentativas = 0;
  private fallback: ApresentadorPrevia | null = null;
  private fallbackTentado = false;
  private readonly limiteTentativas: number;
  private readonly aoPerder = (evento: EventoContextoGl): void => {
    evento.preventDefault?.();
    this.perdido = true;
    this.tentativas = 0;
    // Com o contexto perdido os handles são inválidos: esqueça sem chamar o GL.
    this.programa = null;
    this.buffer = null;
    this.textura = null;
    this.notificarContexto('perdido');
  };
  private readonly aoRestaurar = (): void => {
    this.perdido = false;
    this.tentativas = 0;
    if (!this.reconstruir()) {
      this.ativarFallback();
      return;
    }
    this.notificarContexto('restaurado');
  };

  private notificarContexto(estado: EstadoContextoGl): void {
    try {
      this.opcoes.aoPerdaContexto?.(estado);
    } catch {
      // o aviso é da interface; nunca impede a reconstrução do contexto
    }
  }

  private constructor(
    private readonly canvas: CanvasGl,
    private readonly contexto: ContextoGl,
    private readonly opcoes: OpcoesApresentadorGl,
    gl2: boolean,
  ) {
    this.rotulo = gl2 ? 'webgl2' : 'webgl1';
    this.limiteTentativas = opcoes.tentativasRestauro ?? TENTATIVAS_RESTAURO_PADRAO;
  }

  /** Rótulo do caminho efetivo: o do fallback quando ele assumiu (HUD/diagnóstico). */
  get descricao(): string {
    return this.fallback?.descricao ?? this.rotulo;
  }

  /** Monta o apresentador; `null` quando o programa/quad não puderam ser criados. */
  static criar(canvas: CanvasGl, contexto: ContextoGl, opcoes: OpcoesApresentadorGl): ApresentadorWebgl | null {
    if (contexto.isContextLost?.() === true) return null;
    const apresentador = new ApresentadorWebgl(canvas, contexto, opcoes, opcoes.gl2);
    if (!apresentador.inicializar()) {
      apresentador.liberar();
      return null;
    }
    canvas.addEventListener?.('webglcontextlost', apresentador.aoPerder);
    canvas.addEventListener?.('webglcontextrestored', apresentador.aoRestaurar);
    return apresentador;
  }

  desenhar(quadro: QuadroApresentavel): boolean {
    if (this.destruido) return false;
    if (this.fallback) return this.fallback.desenhar(quadro);
    if (!this.perdido && this.contexto.isContextLost?.() === true) {
      this.aoPerder({});
    }
    if (this.perdido) {
      // Sem evento `restored`, um `isContextLost() === false` também vale como restauração.
      const restaurado = this.contexto.isContextLost?.() === false;
      if (!restaurado || !this.reconstruir()) {
        this.tentativas += 1;
        if (this.tentativas >= this.limiteTentativas) {
          return this.ativarFallback()?.desenhar(quadro) ?? false;
        }
        return false;
      }
    }
    try {
      return this.desenharAgora(quadro);
    } catch {
      // Falha de GL no meio do quadro equivale a uma perda sem evento: não repete no próximo.
      this.perdido = true;
      this.programa = null;
      this.buffer = null;
      this.textura = null;
      this.notificarContexto('perdido');
      return false;
    }
  }

  redimensionar(largura: number, altura: number): void {
    if (!inteiroPositivo(largura) || !inteiroPositivo(altura)) return;
    if (this.canvas.width !== largura) this.canvas.width = largura;
    if (this.canvas.height !== altura) this.canvas.height = altura;
    this.fallback?.redimensionar(largura, altura);
  }

  destruir(): void {
    if (this.destruido) return;
    this.destruido = true;
    this.canvas.removeEventListener?.('webglcontextlost', this.aoPerder);
    this.canvas.removeEventListener?.('webglcontextrestored', this.aoRestaurar);
    this.liberar();
    this.fallback?.destruir();
    this.fallback = null;
  }

  private inicializar(): boolean {
    this.configurarEstado();
    if (!this.reconstruir()) return false;
    return true;
  }

  /** (Re)cria programa e buffer de quad. A textura nasce sob demanda, por resolução. */
  private reconstruir(): boolean {
    if (this.programa && this.buffer) return true;
    try {
      this.programa = criarPrograma(this.contexto);
      if (!this.programa) return false;
      this.contexto.useProgram(this.programa.programa);
      this.contexto.uniform1i(this.programa.uniforme, 0);
      const buffer = this.contexto.createBuffer();
      if (!buffer) {
        this.contexto.deleteProgram(this.programa.programa);
        this.programa = null;
        return false;
      }
      this.buffer = buffer;
      this.contexto.bindBuffer(this.contexto.ARRAY_BUFFER, buffer);
      this.contexto.bufferData(this.contexto.ARRAY_BUFFER, VERTICES_QUAD, this.contexto.STATIC_DRAW);
      this.configurarEstado();
      return true;
    } catch {
      return false;
    }
  }

  private configurarEstado(): void {
    const gl = this.contexto;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.activeTexture(gl.TEXTURE0);
  }

  private ativarFallback(): ApresentadorPrevia | null {
    this.perdido = true;
    if (this.fallbackTentado) return this.fallback;
    this.fallbackTentado = true;
    this.notificarContexto('fallback');
    try {
      this.fallback = this.opcoes.criarFallback?.() ?? null;
    } catch {
      this.fallback = null;
    }
    if (this.fallback && inteiroPositivo(this.canvas.width) && inteiroPositivo(this.canvas.height)) {
      this.fallback.redimensionar(this.canvas.width, this.canvas.height);
    }
    return this.fallback;
  }

  private desenharAgora(quadro: QuadroApresentavel): boolean {
    const { width, height, pixels } = quadro;
    if (!inteiroPositivo(width) || !inteiroPositivo(height)) return false;
    const bytes = width * height * 4;
    if (pixels.length < bytes) return false;
    const dados = this.dadosParaUpload(quadro);
    if (!dados) return false;
    // O palco tem buffer fixo (capacidades); só um canvas sem buffer adota a resolução do quadro.
    if (this.canvas.width <= 0 || this.canvas.height <= 0) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const textura = this.garantirTextura(width, height);
    if (!textura) return false;

    const gl = this.contexto;
    gl.useProgram(this.programa!.programa);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.programa!.atributo);
    gl.vertexAttribPointer(this.programa!.atributo, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textura);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, dados);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.perdido = false;
    this.tentativas = 0;
    return true;
  }

  /**
   * Bytes para o upload: o caminho nativo (RGBA/sRGB) entrega o próprio buffer, sem cópia; BGRA ou
   * linear passam pelo scratch reaproveitado com a EOTF exata de `prepararRgba`.
   */
  private dadosParaUpload(quadro: QuadroApresentavel): Uint8Array | Uint8ClampedArray | null {
    const bytes = quadro.width * quadro.height * 4;
    if (quadro.format === 'rgba8' && quadro.colorSpace === 'srgb') {
      return quadro.pixels.length === bytes ? quadro.pixels : quadro.pixels.subarray(0, bytes);
    }
    if (!this.scratch || this.scratch.length < bytes) this.scratch = new Uint8ClampedArray(bytes);
    if (!prepararRgba(quadro, this.scratch)) return null;
    return this.scratch;
  }

  private garantirTextura(largura: number, altura: number): HandleGl | null {
    if (this.textura && this.textura.largura === largura && this.textura.altura === altura) return this.textura.id;
    if (this.textura) {
      this.contexto.deleteTexture(this.textura.id);
      this.textura = null;
    }
    const id = this.contexto.createTexture();
    if (!id) return null;
    const gl = this.contexto;
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // RGBA8 no WebGL2 e RGBA no WebGL1: bytes sRGB passam direto, sem decode de `SRGB8_ALPHA8`.
    const formatoInterno = this.opcoes.gl2 ? (gl.RGBA8 ?? gl.RGBA) : gl.RGBA;
    gl.texImage2D(gl.TEXTURE_2D, 0, formatoInterno, largura, altura, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.textura = { id, largura, altura };
    return id;
  }

  private liberar(): void {
    const gl = this.contexto;
    try {
      if (this.textura) gl.deleteTexture(this.textura.id);
    } catch {
      // Contexto já perdido: o driver descarta os handles sozinho.
    }
    try {
      if (this.buffer) gl.deleteBuffer(this.buffer);
    } catch {
      // idem
    }
    try {
      if (this.programa) gl.deleteProgram(this.programa.programa);
    } catch {
      // idem
    }
    this.textura = null;
    this.buffer = null;
    this.programa = null;
  }
}
