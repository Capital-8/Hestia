/**
 * Ações de escala dos desenhos de detalhamento: uma única configuração (padrão do projeto + escala por peça/tipo e,
 * opcionalmente, por desenho) editada na aba do detalhamento, nas propriedades do projeto e na prancha. Cada mudança
 * é um passo de desfazer e reajusta os quadros das vistas de detalhamento já colocadas nas pranchas, mantendo o centro.
 */
import { type Id, type ProjectStore, type TipoEscalaDetalhamento } from '@hestia/model';
/** Grava (ou remove, com `undefined`) a escala padrão de um tipo de desenho no projeto, ajustando as pranchas. */
export declare function definirEscalaDetalhamentoProjeto(store: ProjectStore, tipo: TipoEscalaDetalhamento, escala: number | undefined, rotulo?: string): string | null;
/** Grava (ou remove, com `undefined`) a escala de um tipo de desenho da peça (e das iguais), ajustando as pranchas. */
export declare function definirEscalaDetalhamentoElemento(store: ProjectStore, elementoId: Id, tipo: TipoEscalaDetalhamento, escala: number | undefined, rotulo?: string): string | null;
/**
 * Na prancha: muda a escala do desenho de detalhamento selecionado gravando na configuração da peça. Sem
 * `aplicarTodos`, só aquele desenho (id do bloco) muda; com `aplicarTodos`, todos os desenhos do mesmo tipo da peça.
 */
export declare function definirEscalaDetalhamentoNaPrancha(store: ProjectStore, sheetId: Id, vpId: Id, escala: number, opts?: {
    aplicarTodos?: boolean;
    rotulo?: string;
    fitFrame?: boolean;
}): string | null;
