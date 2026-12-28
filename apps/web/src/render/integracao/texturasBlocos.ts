/**
 * Fachada da ponte das texturas embutidas dos blocos para o sidecar nativo (W9).
 *
 * Os bytes moram no projeto (base64) e são gravados pelo armazém único (`armazemTexturas.ts`), que troca o `hash`
 * provisório `sha256:<hex>` pelo BLAKE3 devolvido por `render_gravar_textura`, guarda a textura por SHA-256 do arquivo e
 * emite cada aviso uma vez por sessão. Em falha, a textura sai do conteúdo e o material volta à cor do bloco. Nada lança
 * para a UI.
 */

import type { Project } from '@hestia/model';
import type { AvisoTexturaBloco } from '../../plugins/sceneBlocos.ts';
import { prepararTexturas, type ConteudoComTexturas, type DependenciasTexturas, type TexturaGravada } from './armazemTexturas.ts';

export { avisoDeTexturaDeBloco, esquecerTexturasDeBlocos, temTexturaDeBlocoPendente, texturaLocalDeBloco } from './armazemTexturas.ts';

export interface DependenciasTexturasDeBlocos {
  /** Gravação no cache do app; default = comando Tauri `render_gravar_textura`. */
  gravarTextura?: (nome: string, bytes: Uint8Array) => Promise<TexturaGravada>;
  /** Aviso para a UI/log; default = `console.warn`. */
  aviso?: (mensagem: string) => void;
  /** O mesmo aviso, estruturado (código, textura, material): para a UI/telemetria. Chamado junto com `aviso`. */
  avisoEstruturado?: (aviso: AvisoTexturaBloco) => void;
  /** Sinal de cancelamento (fechar view / trocar projeto). */
  signal?: AbortSignal;
  /** Quantidade máxima de texturas por lote incremental. */
  tamanhoLote?: number;
  /** Callback incremental chamado a cada pequeno grupo de texturas prontas. */
  aoLote?: (conteudo: ConteudoComTexturas) => void;
}

/**
 * Grava as texturas de bloco pendentes e devolve uma cópia do conteúdo com `uri`/`hash` finais. Sem pendência devolve o
 * próprio objeto.
 */
export async function prepararTexturasDeBlocos<T extends ConteudoComTexturas>(
  conteudo: T,
  project: Project,
  deps: DependenciasTexturasDeBlocos = {},
): Promise<T> {
  // Os códigos avisados aqui (`AvisoTexturaBloco`) são um subconjunto de `AvisoTextura`; o armazém chama o callback com
  // o vocabulário completo, mas só emite os códigos de bloco neste caminho.
  return prepararTexturas(conteudo, project, deps as unknown as DependenciasTexturas);
}
