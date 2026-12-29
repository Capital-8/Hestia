/**
 * Fachada da ponte das texturas do catálogo para o sidecar nativo (W8).
 *
 * Toda a preparação mora em `armazemTexturas.ts` (armazém único por conteúdo, gravação única, avisos uma vez por sessão).
 * Esta fachada mantém os nomes públicos usados por `sessaoView`, `cenaHost` e os testes atuais; a saída para o sidecar é a
 * mesma de antes: `uri` relativa (`<textureId>.jpg|png`), `hash` = BLAKE3 devolvido pelo Rust e, em falha, a textura sai
 * do conteúdo e o material cai no fator de cor.
 */

import {
  esquecerTexturasDoCatalogo,
  prepararTexturas,
  type ConteudoComTexturas,
  type FetchTexturasLocais,
  type TexturaGravada,
} from './armazemTexturas.ts';
import { esquecerAvisosDeTextura } from './avisosTextura.ts';

export { gravarTexturaNoDesktop, nomeDaTexturaLocal, temTexturaProceduralPendente, temTexturaDeVegetacaoPendente } from './armazemTexturas.ts';
export type { ConteudoComTexturas, FetchTexturasLocais, RespostaTextura, TexturaGravada } from './armazemTexturas.ts';
export { TEXTURA_LIMITE_BYTES, TEXTURA_TIMEOUT_MS } from './limitesTextura.ts';

export interface DependenciasTexturasLocais {
  /** Download; default = `fetch` global. */
  fetch?: FetchTexturasLocais;
  /** Gravação no cache do app; default = comando Tauri `render_gravar_textura`. */
  gravarTextura?: (nome: string, bytes: Uint8Array) => Promise<TexturaGravada>;
  /** Aviso para a UI/log; default = `console.warn`. */
  aviso?: (mensagem: string) => void;
  /** Timeout do download em ms (teste); default = `TEXTURA_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Sinal de cancelamento. */
  signal?: AbortSignal;
  /** Quantidade máxima de texturas por lote incremental. */
  tamanhoLote?: number;
  /** Callback incremental chamado a cada pequeno grupo de texturas prontas. */
  aoLote?: (conteudo: ConteudoComTexturas) => void;
}

/** Só teste/base trocada: esquece o catálogo no armazém e os avisos da sessão. */
export function esquecerCacheTexturasLocais(): void {
  esquecerTexturasDoCatalogo();
  esquecerAvisosDeTextura();
}

/** Baixa/grava as texturas `https://` do conteúdo e devolve uma cópia com `uri` relativa e `hash` BLAKE3. */
export async function prepararTexturasParaSidecar<T extends ConteudoComTexturas>(
  conteudo: T,
  deps: DependenciasTexturasLocais = {},
): Promise<T> {
  return prepararTexturas(conteudo, null, deps);
}
