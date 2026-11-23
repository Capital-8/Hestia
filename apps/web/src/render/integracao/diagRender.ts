/**
 * Diagnóstico da abertura do render (desktop). Cada linha vai ao comando Tauri `render_diag`, que a grava com carimbo de
 * tempo em `<app_cache_dir>/render-diag.log` (ao lado das linhas do host e do sidecar); fora do app (web/teste) vira
 * `console.debug`. Serve para achar ONDE a abertura trava ou demora. Nunca lança e nunca espera o resultado.
 */

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

function invokeDoTauri(): Invoke | null {
  const janela = globalThis as {
    __TAURI__?: { core?: { invoke?: Invoke } };
    __TAURI_INTERNALS__?: { invoke?: Invoke };
  };
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** Milissegundos desde o carregamento da página (relógio monotônico). */
export function agoraMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** Registra uma linha de diagnóstico. */
export function diag(linha: string): void {
  const texto = `[+${Math.round(agoraMs())}ms] ${linha}`;
  try {
    const invoke = invokeDoTauri();
    if (invoke) {
      void Promise.resolve(invoke('render_diag', { linha: texto })).catch(() => undefined);
      return;
    }
  } catch {
    // diagnóstico nunca derruba a sessão
  }
  try {
    globalThis.console?.debug?.('[render-diag]', texto);
  } catch {
    // idem
  }
}

let errosCapturados = false;

/** Registra erros e promessas rejeitadas sem tratamento (uma vez por página). Aceita qualquer janela com `addEventListener`. */
export function capturarErrosNaoTratados(janelaSolta: unknown): void {
  const janela = janelaSolta as { addEventListener?: (tipo: string, ouvinte: (evento: unknown) => void) => void } | null | undefined;
  if (errosCapturados || !janela || typeof janela.addEventListener !== 'function') return;
  errosCapturados = true;
  janela.addEventListener('error', (evento) => {
    const e = evento as { message?: string; filename?: string; lineno?: number };
    diag(`erro não tratado: ${e.message ?? '?'} @ ${e.filename ?? '?'}:${e.lineno ?? '?'}`);
  });
  janela.addEventListener('unhandledrejection', (evento) => {
    const motivo = (evento as { reason?: unknown }).reason;
    diag(`promessa rejeitada: ${motivo instanceof Error ? `${motivo.message}` : String(motivo)}`);
  });
}

/** Só para teste: permite capturar de novo. */
export function reiniciarCapturaDeErrosParaTeste(): void {
  errosCapturados = false;
}

/** Subconjunto do snapshot da sessão que o diagnóstico lê (evita importar o tipo inteiro do store). */
interface SnapshotDeDiagnostico {
  state: string;
  etapa: string | null;
  frames: number;
  error: { code: string; message: string } | null;
}

/** Devolve um registrador que anota cada mudança de estado/etapa da sessão (e o erro, quando houver). */
export function criarDiagDeSessao(janela: unknown): (snap: SnapshotDeDiagnostico) => void {
  capturarErrosNaoTratados(janela);
  let ultimo = '';
  return (snap) => {
    const chave = `${snap.state}|${snap.etapa ?? '-'}|${snap.error?.code ?? '-'}`;
    if (chave === ultimo) return;
    ultimo = chave;
    diag(`sessão: estado=${snap.state} etapa=${snap.etapa ?? '-'} frames=${snap.frames}${snap.error ? ` erro=${snap.error.code}: ${snap.error.message}` : ''}`);
  };
}
