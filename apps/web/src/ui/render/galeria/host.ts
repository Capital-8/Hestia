/**
 * Host da galeria (W10c/W35b): comandos Tauri de `desktop/src-tauri/src/render.rs`.
 *
 * O webview só manda o **nome** do arquivo; o Rust valida (sem separadores, sem `..`, ≤120
 * caracteres, extensão `.png`/`.exr`), resolve tudo dentro de `<projeto>/Renders` (ou de
 * `<Documentos>/Hestia/Renderizacoes` quando o projeto ainda não foi salvo) e limita a leitura a
 * 64 MiB. No navegador não há disco: `disponivel() === false` e a galeria mostra a nota honesta.
 *
 * W35b: o contexto do projeto é injetável (teste) e, em produção, vem do editor aberto
 * (`pastaDoProjetoParaRender`). "Salvar como…", abrir a pasta, preferências e mover capturas
 * antigas são opcionais na porta para dublês antigos continuarem válidos.
 */

import { editor } from '../../../editor/controller.ts';
import { normalizarMetadados, type MetadadosCaptura } from '../../../render/captura/metadados.ts';
import type { PastaProjeto } from '../../../render/captura/pasta.ts';

/** Metadados como o host devolve (`CapturaInfo` com `serde(rename_all = "camelCase")`). */
export interface CapturaDoHost {
  nome: string;
  tamanhoBytes: number;
  modificadoEpochMs: number;
  largura?: number;
  altura?: number;
  temMiniatura?: boolean;
  metadados?: MetadadosCaptura | null;
}

/** Preferências da saída de capturas (`render-preferencias.json` no host). */
export interface PreferenciasSaida {
  ultimaPasta?: string;
  salvarSemPerguntar: boolean;
}

/** Porta da galeria: injetável no teste (nada de `invoke` real na suíte de CPU). */
export interface GaleriaHost {
  /** `false` no navegador (worker WASM não tem pasta de saída nativa). */
  disponivel(): boolean;
  listar(): Promise<CapturaDoHost[]>;
  /** Bytes crus da captura (`Response` do Tauri chega como `ArrayBuffer`). */
  ler(nome: string): Promise<Uint8Array>;
  /** Bytes da miniatura ≤ 256 px (`.thumbs/<nome>`), gerada sob demanda no host. */
  lerMiniatura?(nome: string): Promise<Uint8Array>;
  /** Preenche em segundo plano miniaturas ausentes de capturas antigas. */
  gerarMiniaturasFaltantes?(limite?: number): Promise<number>;
  excluir(nome: string): Promise<void>;
  /** Pasta de capturas efetiva (projeto ou fallback), já criada. */
  pastaAtual?(): Promise<string | null>;
  /** Diálogo "Salvar como…" (ou cópia direta com a preferência ligada); `null` = cancelou. */
  salvarComo?(nome: string): Promise<string | null>;
  abrirPasta?(): Promise<void>;
  preferencias?(): Promise<PreferenciasSaida>;
  definirSalvarSemPerguntar?(valor: boolean): Promise<void>;
  /** Move as capturas antigas de Documentos para a pasta do projeto; devolve quantas. */
  moverDoPadrao?(): Promise<number>;
  /** Capturas na pasta padrão antiga (para o aviso de mover). */
  listarPadrao?(): Promise<CapturaDoHost[]>;
  /** Metadados do `.json` ao lado da captura (W35c); host antigo não tem o método. */
  lerMetadados?(nome: string): Promise<Record<string, unknown> | null>;
}

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;
export type ContextoProjeto = () => PastaProjeto | null;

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
    const metadados = normalizarMetadados(bruto.metadados);
    const largura = numero(bruto.largura);
    const altura = numero(bruto.altura);
    return [
      {
        nome: bruto.nome,
        tamanhoBytes: numero(bruto.tamanhoBytes),
        modificadoEpochMs: numero(bruto.modificadoEpochMs),
        ...(largura > 0 && altura > 0 ? { largura, altura } : {}),
        ...(typeof bruto.temMiniatura === 'boolean' ? { temMiniatura: bruto.temMiniatura } : {}),
        ...(metadados ? { metadados } : {}),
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

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor !== '' ? valor : null;
}

function normalizarPreferencias(valor: unknown): PreferenciasSaida {
  if (valor === null || typeof valor !== 'object') return { salvarSemPerguntar: false };
  const bruto = valor as Record<string, unknown>;
  const ultima = texto(bruto.ultimaPasta);
  return { ...(ultima ? { ultimaPasta: ultima } : {}), salvarSemPerguntar: bruto.salvarSemPerguntar === true };
}

/** JSON de metadados só vale como objeto; qualquer outra coisa é "sem `.json`". */
function objetoDe(valor: unknown): Record<string, unknown> | null {
  if (valor === null || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor as Record<string, unknown>;
}

/** Porta sobre um `invoke` (o teste passa um dublê; em produção é o do Tauri). */
export function criarHostGaleria(invoke: Invoke | null = invokeDoTauri(), contexto?: ContextoProjeto): GaleriaHost {
  if (!invoke) {
    const semDesktop = (): never => {
      throw new Error('a galeria do disco só existe no app desktop');
    };
    return { disponivel: () => false, listar: async () => semDesktop(), ler: async () => semDesktop(), excluir: async () => semDesktop() };
  }
  const projeto = (): PastaProjeto | null => contexto?.() ?? null;
  const comProjeto = (extra: Record<string, unknown>): Record<string, unknown> => {
    const p = projeto();
    return p ? { ...extra, projeto: p } : extra;
  };
  return {
    disponivel: () => true,
    async listar() {
      const p = projeto();
      return normalizarLista(await invoke('render_listar_capturas', p ? { projeto: p } : undefined));
    },
    async ler(nome) {
      const bytes = bytesDe(await invoke('render_ler_captura', comProjeto({ nome })));
      if (!bytes) throw new Error(`render_ler_captura não devolveu bytes para ${nome}`);
      return bytes;
    },
    async lerMiniatura(nome) {
      const bytes = bytesDe(await invoke('render_ler_miniatura', comProjeto({ nome })));
      if (!bytes) throw new Error(`render_ler_miniatura não devolveu bytes para ${nome}`);
      return bytes;
    },
    async gerarMiniaturasFaltantes(limite = 24) {
      const resposta = await invoke('render_gerar_miniaturas_faltantes', comProjeto({ limite }));
      return typeof resposta === 'number' && Number.isFinite(resposta) ? resposta : 0;
    },
    async excluir(nome) {
      await invoke('render_excluir_captura', comProjeto({ nome }));
    },
    async pastaAtual() {
      return texto(await invoke('render_pasta_capturas', comProjeto({})));
    },
    async salvarComo(nome) {
      return texto(await invoke('render_salvar_captura_como', comProjeto({ imagem: nome })));
    },
    async abrirPasta() {
      await invoke('render_abrir_pasta', comProjeto({}));
    },
    async preferencias() {
      return normalizarPreferencias(await invoke('render_preferencias_ler'));
    },
    async definirSalvarSemPerguntar(valor) {
      await invoke('render_preferencias_gravar', { salvarSemPerguntar: valor });
    },
    async moverDoPadrao() {
      const resposta = await invoke('render_mover_capturas_do_padrao', comProjeto({}));
      return typeof resposta === 'number' && Number.isFinite(resposta) ? resposta : 0;
    },
    async listarPadrao() {
      return normalizarLista(await invoke('render_listar_capturas'));
    },
    async lerMetadados(nome) {
      try {
        return objetoDe(await invoke('render_ler_metadados', comProjeto({ imagem: nome })));
      } catch {
        return null;
      }
    },
  };
}

let hostPadrao: GaleriaHost | null = null;

/** Host memoizado da galeria (o `invoke` e o projeto aberto são os mesmos em qualquer view). */
export function hostDaGaleria(): GaleriaHost {
  hostPadrao ??= criarHostGaleria(undefined, () => editor.pastaDoProjetoParaRender());
  return hostPadrao;
}
