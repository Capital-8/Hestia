/**
 * Host da galeria (W10c): comandos Tauri de `desktop/src-tauri/src/render.rs`.
 *
 * O webview só manda o **nome** do arquivo; o Rust valida (sem separadores, sem `..`, ≤120
 * caracteres, extensão `.png`/`.exr`), resolve tudo dentro de `<Documentos>/Hestia/Renderizacoes`
 * canonicalizada e limita a leitura a 64 MiB. No navegador não há disco: `disponivel() === false` e
 * a galeria mostra a nota honesta em vez de uma grade vazia sem explicação.
 */

/** Metadados como o host devolve (`CapturaInfo` com `serde(rename_all = "camelCase")`). */
export interface CapturaDoHost {
  nome: string;
  tamanhoBytes: number;
  modificadoEpochMs: number;
}

/** Porta da galeria: injetável no teste (nada de `invoke` real na suíte de CPU). */
export interface GaleriaHost {
  /** `false` no navegador (worker WASM não tem pasta de saída nativa). */
  disponivel(): boolean;
  listar(): Promise<CapturaDoHost[]>;
  /** Bytes crus da captura (`Response` do Tauri chega como `ArrayBuffer`). */
  ler(nome: string): Promise<Uint8Array>;
  excluir(nome: string): Promise<void>;
  /** Metadados do `.json` ao lado da captura (W35c); host antigo não tem o método. */
  lerMetadados?(nome: string): Promise<Record<string, unknown> | null>;
  /** Abre a pasta de saída no gerenciador de arquivos (W35c); host antigo não tem o método. */
  abrirPasta?(): Promise<void>;
}

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

interface JanelaTauri {
  __TAURI__?: { core?: { invoke?: Invoke } };
  __TAURI_INTERNALS__?: { invoke?: Invoke };
}

/** `invoke` do Tauri da webview atual (`null` no navegador). */
export function invokeDoTauri(): Invoke | null {
  const janela = globalThis as JanelaTauri;
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

function numero(valor: unknown): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : 0;
}

/** Normaliza a listagem: entrada sem `nome` textual é descartada em vez de virar cartão quebrado. */
function normalizarLista(valor: unknown): CapturaDoHost[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item) => {
    if (item === null || typeof item !== 'object') return [];
    const bruto = item as Record<string, unknown>;
    if (typeof bruto.nome !== 'string' || bruto.nome === '') return [];
    return [
      {
        nome: bruto.nome,
        tamanhoBytes: numero(bruto.tamanhoBytes),
        modificadoEpochMs: numero(bruto.modificadoEpochMs),
      },
    ];
  });
}

function bytesDe(valor: unknown): Uint8Array | null {
  if (valor instanceof ArrayBuffer) return new Uint8Array(valor);
  if (valor instanceof Uint8Array) return valor;
  if (Array.isArray(valor)) return Uint8Array.from(valor.filter((b): b is number => typeof b === 'number'));
  return null;
}

/** JSON de metadados só vale como objeto; qualquer outra coisa é "sem `.json`". */
function objetoDe(valor: unknown): Record<string, unknown> | null {
  if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor as Record<string, unknown>;
}

/** Comando ainda não registrado no host antigo: falha silenciosa e devolve `false`. */
async function tentar(invoke: Invoke, comando: string, args?: Record<string, unknown>): Promise<boolean> {
  try {
    await invoke(comando, args);
    return true;
  } catch {
    return false;
  }
}

/** Porta sobre um `invoke` (o teste passa um dublê; em produção é o do Tauri). */
export function criarHostGaleria(invoke: Invoke | null = invokeDoTauri()): GaleriaHost {
  if (!invoke) {
    const semDesktop = (): never => {
      throw new Error('a galeria do disco só existe no app desktop');
    };
    return { disponivel: () => false, listar: async () => semDesktop(), ler: async () => semDesktop(), excluir: async () => semDesktop() };
  }
  return {
    disponivel: () => true,
    async listar() {
      return normalizarLista(await invoke('render_listar_capturas'));
    },
    async ler(nome) {
      const bytes = bytesDe(await invoke('render_ler_captura', { nome }));
      if (!bytes) throw new Error(`render_ler_captura não devolveu bytes para ${nome}`);
      return bytes;
    },
    async excluir(nome) {
      await invoke('render_excluir_captura', { nome });
    },
    async lerMetadados(nome) {
      try {
        return objetoDe(await invoke('render_ler_metadados', { nome }));
      } catch {
        return null;
      }
    },
    async abrirPasta() {
      // O comando dedicado é o caminho novo; sem ele, tenta o opener/shell com a pasta padrão.
      if (await tentar(invoke, 'render_abrir_pasta_saida')) return;
      let pasta: string | null = null;
      try {
        const bruto = await invoke('render_pasta_saida_padrao');
        if (typeof bruto === 'string' && bruto.length > 0) pasta = bruto;
      } catch {
        pasta = null;
      }
      if (pasta && (await tentar(invoke, 'plugin:opener|open_path', { path: pasta }))) return;
      if (pasta && (await tentar(invoke, 'plugin:shell|open', { path: pasta }))) return;
      throw new Error('o host não expôs um comando para abrir a pasta de saída');
    },
  };
}

let hostPadrao: GaleriaHost | null = null;

/** Host memoizado da galeria (o `invoke` é o mesmo em qualquer view). */
export function hostDaGaleria(): GaleriaHost {
  hostPadrao ??= criarHostGaleria();
  return hostPadrao;
}
