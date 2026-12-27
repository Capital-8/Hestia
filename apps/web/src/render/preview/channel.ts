/**
 * Canal de prévia do desktop no webview (F1.9; `ARQUITETURA-RUST §3.8`, `PROTOCOLO §2.1`).
 *
 * Dois caminhos, uma API só:
 * - **shm** (produção): o sidecar publica no ring de 3 slots; aqui se lê o slot pelo comando
 *   `render_preview_frame` (bytes crus, sem base64/JSON), valida o cabeçalho `HSPV` e só entrega
 *   quando o `frameId` muda (*latest-wins*).
 * - **ws** (fallback): quadros binários `kind=2` chegam pelo WebSocket de controle; o parsing é o
 *   mesmo cabeçalho de 32 bytes do protocolo + pixels compactos (`§6.5`).
 *
 * Nada de pixel de cena/still passa por aqui: o canal só conhece frames de prévia. E nada de
 * `data:image` — o `aoQuadro` recebe pixels crus para o upload no canvas (F1.14).
 *
 * Os gatilhos de queda para `ws` são os de `§3.5` #8: segmento inválido (magic/versão/`stride`),
 * primeiro frame que não chega em 2 s e ≥3 frames rasgados em 5 s. A queda é anunciada em
 * `aoMudancaCanal` e o motivo fica em `stats().previewFallback`.
 */

import { MEDICAO_ATIVA } from '../medicao/flag.ts';
import { anexarMedida, type TemposMotor } from '../medicao/fio.ts';
import { geometriaDoPayload } from './resolucao.ts';

/** Canal escolhido/negociado (`PROTOCOLO §2.1`). */
export type CanalPrevia = 'shm' | 'ws' | 'none';

/** `magic` do slot de memória compartilhada (`ARQUITETURA-RUST §3.8`). */
export const HSPV_MAGIC = 'HSPV';
export const HSPV_VERSION = 1;
/** Cabeçalho do slot: 256 bytes, o mesmo do Rust (`preview/header.rs`). */
export const HSPV_HEADER_BYTES = 256;
/** `stride` múltiplo de 256 (`copyBufferToTexture` exige `bytesPerRow` alinhado). */
export const HSPV_STRIDE_ALIGN = 256;
export const HSPV_MAX_WIDTH = 1920;
export const HSPV_MAX_HEIGHT = 1080;
export const HSPV_SLOTS = 3;

/** Cabeçalho do quadro binário do protocolo (`PROTOCOLO §1.4`). */
export const WS_HEADER_BYTES = 32;
export const WS_MAGIC = 'HSR1';
export const WS_KIND_PREVIEW = 2;
/** Teto de quadro binário do perfil 1.2. */
export const WS_MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** Primeiro frame em 2 s, senão `ws` (`§3.5` #8). */
export const PRIMEIRO_FRAME_MS = 2_000;
/** ≥3 frames rasgados em 5 s, senão `ws` (`§3.5` #8). */
export const RASGADOS_LIMITE = 3;
export const RASGADOS_JANELA_MS = 5_000;
/** Consulta do ring no ritmo de um `requestAnimationFrame` (~11 ms de folga). */
export const INTERVALO_PADRAO_MS = 16;

/** Cabeçalho `HSPV` decodificado. `timestampNs` é o relógio do sidecar (`SystemTime`). */
export interface CabecalhoPrevia {
  frameId: number;
  timestampNs: number;
  width: number;
  height: number;
  stride: number;
  format: 'rgba8' | 'bgra8';
  colorSpace: 'srgb' | 'linear';
  flags: number;
  writeSeq: number;
}

/** Frame entregue ao consumidor: pixels compactos (`width × 4 × height`), sem padding. */
export interface QuadroPrevia extends CabecalhoPrevia {
  pixels: Uint8Array;
  /**
   * Geração da fonte (conexão/processo do sidecar). O contador de `frameId` reinicia em 0 a cada
   * processo (`preview/shm.rs`); quando o canal detecta essa queda ele abre uma geração nova para
   * que o consumidor não confunda "recomeçou" com "frame velho" (A2). Ausente = 0 (consumidor
   * externo/web, que não tem esse contador).
   */
  geracao?: number;
  /** Revisão de câmera desenhada neste quadro (`ws`); só lida no app de teste (medição). */
  cameraRev?: number;
  /** Durações medidas pelo motor (medição de atraso). */
  motor?: TemposMotor;
}

/** `stride = ceil(width × 4 / 256) × 256`: o mesmo cálculo do Rust. */
export function strideDe(largura: number): number {
  return Math.ceil((largura * 4) / HSPV_STRIDE_ALIGN) * HSPV_STRIDE_ALIGN;
}

/** Nome do segmento no padrão de `§3.8` (o app gera o nonce de 128 bits). */
export function nomeSegmentoPrevia(pid: number, nonce: string): string {
  return `hestia-render-preview-${pid}-${nonce}`;
}

/** Nonce de 128 bits em hex minúsculo (32 caracteres), como o `host::shm_name_valido` exige. */
export function nonceDe128Bits(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function u16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

/** `u64` → `number`: `frameId` cabe em `2^53`; o `timestampNs` perde ~256 ns (não é usado para latência). */
function u64(bytes: Uint8Array, offset: number): number {
  return u32(bytes, offset) + u32(bytes, offset + 4) * 0x1_0000_0000;
}

function magicEm(bytes: Uint8Array, offset: number, texto: string): boolean {
  if (bytes.length < offset + texto.length) return false;
  for (let i = 0; i < texto.length; i += 1) {
    if (bytes[offset + i] !== texto.charCodeAt(i)) return false;
  }
  return true;
}

/** Decodifica e valida o cabeçalho `HSPV` de um slot (ou de um frame do fallback WS). */
export function lerCabecalho(bytes: Uint8Array, deslocamento = 0): CabecalhoPrevia | null {
  if (bytes.length < deslocamento + HSPV_HEADER_BYTES) return null;
  if (!magicEm(bytes, deslocamento, HSPV_MAGIC)) return null;
  if (bytes[deslocamento + 4] !== HSPV_VERSION) return null;
  const format = bytes[deslocamento + 5] ?? 0xff;
  const colorSpace = bytes[deslocamento + 6] ?? 0xff;
  const width = u32(bytes, deslocamento + 8);
  const height = u32(bytes, deslocamento + 12);
  const stride = u32(bytes, deslocamento + 16);
  if (format > 1 || colorSpace > 1) return null;
  if (width === 0 || height === 0 || width > HSPV_MAX_WIDTH || height > HSPV_MAX_HEIGHT) return null;
  if (stride !== strideDe(width)) return null;
  return {
    frameId: u64(bytes, deslocamento + 24),
    timestampNs: u64(bytes, deslocamento + 32),
    width,
    height,
    stride,
    format: format === 0 ? 'rgba8' : 'bgra8',
    colorSpace: colorSpace === 0 ? 'srgb' : 'linear',
    flags: u16(bytes, deslocamento + 40),
    writeSeq: u32(bytes, deslocamento + 20),
  };
}

/**
 * Lê um slot `HSPV` completo devolvido por `render_preview_frame`.
 *
 * `null` = cabeçalho inválido (queda para `ws`). `writeSeq` ímpar = o escritor estava no meio da
 * publicação: o chamador trata como frame rasgado e descarta (não entrega pixels misturados).
 */
export function lerSlot(bytes: Uint8Array): { quadro: QuadroPrevia; rasgado: boolean } | null {
  const cabecalho = lerCabecalho(bytes);
  if (!cabecalho) return null;
  const linha = cabecalho.width * 4;
  const compacto = HSPV_HEADER_BYTES + linha * cabecalho.height;
  // `render_preview_frame` devolve os pixels compactos linha a linha (`preview/shm.rs`), não o slot
  // com padding de `stride`. Aceitar as duas formas evita `shm_invalid` fora de 1920 (M3).
  if (bytes.length < compacto) return null;
  const comPadding = HSPV_HEADER_BYTES + cabecalho.stride * cabecalho.height;
  const rasgado = (cabecalho.writeSeq & 1) === 1;
  let pixels: Uint8Array;
  if (cabecalho.stride !== linha && bytes.length >= comPadding) {
    // Slot realmente com padding: remove as sobras de cada linha para entregar compacto.
    pixels = new Uint8Array(linha * cabecalho.height);
    for (let y = 0; y < cabecalho.height; y += 1) {
      const inicio = HSPV_HEADER_BYTES + y * cabecalho.stride;
      pixels.set(bytes.subarray(inicio, inicio + linha), y * linha);
    }
  } else {
    pixels = bytes.subarray(HSPV_HEADER_BYTES, compacto);
  }
  return { quadro: { ...cabecalho, pixels }, rasgado };
}

/**
 * Lê um quadro binário do fallback (`kind=2`): 32 bytes de protocolo + pixels compactos.
 *
 * A geometria base vem do `hello`/sessão (o quadro de fallback não carrega `width`/`height`;
 * `§6.5`), mas o `payloadLen` identifica a escala efetiva da W33a (1,0 ou 0,5 por eixo) sem mudar
 * o fio. Só aceita um chunk; o canal remonta os demais (`PROTOCOLO §1.4`).
 */
export function lerQuadroWs(bytes: Uint8Array, largura: number, altura: number): QuadroPrevia | null {
  const cabecalho = lerCabecalhoWs(bytes);
  if (!cabecalho || cabecalho.chunkCount !== 1 || cabecalho.chunkIndex !== 0) return null;
  if (cabecalho.payloadLen > WS_MAX_FRAME_BYTES) return null;
  const geometria = geometriaDoPayload(cabecalho.payloadLen, { largura, altura });
  if (!geometria) return null;
  const pixels = bytes.subarray(WS_HEADER_BYTES, WS_HEADER_BYTES + cabecalho.payloadLen);
  const quadro: QuadroPrevia = {
    frameId: cabecalho.frameId,
    timestampNs: 0,
    width: geometria.largura,
    height: geometria.altura,
    stride: geometria.largura * 4,
    format: 'rgba8',
    colorSpace: 'srgb',
    flags: cabecalho.flags,
    writeSeq: 0,
    pixels,
  };
  if (MEDICAO_ATIVA) anexarMedida(quadro, bytes, WS_HEADER_BYTES + cabecalho.payloadLen);
  return quadro;
}

interface CabecalhoWs {
  frameId: number;
  chunkIndex: number;
  chunkCount: number;
  payloadLen: number;
  flags: number;
}

/** Valida o cabeçalho binário (magic/versão/kind/chunks) antes de qualquer alocação. */
export function lerCabecalhoWs(bytes: Uint8Array): CabecalhoWs | null {
  if (bytes.length < WS_HEADER_BYTES) return null;
  if (!magicEm(bytes, 0, WS_MAGIC)) return null;
  if (bytes[4] !== 1 || bytes[5] !== WS_KIND_PREVIEW) return null;
  const chunkIndex = u32(bytes, 16);
  const chunkCount = u32(bytes, 20);
  const payloadLen = u32(bytes, 24);
  if (chunkCount === 0 || chunkIndex >= chunkCount) return null;
  if (payloadLen > WS_MAX_FRAME_BYTES) return null;
  if (bytes.length < WS_HEADER_BYTES + payloadLen) return null;
  return { frameId: u32(bytes, 12), chunkIndex, chunkCount, payloadLen, flags: u16(bytes, 6) };
}

/** Contadores do canal (o `preview_tearing` e o `ws_preview_bytes` do aceite da F1.9). */
export interface StatsCanal {
  canal: CanalPrevia;
  frames: number;
  descartados: number;
  previewTearing: number;
  wsPreviewBytes: number;
  previewFallback: string | null;
  ultimoFrameId: number;
  /** Geração da fonte: sobe quando o `frameId` regride ou por `reiniciarGeracao()`. */
  geracao: number;
}

export interface OpcoesCanal {
  canal: CanalPrevia;
  /** Nome do segmento criado pelo app (`HESTIA_PREVIEW_SHM`); obrigatório no canal `shm`. */
  nomeShm?: string | null;
  /** `render_preview_frame` da porta Tauri (bytes crus). Sem ele, o canal `shm` cai para `ws`. */
  quadroPrevia?: (nome: string) => Promise<Uint8Array | null>;
  /** Consumidor: upload/desenho no canvas (F1.14). Recebe pixels crus, nunca JSON. */
  aoQuadro: (quadro: QuadroPrevia) => void;
  /** Avisa a UI/sessão quando o canal muda (queda anunciada, `§3.5` #8). */
  aoMudancaCanal?: (canal: CanalPrevia, motivo: string | null) => void;
  /** Relógio injetável (testes). */
  agora?: () => number;
  agendar?: (fn: () => void, ms: number) => number;
  cancelar?: (id: number) => void;
  intervaloMs?: number;
  primeiroFrameMs?: number;
  /** Geometria da prévia para o parsing do fallback (`§6.5` não carrega dimensões). */
  largura?: number;
  altura?: number;
}

type Agendador = {
  agendar: (fn: () => void, ms: number) => number;
  cancelar: (id: number) => void;
};

function agendadorPadrao(): Agendador {
  const tempos = globalThis as { setTimeout?: (fn: () => void, ms: number) => number; clearTimeout?: (id: number) => void };
  if (typeof tempos.setTimeout !== 'function' || typeof tempos.clearTimeout !== 'function') {
    throw new Error('sem setTimeout: o canal de prévia precisa de um agendador injetado');
  }
  return {
    agendar: (fn, ms) => tempos.setTimeout!(fn, ms),
    cancelar: (id) => tempos.clearTimeout!(id),
  };
}

/** Canal de prévia do webview: consome `shm` (polling) ou `ws` (push binário). */
export class CanalPreviaWebview {
  private readonly opcoes: Required<Pick<OpcoesCanal, 'intervaloMs' | 'primeiroFrameMs' | 'largura' | 'altura'>> & OpcoesCanal;
  private readonly agenda: Agendador;
  private readonly agora: () => number;
  private canalAtual: CanalPrevia;
  private fallback: string | null = null;
  private ativo = false;
  private timer: number | null = null;
  private emVoo: Promise<void> | null = null;
  private frames = 0;
  private descartados = 0;
  private rasgados = 0;
  private rasgadosRecentes: number[] = [];
  private wsBytes = 0;
  /** Último `frameId` entregue; `-1` = nenhum (aceita o primeiro frame, inclusive id 0). */
  private ultimoFrameId = -1;
  private geracao = 0;
  private wsParcial: { frameId: number; chunkCount: number; proximo: number; partes: Uint8Array[]; total: number } | null = null;
  private primeiroFrameEm: number | null = null;
  private inicioMs = 0;

  constructor(opcoes: OpcoesCanal) {
    // Defaults explícitos depois do spread: `undefined` do chamador não vira `setTimeout(…, 0)`.
    this.opcoes = {
      ...opcoes,
      intervaloMs: opcoes.intervaloMs ?? INTERVALO_PADRAO_MS,
      primeiroFrameMs: opcoes.primeiroFrameMs ?? PRIMEIRO_FRAME_MS,
      largura: opcoes.largura ?? HSPV_MAX_WIDTH,
      altura: opcoes.altura ?? HSPV_MAX_HEIGHT,
    };
    this.agenda = opcoes.agendar && opcoes.cancelar ? { agendar: opcoes.agendar, cancelar: opcoes.cancelar } : agendadorPadrao();
    this.agora = opcoes.agora ?? (() => Date.now());
    this.canalAtual = opcoes.canal;
  }

  /** Inicia o polling do shm (no `ws`/`none` é no-op). */
  iniciar(): void {
    if (this.ativo) return;
    this.ativo = true;
    this.inicioMs = this.agora();
    if (this.canalAtual === 'shm' && (!this.opcoes.quadroPrevia || !this.opcoes.nomeShm)) {
      this.cairParaWs('shm_indisponivel');
      return;
    }
    this.reagendar(0);
  }

  /** Para o polling e cancela o timer pendente. */
  parar(): void {
    this.ativo = false;
    if (this.timer !== null) {
      this.agenda.cancelar(this.timer);
      this.timer = null;
    }
  }

  /** Quadro binário recebido pelo WebSocket de controle (fallback). */
  aoBinarioWs(bytes: Uint8Array): void {
    if (this.canalAtual === 'shm') {
      // `F1-S3`: no canal shm não pode haver pixel de prévia no WebSocket; conta a violação e ignora.
      this.wsBytes += bytes.length;
      return;
    }
    if (this.canalAtual !== 'ws') return;
    this.wsBytes += bytes.length;
    const quadro = this.montarQuadroWs(bytes);
    if (quadro === undefined) return; // chunk intermediário: aguarda o resto do blob
    if (!quadro) {
      this.descartados += 1;
      return;
    }
    this.entregar(quadro);
  }

  /**
   * Abre uma geração nova da fonte (reconexão do supervisor/sidecar). O próximo frame é aceito
   * mesmo com `frameId` menor; o consumidor vê `quadro.geracao` mudar.
   */
  reiniciarGeracao(): void {
    this.geracao += 1;
    this.ultimoFrameId = -1;
    this.wsParcial = null;
  }

  canal(): CanalPrevia {
    return this.canalAtual;
  }

  stats(): StatsCanal {
    return {
      canal: this.canalAtual,
      frames: this.frames,
      descartados: this.descartados,
      previewTearing: this.rasgados,
      wsPreviewBytes: this.wsBytes,
      previewFallback: this.fallback,
      ultimoFrameId: this.ultimoFrameId,
      geracao: this.geracao,
    };
  }

  /** Só para testes: resolve quando a consulta em voo termina. */
  quandoOcioso(): Promise<void> {
    return this.emVoo ?? Promise.resolve();
  }

  private reagendar(ms: number): void {
    if (!this.ativo) return;
    this.timer = this.agenda.agendar(() => {
      this.timer = null;
      this.tick();
    }, ms);
  }

  private tick(): void {
    if (!this.ativo) return;
    if (this.canalAtual !== 'shm') return;
    if (this.emVoo) return;
    this.emVoo = this.buscar().finally(() => {
      this.emVoo = null;
      this.reagendar(this.opcoes.intervaloMs);
    });
  }

  private async buscar(): Promise<void> {
    const nome = this.opcoes.nomeShm;
    const quadroPrevia = this.opcoes.quadroPrevia;
    if (!nome || !quadroPrevia) return;
    let bytes: Uint8Array | null;
    try {
      bytes = await quadroPrevia(nome);
    } catch {
      this.verificarPrazoPrimeiroFrame();
      return;
    }
    if (!this.ativo) return;
    // `null`/vazio = fonte sem frame novo (o comando da F1.8 devolve erro quando a fonte retorna
    // `None`; este caminho cobre as duas formas). Não é segmento inválido.
    if (!bytes || bytes.length === 0) {
      this.verificarPrazoPrimeiroFrame();
      return;
    }
    const lido = lerSlot(bytes);
    if (!lido) {
      // Header/tamanho divergente: `shm_invalid` ⇒ `ws` (`§3.5` #8), sem tentar "consertar".
      this.cairParaWs('shm_invalid');
      return;
    }
    if (lido.rasgado) {
      this.registrarRasgo();
      return;
    }
    if (this.primeiroFrameEm === null) this.primeiroFrameEm = this.agora();
    this.entregar(lido.quadro);
  }

  private verificarPrazoPrimeiroFrame(): void {
    if (this.primeiroFrameEm !== null) return;
    if (this.agora() - this.inicioMs < this.opcoes.primeiroFrameMs) return;
    this.cairParaWs('shm_sem_primeiro_frame');
  }

  private registrarRasgo(): void {
    const agora = this.agora();
    this.rasgados += 1;
    this.rasgadosRecentes.push(agora);
    this.rasgadosRecentes = this.rasgadosRecentes.filter((instante) => agora - instante <= RASGADOS_JANELA_MS);
    if (this.rasgadosRecentes.length >= RASGADOS_LIMITE) {
      this.cairParaWs('shm_rasgado');
    }
  }

  /**
   * Monta o quadro do fallback, remontando chunks de `PROTOCOLO §1.4` quando `chunkCount > 1`.
   * `undefined` = chunk parcial (não é descarte); `null` = mensagem inválida.
   */
  private montarQuadroWs(bytes: Uint8Array): QuadroPrevia | null | undefined {
    const cabecalho = lerCabecalhoWs(bytes);
    if (!cabecalho) {
      this.wsParcial = null;
      return null;
    }
    if (cabecalho.chunkCount === 1) {
      this.wsParcial = null;
      return lerQuadroWs(bytes, this.opcoes.largura, this.opcoes.altura);
    }
    if (cabecalho.chunkIndex === 0) {
      this.wsParcial = {
        frameId: cabecalho.frameId,
        chunkCount: cabecalho.chunkCount,
        proximo: 0,
        partes: [],
        total: 0,
      };
    }
    const parcial = this.wsParcial;
    if (
      !parcial ||
      parcial.frameId !== cabecalho.frameId ||
      parcial.chunkCount !== cabecalho.chunkCount ||
      parcial.proximo !== cabecalho.chunkIndex
    ) {
      // Fora de ordem/outro blob: descarta o parcial (o próximo chunk 0 recomeça).
      this.wsParcial = null;
      return null;
    }
    const inicio = WS_HEADER_BYTES;
    parcial.partes.push(bytes.subarray(inicio, inicio + cabecalho.payloadLen));
    parcial.total += cabecalho.payloadLen;
    parcial.proximo += 1;
    if (parcial.proximo < parcial.chunkCount) return undefined;

    this.wsParcial = null;
    if (parcial.total > WS_MAX_FRAME_BYTES) return null;
    const geometria = geometriaDoPayload(parcial.total, { largura: this.opcoes.largura, altura: this.opcoes.altura });
    if (!geometria) return null;
    const pixels = new Uint8Array(parcial.total);
    let deslocamento = 0;
    for (const parte of parcial.partes) {
      pixels.set(parte, deslocamento);
      deslocamento += parte.length;
    }
    return {
      frameId: parcial.frameId,
      timestampNs: 0,
      width: geometria.largura,
      height: geometria.altura,
      stride: geometria.largura * 4,
      format: 'rgba8',
      colorSpace: 'srgb',
      flags: cabecalho.flags,
      writeSeq: 0,
      pixels,
    };
  }

  private entregar(quadro: QuadroPrevia): void {
    if (this.ultimoFrameId >= 0 && quadro.frameId < this.ultimoFrameId) {
      // O contador da fonte voltou (sidecar reiniciou/reconectou): geração nova, não frame velho.
      this.reiniciarGeracao();
    }
    if (quadro.frameId <= this.ultimoFrameId) {
      // *Latest-wins*: frame velho não volta para o canvas.
      this.descartados += 1;
      return;
    }
    this.ultimoFrameId = quadro.frameId;
    quadro.geracao = this.geracao;
    this.frames += 1;
    this.opcoes.aoQuadro(quadro);
  }

  private cairParaWs(motivo: string): void {
    if (this.canalAtual === 'ws') return;
    this.canalAtual = 'ws';
    this.fallback = motivo;
    // A fonte do WS tem contador próprio (u32) e pode começar abaixo do shm.
    this.reiniciarGeracao();
    this.parar();
    this.opcoes.aoMudancaCanal?.('ws', motivo);
  }
}
