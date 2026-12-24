/**
 * Contrato puro de importar e exportar de suplementos (docs/plugins/08 §4 e §11, fase F; decisão 0057).
 * Sem React, sem DOM e sem código de suplemento: só valida o que o handler devolveu, mede tamanhos e renderiza o
 * modelo declarativo de exportação. O host (apps/web/src/plugins/ioBridge.ts) usa estas funções para NUNCA confiar
 * no que vem do suplemento.
 */
/** Teto de bytes de um arquivo importado ou exportado: 64 mebibytes (MiB) = 67.108.864 bytes. */
export declare const PLUGIN_IO_MAX_BYTES: number;
/** Teto de comandos num lote de importação (igual ao do host de escrita do modelo). */
export declare const PLUGIN_IO_MAX_COMMANDS = 5000;
/** Teto, em caracteres, do nome de arquivo sugerido pelo suplemento. */
export declare const PLUGIN_IO_MAX_NAME = 100;
export type PluginIoCode = 'too_large' | 'bad_bytes' | 'bad_name' | 'bad_extension' | 'bad_result' | 'too_many_commands' | 'no_commands';
export declare class PluginIoError extends Error {
    readonly code: PluginIoCode;
    constructor(code: PluginIoCode, message: string);
}
/**
 * Normaliza o que um exportador devolveu para bytes: texto (UTF-8), `Uint8Array` ou `ArrayBuffer`.
 * Qualquer outra coisa, ou acima de 64 MiB, é recusada.
 */
export declare function toExportBytes(value: unknown): Uint8Array;
/** Nome-base sem acento nem separador de pasta; vazio vira "projeto". Usado para o nome padrão do arquivo. */
export declare function baseNameOf(name: string): string;
/**
 * Valida o nome de arquivo sugerido pelo suplemento: sem caminho (`/`, `\`, `..`), sem caractere de controle, até 100
 * caracteres e com a extensão declarada no manifesto. O nome é dado não confiável.
 */
export declare function validateExportName(name: unknown, extension: string): string;
/** O que um handler de exportador pode devolver: os bytes (ou texto), ou `{ data, name? }`. */
export declare function parseExportResult(value: unknown, extension: string, defaultBase: string): {
    name: string;
    bytes: Uint8Array;
};
/** Valida o tamanho e a extensão de um arquivo escolhido pelo usuário para importar. */
export declare function checkImportFile(name: string, size: number, extensions: readonly string[]): void;
export interface ImportBatch {
    commands: unknown[];
    /** Texto curto opcional do suplemento (aviso ou relatório), limitado a 2000 caracteres. */
    report?: string;
}
/** Resultado do importador: um vetor de comandos, ou `{ commands, report? }`. A validação fina é do host de escrita (lista branca). */
export declare function parseImportResult(value: unknown): ImportBatch;
export interface ImportPreview {
    /** Total de comandos do lote. */
    commands: number;
    /** Elementos que serão criados (comandos `add*`; `addCeilings` conta cada forro). */
    created: number;
    /** Contagem por tipo de comando. */
    byType: Record<string, number>;
}
/** Prévia do lote (só leitura): quantos comandos e quantos elementos novos. */
export declare function previewCommands(commands: readonly unknown[]): ImportPreview;
/** Congela um valor JSON em profundidade (cópia imutável entregue ao handler). */
export declare function deepFreeze<T>(v: T): T;
export type TemplateEscape = 'none' | 'csv' | 'xml' | 'json';
/**
 * Modelo declarativo (spec 08 §4): um texto, ou `{ header?, each?: { kind, line }, footer?, escape? }`.
 * `{{campo.caminho}}` é substituído por um valor do modelo (texto, número ou booleano); o resto vira vazio. Não há
 * laço além de `each`, nem condição, nem expressão, nem código. Escopo de `header`/`footer`: `project.name`,
 * `count.<tipo>` e `count.total`; escopo de `line`: os campos do elemento (`id`, `a.x`, `typeId`...) e `index` (a partir de 1).
 */
export interface ExportTemplate {
    header?: string;
    each?: {
        kind: string;
        line: string;
    };
    footer?: string;
    escape: TemplateEscape;
}
/** Lê o `template` do manifesto (JSON não confiável) e devolve o modelo normalizado; lança se o formato for inválido. */
export declare function parseTemplate(raw: unknown): ExportTemplate;
/** Renderiza o modelo declarativo sobre a cópia do projeto. Puro e determinístico (elementos na ordem do projeto). */
export declare function renderTemplate(rawTemplate: unknown, project: {
    readonly [k: string]: unknown;
}): string;
