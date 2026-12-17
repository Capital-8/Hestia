/**
 * Galeria padrão de HDRI do painel Render (0.3.0).
 *
 * Os `.hdr` ficam numa pasta de recursos do app, fora do git (`HESTIA_HDRI_GALERIA_DIR` no desenvolvimento);
 * o repositório guarda só as miniaturas e o `manifesto.json` (nome, tamanho e SHA-256). Sem rede em tempo de
 * execução: a leitura passa pelos comandos Tauri `render_hdri_galeria_*`, que só aceitam nomes da lista fechada.
 *
 * Regra de fundo: `showBackground` é `true` nos céus e `false` no estúdio (a imagem só ilumina e reflete).
 */

import manifesto from './manifesto.json';
import { salvarHdriNoDesktop, type GravadorDeTextura } from '../integracao/armazemTexturas.ts';

export type GrupoHdriGaleria = 'ceus' | 'estudio';

export interface ItemHdriGaleria {
  readonly id: string;
  readonly arquivo: string;
  readonly grupo: GrupoHdriGaleria;
  readonly tamanho: number;
  readonly sha256: string;
  readonly miniatura: string;
}

export const HDRI_GALERIA_GRUPOS: readonly GrupoHdriGaleria[] = ['ceus', 'estudio'];

export const HDRI_GALERIA_ITENS: readonly ItemHdriGaleria[] = (manifesto.itens as ItemHdriGaleria[]).map((item) => ({
  id: item.id,
  arquivo: item.arquivo,
  grupo: item.grupo,
  tamanho: item.tamanho,
  sha256: item.sha256,
  miniatura: item.miniatura,
}));

/**
 * Nome gravado no projeto para um item: mesma regra de `salvarHdriNoDesktop` (`hdri-<slug>.hdr`);
 * os ids da galeria já são slugs seguros.
 */
export function arquivoNoProjeto(item: ItemHdriGaleria): string {
  return `hdri-${item.id}.hdr`;
}

/** Padrão do fundo por grupo: céus mostram a imagem; o estúdio só ilumina e reflete. */
export function mostrarFundoPadrao(grupo: GrupoHdriGaleria): boolean {
  return grupo !== 'estudio';
}

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

function invokeDoTauri(): Invoke | null {
  const janela = globalThis as unknown as {
    __TAURI__?: { core?: { invoke?: Invoke } };
    __TAURI_INTERNALS__?: { invoke?: Invoke };
  };
  const invoke = janela.__TAURI__?.core?.invoke ?? janela.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

/** Dependências injetáveis (testes) do fluxo de aplicar um item da galeria. */
export interface DependenciasGaleria {
  /** Lê os bytes do `.hdr` da pasta de recursos. Deve lançar erro quando o arquivo falta. */
  lerArquivo: (arquivo: string) => Promise<Uint8Array>;
  /** Grava os bytes no cache do app (mesmo gravador de `salvarHdriNoDesktop`). */
  gravar?: GravadorDeTextura;
  /** Lista os arquivos presentes; `desktop=false` quando não há app desktop (sem Tauri). */
  listarPresentes: () => Promise<{ desktop: boolean; presentes: readonly string[] }>;
}

export function dependenciasTauriGaleria(): DependenciasGaleria {
  return {
    async lerArquivo(arquivo) {
      const invoke = invokeDoTauri();
      if (!invoke) throw new Error('galeria de HDRI exige o app desktop');
      const bytes = await invoke('render_hdri_galeria_ler', { nome: arquivo });
      if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
      if (bytes instanceof Uint8Array) return bytes;
      throw new Error(`render_hdri_galeria_ler não devolveu bytes para ${arquivo}`);
    },
    async listarPresentes() {
      const invoke = invokeDoTauri();
      if (!invoke) return { desktop: false, presentes: [] };
      const lista = await invoke('render_hdri_galeria_presentes');
      const presentes = Array.isArray(lista) ? lista.filter((n): n is string => typeof n === 'string') : [];
      return { desktop: true, presentes };
    },
  };
}

export type SituacaoItemGaleria =
  | { readonly disponivel: true }
  | { readonly disponivel: false; readonly motivo: 'desktop' | 'ausente' | 'carregando' };

/** Situação de cada item: desabilitado com motivo quando não há desktop ou o arquivo falta (sem erro). */
export function situacaoDaGaleria(
  itens: readonly ItemHdriGaleria[],
  listagem: { desktop: boolean; presentes: readonly string[] } | null,
): Record<string, SituacaoItemGaleria> {
  const out: Record<string, SituacaoItemGaleria> = {};
  for (const item of itens) {
    if (listagem === null) out[item.id] = { disponivel: false, motivo: 'carregando' };
    else if (!listagem.desktop) out[item.id] = { disponivel: false, motivo: 'desktop' };
    else if (!listagem.presentes.includes(item.arquivo)) out[item.id] = { disponivel: false, motivo: 'ausente' };
    else out[item.id] = { disponivel: true };
  }
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Campos do `skybox` gravados ao aplicar um item (arquivo do cache, hash e padrão do fundo do grupo). */
export interface AplicacaoHdriGaleria {
  readonly file: string;
  readonly hash: string;
  readonly showBackground: boolean;
}

/**
 * Aplica um item: lê, confere tamanho e SHA-256 com o manifesto, grava no cache e devolve os campos do skybox.
 * Lança erro se o arquivo não confere (o chamador mostra a mensagem; nada é gravado no projeto).
 */
export async function aplicarItemDaGaleria(
  item: ItemHdriGaleria,
  deps: DependenciasGaleria,
): Promise<AplicacaoHdriGaleria> {
  const bytes = await deps.lerArquivo(item.arquivo);
  if (bytes.byteLength !== item.tamanho) {
    throw new Error(`arquivo da galeria com tamanho diferente do manifesto: ${item.arquivo}`);
  }
  const digest = await sha256Hex(bytes);
  if (digest !== item.sha256) {
    throw new Error(`arquivo da galeria com SHA-256 diferente do manifesto: ${item.arquivo}`);
  }
  const salvo = await salvarHdriNoDesktop(new File([bytes as BlobPart], item.arquivo), deps.gravar);
  return { file: salvo.file, hash: salvo.hash, showBackground: mostrarFundoPadrao(item.grupo) };
}
