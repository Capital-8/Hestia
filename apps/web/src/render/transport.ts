/**
 * Transporte WebSocket do renderizador nativo (F1.8; `ARQUITETURA-RUST §3.4/§3.5` e `PROTOCOLO §2`).
 *
 * Uma conexão por vez, uma tentativa por chamada de `conectar`: quem decide reconectar (1, 2, 4, 8,
 * 15 s) é o supervisor. O plugin é o servidor e fala primeiro (`hello`); aqui se confere o `hello`,
 * calcula-se a prova HMAC-SHA256 do host e espera-se o `auth.ok` com a prova do plugin.
 *
 * O token **não** entra aqui: `assinar` é injetado pelo supervisor, que o obtém do comando Tauri e
 * o mantém fora de `localStorage`, de `argv` e de log. O nonce do host é de 16 bytes aleatórios
 * (base64), o mesmo formato do lado Rust (`auth::novo_nonce`).
 */

/** Canal de prévia confirmado/negociado no `hello` (`PROTOCOLO §2.1`). */
export type CanalPrevia = 'shm' | 'ws' | 'none';

/** Resumo do `hello` que interessa ao supervisor e à UI. */
export interface HelloResumo {
  protocolo: string;
  contrato: string | null;
  previa: CanalPrevia;
  nonce: string;
  versaoBackend: string | null;
  /** `hello.render.features` (F1.13/F1.14); vazio quando o backend não anuncia. */
  features?: string[];
  /** Buffer real da prévia: `shm.preview.max*` ou 1920×1080 da v1. */
  largura?: number;
  altura?: number;
  /** `true`/`false` só quando o bloco web do `hello` informar; `null` no desktop. */
  webgpu?: boolean | null;
}

/** Prova HMAC: `rotulo` é `hestia-host` (nós) ou `hestia-plugin` (o sidecar). */
export type Assinador = (rotulo: 'hestia-host' | 'hestia-plugin', noncePlugin: string, nonceHost: string) => Promise<string>;

/** O mínimo de `WebSocket` que o transporte usa (permite um dublê nos testes). */
export interface SocketLike {
  readonly readyState: number;
  /** `arraybuffer` garante que quadros binários de prévia cheguem como `ArrayBuffer` (F1.9). */
  binaryType?: string;
  addEventListener(tipo: string, ouvinte: (evento: never) => void): void;
  removeEventListener?(tipo: string, ouvinte: (evento: never) => void): void;
  send(dados: string | ArrayBufferLike | ArrayBufferView): void;
  close(codigo?: number, motivo?: string): void;
}

export interface Fechamento {
  codigo: number;
  motivo: string;
  /** `true` quando o fechamento foi pedido por nós (`bye`/`fechar`), não uma queda. */
  limpo: boolean;
}

export interface OpcoesConexao {
  /** `ws://127.0.0.1:<porta>` anunciado no `ready`. */
  url: string;
  assinar: Assinador;
  criarSocket?: (url: string) => SocketLike;
  /** Tempo total do handshake (`hello` + `auth.ok`). */
  timeoutHandshakeMs?: number;
  /**
   * Só desenvolvimento: aceita `hello` sem bloco `auth` (sidecar com `--no-require-token`).
   * O padrão é falhar fechado, como `require_token: true` no sidecar.
   */
  permitirSemToken?: boolean;
  aoMensagem?: (mensagem: Record<string, unknown>) => void;
  /**
   * Quadro binário do sidecar (prévia de fallback, `kind=2`). Só chega aqui no canal `ws`
   * (`F1.9`); o consumidor decide o que fazer com os bytes, sem JSON no meio.
   */
  aoBinario?: (bytes: Uint8Array) => void;
  aoFechar?: (fechamento: Fechamento) => void;
}

export interface Transporte {
  readonly hello: HelloResumo;
  readonly aberto: boolean;
  enviar(mensagem: Record<string, unknown>): void;
  enviarBinario?(dados: Uint8Array): void;
  /** `bye` do protocolo e fecha o socket; o supervisor chama isto ao fechar a view. */
  bye(motivo?: string): void;
  fechar(): void;
}

/** Falha de transporte com código estável para a UI (nunca inclui o token). */
export class ErroTransporte extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroTransporte';
  }
}

const ABERTO = 1;
const TIMEOUT_PADRAO_MS = 5_000;

function textoDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null;
}

function numeroPositivo(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : null;
}

function canal(valor: unknown): CanalPrevia {
  return valor === 'shm' || valor === 'ws' || valor === 'none' ? valor : 'none';
}

/** Base64 padrão (com `=`) — o mesmo `STANDARD` do lado Rust. */
export function base64DeBytes(bytes: Uint8Array): string {
  let binario = '';
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario);
}

/** Nonce de 16 bytes aleatórios em base64: o `nonce` que o host envia no `auth`. */
export function gerarNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return base64DeBytes(bytes);
}

/** HMAC-SHA256 com WebCrypto, no formato `base64(HMAC(token, "rotulo|noncePlugin|nonceHost"))`. */
export async function assinadorWebCrypto(token: string): Promise<Assinador> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new ErroTransporte('sem_webcrypto', 'esta webview não expõe crypto.subtle para a prova HMAC');
  const chave = await subtle.importKey('raw', new TextEncoder().encode(token.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (rotulo, noncePlugin, nonceHost) => {
    const dados = new TextEncoder().encode(`${rotulo}|${noncePlugin}|${nonceHost}`);
    const assinatura = await subtle.sign('HMAC', chave, dados);
    return base64DeBytes(new Uint8Array(assinatura));
  };
}

/**
 * Comparação de provas sem curto-circuito por conteúdo (o comprimento ainda é público, como no
 * `base64` do protocolo). Espelha o `auth::confere` do Rust: a prova do plugin não pode vazar
 * informação por tempo de resposta.
 */
export function comparacaoTempoConstante(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  let diferenca = bytesA.length ^ bytesB.length;
  const tamanho = Math.max(bytesA.length, bytesB.length);
  for (let i = 0; i < tamanho; i += 1) {
    diferenca |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diferenca === 0;
}

function erroDoSidecar(mensagem: Record<string, unknown>): ErroTransporte {
  const erro = objeto(mensagem.error);
  const codigo = typeof erro?.code === 'string' ? erro.code : 'erro_do_sidecar';
  const detalhe = typeof erro?.message === 'string' ? erro.message : 'o sidecar recusou o handshake';
  return new ErroTransporte(codigo, detalhe);
}

/**
 * Abre o socket e executa `hello → auth → auth.ok`. Resolve com o transporte já autenticado.
 *
 * O `hello` **precisa** trazer `auth.nonce` e o `auth.ok` **precisa** trazer a prova
 * `hestia-plugin` (HMAC do token); sem isso a conexão falha fechada. A única exceção é
 * `permitirSemToken: true`, explícito para desenvolvimento com `--no-require-token`.
 */
export function conectar(opcoes: OpcoesConexao): Promise<Transporte> {
  const criar = opcoes.criarSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const limiteMs = opcoes.timeoutHandshakeMs ?? TIMEOUT_PADRAO_MS;

  return new Promise<Transporte>((resolve, reject) => {
    let socket: SocketLike;
    try {
      socket = criar(opcoes.url);
      if (socket && 'binaryType' in socket) socket.binaryType = 'arraybuffer';
    } catch (erro) {
      reject(new ErroTransporte('sem_socket', `não foi possível abrir ${opcoes.url}: ${textoDe(erro)}`));
      return;
    }

    let concluido = false;
    let fechado = false;
    let encerrando = false;
    /** `true` quando a promessa foi rejeitada pelo handshake: o `close` seguinte não é uma queda nova. */
    let falhaNoHandshake = false;
    let estagio: 'abrindo' | 'hello' | 'auth' | 'pronto' = 'abrindo';
    let hello: HelloResumo | null = null;
    let noncePlugin = '';
    let nonceHost = '';

    const fecharSocket = (codigo: number, motivo: string): void => {
      try {
        socket.close(codigo, motivo);
      } catch {
        // Socket já fechado: nada a fazer.
      }
    };

    const limparPrazo = (): void => clearTimeout(prazo);

    const falhar = (erro: ErroTransporte): void => {
      if (concluido) return;
      concluido = true;
      falhaNoHandshake = true;
      limparPrazo();
      fecharSocket(1002, 'handshake');
      reject(erro);
    };

    const enviarBruto = (mensagem: Record<string, unknown>): void => {
      try {
        socket.send(JSON.stringify(mensagem));
      } catch (erro) {
        const err = new ErroTransporte('envio_falhou', `não foi possível enviar ao sidecar: ${textoDe(erro)}`);
        falhar(err);
        if (concluido) throw err;
      }
    };

    const enviarBrutoBinario = (dados: Uint8Array): void => {
      try {
        socket.send(dados);
      } catch (erro) {
        throw new ErroTransporte('envio_falhou', `não foi possível enviar blob ao sidecar: ${textoDe(erro)}`);
      }
    };

    const transporte = (): Transporte => {
      if (!hello) throw new ErroTransporte('hello_ausente', 'transporte criado sem hello');
      return {
        hello,
        get aberto() {
          return !fechado && socket.readyState === ABERTO;
        },
        enviar(mensagem: Record<string, unknown>) {
          if (fechado) throw new ErroTransporte('fechado', 'o transporte já foi fechado');
          enviarBruto(mensagem);
        },
        enviarBinario(dados: Uint8Array) {
          if (fechado) throw new ErroTransporte('fechado', 'o transporte já foi fechado');
          enviarBrutoBinario(dados);
        },
        bye(motivo?: string) {
          encerrando = true;
          if (fechado) return;
          enviarBruto({ t: 'bye', reason: motivo ?? 'host_closed' });
          fecharSocket(1000, 'bye');
        },
        fechar() {
          encerrando = true;
          fecharSocket(1000, 'host_closed');
        },
      };
    };

    const finalizar = (): void => {
      if (concluido) return;
      concluido = true;
      limparPrazo();
      resolve(transporte());
    };

    const prazo = setTimeout(() => {
      falhar(new ErroTransporte('tempo_esgotado', `o sidecar não completou o handshake em ${limiteMs} ms`));
    }, limiteMs);

    const aoMensagemSocket = (evento: { data: unknown }): void => {
      const bruto = evento.data;
      // Prévia de fallback (F1.9): binário puro, sem `data:image` e sem JSON (`PROTOCOLO §1.1`).
      if (bruto instanceof ArrayBuffer || ArrayBuffer.isView(bruto)) {
        const bytes = bruto instanceof ArrayBuffer ? new Uint8Array(bruto) : new Uint8Array(bruto.buffer, bruto.byteOffset, bruto.byteLength);
        opcoes.aoBinario?.(bytes);
        return;
      }
      if (typeof bruto !== 'string') return;
      let mensagem: Record<string, unknown>;
      try {
        const valor: unknown = JSON.parse(bruto);
        const obj = objeto(valor);
        if (!obj) return;
        mensagem = obj;
      } catch {
        falhar(new ErroTransporte('json_invalido', 'o sidecar enviou uma mensagem que não é JSON'));
        return;
      }

      // Heartbeat pode chegar no handshake ou durante a sessão (`PROTOCOLO §7`): responde sempre.
      if (mensagem.t === 'ping') {
        enviarBruto({ t: 'pong', n: mensagem.n });
        if (estagio !== 'pronto') return;
      }

      // Toda mensagem numerada do sidecar (hello, job.*, resync, error) precisa de ack; sem isso
      // o `ack_timeout` mata a conexão em 5 s antes de a sessão chegar ao primeiro frame.
      if (typeof mensagem.seq === 'number' && mensagem.t !== 'ack' && mensagem.t !== 'pong') {
        enviarBruto({ t: 'ack', ack: mensagem.seq });
      }

      if (estagio === 'pronto') {
        opcoes.aoMensagem?.(mensagem);
        return;
      }

      if (mensagem.t === 'ack' || mensagem.t === 'pong') return;

      if (estagio === 'hello' || estagio === 'abrindo') {
        if (mensagem.t === 'error') {
          falhar(erroDoSidecar(mensagem));
          return;
        }
        if (mensagem.t !== 'hello') {
          falhar(new ErroTransporte('hello_inesperado', `esperava hello, recebi ${String(mensagem.t)}`));
          return;
        }
        const render = objeto(mensagem.render);
        const manifesto = objeto(mensagem.manifest);
        const auth = objeto(mensagem.auth);
        const shm = objeto(objeto(render?.shm)?.preview);
        const web = objeto(render?.web);
        const features = Array.isArray(render?.features)
          ? render.features.filter((f): f is string => typeof f === 'string')
          : [];
        hello = {
          protocolo: typeof render?.protocol === 'string' ? render.protocol : '1.2',
          contrato: typeof render?.contract === 'string' ? render.contract : null,
          previa: canal(render?.preview),
          nonce: typeof auth?.nonce === 'string' ? auth.nonce : '',
          versaoBackend: typeof manifesto?.version === 'string' ? manifesto.version : null,
          features,
          largura: numeroPositivo(shm?.maxWidth) ?? 1920,
          altura: numeroPositivo(shm?.maxHeight) ?? 1080,
          webgpu: web ? web.webgpu === true || web.gpu === 'webgpu' : null,
        };
        if (!auth || hello.nonce === '') {
          if (opcoes.permitirSemToken === true) {
            estagio = 'pronto';
            finalizar();
            return;
          }
          falhar(
            new ErroTransporte(
              'auth_ausente',
              'o sidecar não anunciou auth no hello; o pareamento por token é obrigatório (permitirSemToken só em desenvolvimento)',
            ),
          );
          return;
        }
        estagio = 'auth';
        nonceHost = gerarNonce();
        noncePlugin = hello.nonce;
        void (async () => {
          try {
            const prova = await opcoes.assinar('hestia-host', noncePlugin, nonceHost);
            if (concluido) return;
            enviarBruto({ t: 'auth', nonce: nonceHost, proof: prova });
          } catch (erro) {
            falhar(new ErroTransporte('assinatura_falhou', `não foi possível provar o token: ${textoDe(erro)}`));
          }
        })();
        return;
      }

      if (estagio === 'auth') {
        if (mensagem.t === 'auth.ok') {
          const prova = typeof mensagem.proof === 'string' ? mensagem.proof : '';
          if (prova === '') {
            falhar(new ErroTransporte('auth_falhou', 'o sidecar não provou conhecer o token (auth.ok sem proof)'));
            return;
          }
          void (async () => {
            try {
              const esperada = await opcoes.assinar('hestia-plugin', noncePlugin, nonceHost);
              if (concluido) return;
              if (!comparacaoTempoConstante(esperada, prova)) {
                falhar(new ErroTransporte('auth_falhou', 'a prova do sidecar não confere com o token'));
                return;
              }
              estagio = 'pronto';
              finalizar();
            } catch (erro) {
              falhar(new ErroTransporte('assinatura_falhou', `não foi possível conferir a prova do sidecar: ${textoDe(erro)}`));
            }
          })();
          return;
        }
        if (mensagem.t === 'error') {
          falhar(erroDoSidecar(mensagem));
          return;
        }
        falhar(new ErroTransporte('auth_inesperado', `esperava auth.ok, recebi ${String(mensagem.t)}`));
      }
    };

    const aoFecharSocket = (evento: { code?: number; reason?: string }): void => {
      fechado = true;
      if (!concluido) {
        falhar(new ErroTransporte('fechado_antes_do_handshake', 'o sidecar fechou a conexão durante o handshake'));
        return;
      }
      // O `close` que acompanha a rejeição do próprio handshake não é uma segunda queda.
      if (falhaNoHandshake) return;
      opcoes.aoFechar?.({ codigo: evento.code ?? 1006, motivo: evento.reason ?? '', limpo: encerrando });
    };

    socket.addEventListener('open', () => {
      if (estagio === 'abrindo') estagio = 'hello';
    });
    socket.addEventListener('message', aoMensagemSocket as (evento: never) => void);
    socket.addEventListener('close', aoFecharSocket as (evento: never) => void);
    socket.addEventListener('error', () => {
      // O `close` vem logo depois e traz código/motivo; aqui só se o handshake ainda não terminou.
      if (!concluido) falhar(new ErroTransporte('erro_de_socket', `falha de socket em ${opcoes.url}`));
    });
  });
}
