/**
 * Apresentação do quadro de prévia no canvas (F1.14; `UI §5`, `ARQUITETURA-RUST §3.8`).
 *
 * Este módulo **só desenha**. Nada de passes de render, tone mapping de cena ou leitura de pixels:
 * recebe o `QuadroPrevia` compacto do canal (RGBA/BGRA) e faz upload no canvas 2D. O caminho
 * Canvas2D é o fallback garantido do WebKitGTK (sem WebGPU); a interface `ApresentadorPrevia`
 * permite plugar WebGL2/WebGPU sem tocar no canal nem na sessão.
 *
 * O buffer do canvas é o do quadro da prévia (1920×1080 em repouso, 960×540 durante a interação
 * na W33a). O CSS escala a exibição; o DPR não recria o canal.
 *
 * Tipos estruturais (`CanvasDesenho`/`ContextoDesenho2d`) deixam o teste rodar em `node` com um
 * dublê, sem jsdom e sem criar elemento real.
 */

/** Quadro mínimo que o apresentador conhece (o resto do cabeçalho HSPV é do canal). */
export interface QuadroApresentavel {
  frameId: number;
  width: number;
  height: number;
  stride: number;
  format: 'rgba8' | 'bgra8';
  colorSpace: 'srgb' | 'linear';
  pixels: Uint8Array;
}

/** Imagem com a forma de `ImageData` (o suficiente para `putImageData`). */
export interface ImagemDesenho {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface ContextoDesenho2d {
  createImageData?(largura: number, altura: number): ImagemDesenho;
  putImageData(imagem: ImagemDesenho, dx: number, dy: number): void;
}

export interface CanvasDesenho {
  width: number;
  height: number;
  getContext(tipo: '2d'): ContextoDesenho2d | null;
}

export interface ApresentadorPrevia {
  /** `true` só quando o quadro foi realmente desenhado (primeiro frame/TTF depende disto). */
  desenhar(quadro: QuadroApresentavel): boolean;
  /** Ajusta o buffer/estado interno; não recria canal nem contexto. */
  redimensionar(largura: number, altura: number): void;
  destruir(): void;
  /** Rótulo honesto do caminho efetivo (HUD/diagnóstico). */
  readonly descricao: string;
}

export interface OpcoesApresentadorCanvas {
  /** Fábrica de imagem injetável no teste; default usa `ctx.createImageData`. */
  criarImagem?: (largura: number, altura: number) => ImagemDesenho;
  /**
   * W33a: o palco adota o buffer do quadro (base ou meia resolução) para `putImageData` 1:1;
   * o CSS escala a exibição. Fora do palco o default segue o B6 (buffer explícito manda).
   */
  adotarResolucaoDoQuadro?: boolean;
}

const BITS_FF00FF00 = 0xff00ff00;

/** Converte `linear` → sRGB (o canvas 2D espera sRGB). Tabela calculada uma vez. */
let lutLinearParaSrgb: Uint8Array | null = null;

function tabelaSrgb(): Uint8Array {
  if (lutLinearParaSrgb) return lutLinearParaSrgb;
  const tabela = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) {
    const c = i / 255;
    const s = c <= 0.003_130_8 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    tabela[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
  }
  lutLinearParaSrgb = tabela;
  return tabela;
}

/**
 * Copia os pixels compactos para `destino`, trocando BGRA→RGBA e, quando necessário, linear→sRGB.
 * O caminho RGBA/sRGB usa `set` (uma cópia em bloco), que é o caso da prévia nativa.
 */
export function prepararRgba(quadro: QuadroApresentavel, destino: Uint8ClampedArray): boolean {
  const { width, height, pixels } = quadro;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return false;
  const bytes = width * height * 4;
  if (pixels.length < bytes || destino.length < bytes) return false;
  const linear = quadro.colorSpace === 'linear';

  if (quadro.format === 'rgba8' && !linear) {
    destino.set(pixels.subarray(0, bytes));
    return true;
  }

  if (quadro.format === 'bgra8' && !linear && pixels.byteOffset % 4 === 0 && pixels.byteLength % 4 === 0) {
    // Troca R/B com uma passada de 32 bits (sem alocar outro buffer).
    const origem32 = new Uint32Array(pixels.buffer, pixels.byteOffset, bytes / 4);
    const destino32 = new Uint32Array(destino.buffer, destino.byteOffset, bytes / 4);
    for (let i = 0; i < origem32.length; i += 1) {
      const p = origem32[i]!;
      destino32[i] = (p & BITS_FF00FF00) | ((p & 0x000000ff) << 16) | ((p & 0x00ff0000) >>> 16);
    }
    return true;
  }

  const tabela = linear ? tabelaSrgb() : null;
  for (let i = 0; i < bytes; i += 4) {
    const r = pixels[i]!;
    const g = pixels[i + 1]!;
    const b = pixels[i + 2]!;
    const a = pixels[i + 3]!;
    const rr = quadro.format === 'bgra8' ? b : r;
    const bb = quadro.format === 'bgra8' ? r : b;
    destino[i] = tabela ? tabela[rr]! : rr;
    destino[i + 1] = tabela ? tabela[g]! : g;
    destino[i + 2] = tabela ? tabela[bb]! : bb;
    destino[i + 3] = a;
  }
  return true;
}

/** Apresentador Canvas2D: uma `ImageData` reaproveitada por resolução, sem alocar por frame. */
export class ApresentadorCanvas2d implements ApresentadorPrevia {
  readonly descricao = 'canvas2d';
  private imagem: ImagemDesenho | null = null;
  /** Sem buffer próprio, o canvas adota a resolução do primeiro quadro (fora do palco). */
  private readonly adotaBufferDoQuadro: boolean;

  constructor(
    private readonly canvas: CanvasDesenho,
    private readonly contexto: ContextoDesenho2d,
    private readonly criarImagem?: (largura: number, altura: number) => ImagemDesenho,
    private readonly adotarResolucaoDoQuadro = false,
  ) {
    this.adotaBufferDoQuadro = canvas.width <= 0 || canvas.height <= 0;
  }

  desenhar(quadro: QuadroApresentavel): boolean {
    const imagem = this.garantirImagem(quadro.width, quadro.height);
    if (!imagem) return false;
    if (!prepararRgba(quadro, imagem.data)) return false;
    try {
      this.contexto.putImageData(imagem, 0, 0);
      return true;
    } catch {
      return false;
    }
  }

  redimensionar(largura: number, altura: number): void {
    if (!Number.isInteger(largura) || !Number.isInteger(altura) || largura <= 0 || altura <= 0) return;
    if (this.canvas.width !== largura) this.canvas.width = largura;
    if (this.canvas.height !== altura) this.canvas.height = altura;
    if (this.imagem && (this.imagem.width !== largura || this.imagem.height !== altura)) this.imagem = null;
  }

  destruir(): void {
    this.imagem = null;
  }

  private garantirImagem(largura: number, altura: number): ImagemDesenho | null {
    if (this.imagem && this.imagem.width === largura && this.imagem.height === altura) return this.imagem;
    // No palco (W33a) o buffer acompanha o quadro para o `putImageData` ser 1:1 e o CSS escalar;
    // fora dele o buffer explícito continua sendo o dono (B6). Só um canvas sem buffer inicial
    // adota a resolução do quadro.
    if (this.adotaBufferDoQuadro || this.adotarResolucaoDoQuadro) {
      if (this.canvas.width !== largura) this.canvas.width = largura;
      if (this.canvas.height !== altura) this.canvas.height = altura;
    }
    let imagem: ImagemDesenho | null = null;
    try {
      if (this.criarImagem) imagem = this.criarImagem(largura, altura);
      else if (typeof this.contexto.createImageData === 'function') imagem = this.contexto.createImageData(largura, altura);
      else imagem = { width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) };
    } catch {
      imagem = null;
    }
    if (!imagem || imagem.data.length < largura * altura * 4) return null;
    this.imagem = imagem;
    return imagem;
  }
}

/** Cria o apresentador padrão; `null` = canvas sem contexto 2D (backend indisponível anunciado). */
export function criarApresentadorCanvas2d(
  canvas: CanvasDesenho,
  opcoes: OpcoesApresentadorCanvas = {},
): ApresentadorPrevia | null {
  let contexto: ContextoDesenho2d | null = null;
  try {
    contexto = canvas.getContext('2d');
  } catch {
    contexto = null;
  }
  if (!contexto) return null;
  return new ApresentadorCanvas2d(canvas, contexto, opcoes.criarImagem, opcoes.adotarResolucaoDoQuadro === true);
}
