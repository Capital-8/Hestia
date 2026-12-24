/**
 * Leitor ZIP com limites, para o pacote `.hestiapkg` de suplementos (docs/plugins/08 §8).
 *
 * O arquivo é DADO NÃO CONFIÁVEL: todo limite é conferido ANTES de alocar e a descompressão (deflate bruto, via
 * `DecompressionStream`, presente no navegador, no Tauri e no Node) é cortada assim que passa do tamanho declarado, o que
 * barra zip bomb mesmo quando o cabeçalho mente. Sem ZIP64, sem criptografia, sem entrada de diretório gravável.
 * Métodos aceitos: 0 (store) e 8 (deflate). Tamanhos em bytes.
 */
/** Limites da leitura. */
export interface ZipReadLimits {
    /** Quantidade máxima de arquivos. */
    maxFiles: number;
    /** Bytes descompactados somados de todos os arquivos. */
    maxTotalBytes: number;
    /** Bytes descompactados de um arquivo. */
    maxFileBytes: number;
    /** Razão máxima descompactado:compactado (por arquivo e no total). */
    maxRatio: number;
}
/** Limites do `.hestiapkg`: 200 arquivos, 16 MiB no total, 8 MiB por arquivo, razão 100:1. */
export declare const PKG_ZIP_LIMITS: Readonly<ZipReadLimits>;
export type ZipReadCode = 'not_zip' | 'zip64' | 'encrypted' | 'method' | 'too_many_files' | 'too_big_total' | 'too_big_file' | 'ratio' | 'bad_path' | 'duplicate' | 'corrupt' | 'crc';
/** Erro de leitura com código estável (a interface traduz; a mensagem é para o log do gerenciador). */
export declare class ZipReadError extends Error {
    readonly code: ZipReadCode;
    constructor(code: ZipReadCode, message: string);
}
/** Arquivo lido do ZIP. */
export interface ZipEntryData {
    path: string;
    data: Uint8Array;
}
/**
 * Caminho seguro de uma entrada: relativo, separador `/`, sem `..`, sem `.`, sem barra inicial, sem letra de unidade,
 * sem barra invertida, sem caractere de controle e sem nome reservado. Devolve `null` quando inseguro.
 */
export declare function safeEntryPath(name: string): string | null;
/**
 * Lê todos os arquivos do ZIP respeitando os limites. Lança `ZipReadError` no primeiro problema; nada é devolvido pela
 * metade. Confere CRC-32 e tamanho real de cada arquivo.
 */
export declare function readZip(zip: Uint8Array, limits?: ZipReadLimits): Promise<ZipEntryData[]>;
