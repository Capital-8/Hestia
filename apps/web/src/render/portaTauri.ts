/**
 * Porta Tauri do sidecar de render: os comandos de `desktop/src-tauri/src/render.rs` (F1.8).
 *
 * O **token nunca chega ao webview**: `assinar` chama `render_auth_proof` e o Rust calcula o HMAC
 * com o token que só ele leu do arquivo `0600` (§3.5). O comando `render_token` não é registrado no
 * `invoke_handler`, então nem um XSS no webview consegue pedir o valor do token.
 *
 * A CSP de `tauri.conf.json` mantém `script-src 'unsafe-inline'` porque `vite-plugin-singlefile`
 * inlina o bundle no HTML e o tema inicial é um `<script>` inline; removê-la quebraria o app
 * single-file. Sem o token no webview, um XSS inline não tem segredo do sidecar para exfiltrar —
 * ainda assim, as duas provas do handshake são conferidas (host e plugin) antes de qualquer cena.
 */

import { ErroSupervisor } from './erros.ts';
import type { PortaRender, ProntoSidecar, StatusSidecar } from './supervisor.ts';
import type { PastaProjeto } from './captura/pasta.ts';

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

interface JanelaTauri {
  __TAURI__?: { core?: { invoke?: Invoke } };
  __TAURI_INTERNALS__?: { invoke?: Invoke };
}

function invokeDoTauri(): Invoke | null {
  const janela = globalThis as JanelaTauri;
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** `true` dentro da casca Tauri; no navegador não há sidecar nativo (o web usa o worker WASM). */
export function emDesktopComRender(): boolean {
  return invokeDoTauri() !== null;
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function listaDeTexto(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((linha): linha is string => typeof linha === 'string') : [];
}

class PortaTauriRender implements PortaRender {
  private invoke(): Invoke {
    const invoke = invokeDoTauri();
    if (!invoke) throw new ErroSupervisor('sem_desktop', 'o renderizador nativo só existe no app desktop');
    return invoke;
  }

  emDesktop(): boolean {
    return invokeDoTauri() !== null;
  }

  async iniciar(): Promise<ProntoSidecar> {
    const bruto = await this.invoke()('render_spawn');
    const pronto = bruto !== null && typeof bruto === 'object' ? (bruto as Record<string, unknown>) : null;
    const porta = numero(pronto?.porta);
    const pid = numero(pronto?.pid);
    if (!pronto || porta === null || pid === null) {
      throw new ErroSupervisor('ready_invalido', 'o comando render_spawn não devolveu porta/pid do ready');
    }
    return {
      pid,
      porta,
      protocolo: typeof pronto.protocolo === 'string' ? pronto.protocolo : '1.2',
      contrato: typeof pronto.contrato === 'string' ? pronto.contrato : 'render-scene/1.2',
      previa: typeof pronto.previa === 'string' ? pronto.previa : 'none',
    };
  }

  async assinar(rotulo: 'hestia-host' | 'hestia-plugin', noncePlugin: string, nonceHost: string): Promise<string> {
    const invoke = this.invoke();
    // Caminho único (`ARQUITETURA-RUST §3.5`): o Rust lê o token `0600` e devolve só a prova.
    let prova: unknown;
    try {
      prova = await invoke('render_auth_proof', { rotulo, noncePlugin, nonceHost });
    } catch (erro) {
      const detalhe = erro instanceof Error ? erro.message : String(erro);
      throw new ErroSupervisor('token_indisponivel', `não foi possível provar o token: ${detalhe}`);
    }
    if (typeof prova !== 'string' || prova === '') {
      throw new ErroSupervisor('token_indisponivel', 'o comando render_auth_proof não devolveu a prova do token');
    }
    return prova;
  }

  async parar(): Promise<void> {
    await this.invoke()('render_stop');
  }

  async status(): Promise<StatusSidecar> {
    const bruto = await this.invoke()('render_status');
    const status = bruto !== null && typeof bruto === 'object' ? (bruto as Record<string, unknown>) : {};
    return {
      rodando: status.rodando === true,
      porta: numero(status.porta),
      saida: numero(status.saida),
      stderr: listaDeTexto(status.stderr),
    };
  }

  async pastaSaidaPadrao(): Promise<string | null> {
    try {
      const bruto = await this.invoke()('render_pasta_saida_padrao');
      return typeof bruto === 'string' && bruto.length > 0 ? bruto : null;
    } catch {
      return null;
    }
  }

  /** W35b: `<projeto>/Renders` (ou o padrão) já criada pelo host; `null` quando o host não sabe. */
  async pastaCapturas(projeto: PastaProjeto | null): Promise<string | null> {
    try {
      const bruto = await this.invoke()('render_pasta_capturas', { projeto });
      return typeof bruto === 'string' && bruto.length > 0 ? bruto : null;
    } catch {
      return null;
    }
  }

  /** W71: cria a pasta de saída antes do still; a padrão com `fallback: true` quando a pedida falha. */
  async prepararPastaSaida(dir: string | null): Promise<{ dir: string; fallback: boolean } | null> {
    try {
      const bruto = await this.invoke()('render_preparar_pasta_saida', { dir: dir ?? null });
      if (bruto === null || typeof bruto !== 'object') return null;
      const resposta = bruto as Record<string, unknown>;
      if (typeof resposta.dir !== 'string' || resposta.dir.length === 0) return null;
      return { dir: resposta.dir, fallback: resposta.fallback === true };
    } catch {
      return null;
    }
  }

  async quadroPrevia(nome: string): Promise<Uint8Array | null> {
    // `tauri::ipc::Response` chega como ArrayBuffer: bytes crus, sem base64/JSON.
    const bruto = await this.invoke()('render_preview_frame', { name: nome });
    if (bruto instanceof ArrayBuffer) return new Uint8Array(bruto);
    if (bruto instanceof Uint8Array) return bruto;
    if (Array.isArray(bruto)) return Uint8Array.from(bruto.filter((b): b is number => typeof b === 'number'));
    return null;
  }
}

let portaPadrao: PortaRender | null = null;

/** Porta Tauri memoizada (o `invoke` é o mesmo em qualquer view). */
export function portaRenderDoDesktop(): PortaRender {
  portaPadrao ??= new PortaTauriRender();
  return portaPadrao;
}

/**
 * W35b: grava o `.json` de metadados ao lado da captura. Silencioso por contrato: uma falha aqui
 * nunca invalida a imagem já renderizada (a galeria mostra a captura sem o "Refazer").
 */
export async function gravarMetadadosDaCaptura(pasta: string, imagem: string, metadados: unknown): Promise<void> {
  const invoke = invokeDoTauri();
  if (!invoke) return;
  await invoke('render_gravar_metadados', { pasta, imagem, metadados });
}

export interface StatusFfmpegHost {
  available: boolean;
  source: 'component' | 'system' | 'missing';
  path: string | null;
}

export interface ResultadoCodificacaoVideo {
  encoded: boolean;
  source: 'component' | 'system' | 'missing';
  mp4Path: string | null;
  framesDir: string;
  warning: string | null;
  error: string | null;
}

/** G-video: consulta se `ffmpeg` está instalado como componente opcional ou no `PATH`. */
export async function statusFfmpegHost(): Promise<StatusFfmpegHost> {
  const invoke = invokeDoTauri();
  if (!invoke) return { available: false, source: 'missing', path: null };
  try {
    const raw = (await invoke('render_ffmpeg_status')) as Partial<StatusFfmpegHost> | null;
    if (!raw || typeof raw !== 'object') return { available: false, source: 'missing', path: null };
    return {
      available: raw.available === true,
      source: raw.source === 'component' || raw.source === 'system' ? raw.source : 'missing',
      path: typeof raw.path === 'string' ? raw.path : null,
    };
  } catch {
    return { available: false, source: 'missing', path: null };
  }
}

/** G-video: invoca `ffmpeg` pelo host Tauri sem shell sobre a sequência PNG gerada. */
export async function codificarVideoMp4Host(
  framesDir: string,
  outputMp4: string,
  fps: number,
): Promise<ResultadoCodificacaoVideo> {
  const invoke = invokeDoTauri();
  if (!invoke) {
    return { encoded: false, source: 'missing', mp4Path: null, framesDir, warning: 'ffmpeg_missing', error: null };
  }
  const raw = (await invoke('render_encode_video_mp4', { framesDir, outputMp4, fps })) as Partial<ResultadoCodificacaoVideo>;
  return {
    encoded: raw?.encoded === true,
    source: raw?.source === 'component' || raw?.source === 'system' ? raw.source : 'missing',
    mp4Path: typeof raw?.mp4Path === 'string' ? raw.mp4Path : null,
    framesDir: typeof raw?.framesDir === 'string' ? raw.framesDir : framesDir,
    warning: typeof raw?.warning === 'string' ? raw.warning : null,
    error: typeof raw?.error === 'string' ? raw.error : null,
  };
}

/** G-materiais-vivo: lê miniatura PNG da esfera PBR do cache em disco do host (null = não cacheada). */
export async function lerCacheEsferaHost(hash: string, size: 96 | 256): Promise<string | null> {
  const invoke = invokeDoTauri();
  if (!invoke) return null;
  try {
    const b64 = (await invoke('render_sphere_cache_get', { hash, size })) as string | null;
    if (typeof b64 !== 'string' || b64.length === 0) return null;
    return b64.startsWith('data:image/') ? b64 : `data:image/png;base64,${b64}`;
  } catch {
    return null;
  }
}

/** G-materiais-vivo: grava miniatura PNG (`data:image/png;base64,...` ou base64 cru) no cache em disco. */
export async function gravarCacheEsferaHost(hash: string, size: 96 | 256, dataBase64: string): Promise<boolean> {
  const invoke = invokeDoTauri();
  if (!invoke) return false;
  try {
    return Boolean(await invoke('render_sphere_cache_put', { hash, size, dataBase64 }));
  } catch {
    return false;
  }
}
