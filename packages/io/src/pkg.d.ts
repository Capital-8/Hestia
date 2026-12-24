/**
 * Pacote de suplemento `.hestiapkg` (docs/plugins/08 §8): zip com `manifest.json` na raiz.
 *
 * Aqui só se VALIDA e se organiza o conteúdo; nada é executado. O manifesto é dado não confiável. Esta leitura é o mínimo
 * que o carregador precisa (identidade, runtime, entrada, limites, permissões pedidas); a validação completa do manifesto
 * 2.0 e das contribuições é da Fase B e deve ser chamada pelo carregador em seguida (o objeto `raw` é repassado para isso).
 * Tamanhos em bytes, tempos em milissegundos (ms), memória em mebibytes (MiB).
 */
import { ZipReadError, type ZipEntryData, type ZipReadLimits } from './zipRead.ts';
/** Tamanho máximo do pacote inteiro: 16 MiB. */
export declare const PKG_MAX_BYTES: number;
/** Tamanho máximo do manifesto: 256 KiB. */
export declare const MANIFEST_MAX_BYTES: number;
/** Extensões aceitas dentro do pacote (`.wasm` é asset de código validado por cabeçalho; ver docs/plugins/12-wasm.md). */
export declare const PKG_ALLOWED_EXT: readonly string[];
/** Limites dos assets `.wasm`: mesmo teto por arquivo/total do pacote, com cabeçalho `\0asm` versão 1. */
export declare const PKG_WASM_MIME: "application/wasm";
export declare const PKG_WASM_MAX_BYTES: number;
export declare const PKG_WASM_MAX_TOTAL_BYTES: number;
export declare const PKG_WASM_MAX_ASSETS = 200;
export declare const PKG_WASM_VERSION = 1;
export type PkgRuntime = 'declarative' | 'script' | 'external';
/** Limites pedidos pelo suplemento de script (ainda sem o teto do host; ver `resolveLimits` em plugin-api). */
export interface PkgLimits {
    timeoutMs?: number;
    memoryMiB?: number;
    maxCommandsPerAction?: number;
}
/** Leitura mínima do manifesto. `raw` é o objeto completo, para a validação 2.0 da Fase B. */
export interface PkgManifest {
    id: string;
    name: string;
    version: string;
    runtime: PkgRuntime;
    entry?: string;
    capabilities: string[];
    limits?: PkgLimits;
    dataSchema: number;
    raw: Record<string, unknown>;
}
export type PkgErrorCode = ZipReadError['code'] | 'too_big_pkg' | 'no_manifest' | 'manifest_big' | 'manifest_json' | 'manifest_field' | 'file_type' | 'wasm' | 'entry_missing';
/** Erro de validação do pacote, com código estável. */
export declare class PkgError extends Error {
    readonly code: PkgErrorCode;
    constructor(code: PkgErrorCode, message: string);
}
/** Descritor serializável de um asset `.wasm` validado (os bytes ficam em `files`). */
export interface PkgWasmAsset {
    /** Caminho relativo dentro do pacote, por exemplo `wasm/calc.wasm`. */
    name: string;
    size: number;
    mime: typeof PKG_WASM_MIME;
    /** SHA-256 dos bytes em hexadecimal minúsculo. */
    sha256: string;
}
/** Pacote validado. Os arquivos ficam em memória (limite de 16 MiB). */
export interface OpenedPackage {
    manifest: PkgManifest;
    /** Caminho → bytes, sem o `manifest.json`. */
    files: ReadonlyMap<string, Uint8Array>;
    /** Assets `.wasm` validados (metadados; os bytes estão em `files`). */
    wasm: readonly PkgWasmAsset[];
    /** Avisos para a tela de instalação (ex.: pacote sem assinatura). */
    warnings: string[];
    /** Texto do `README.md`, se houver, para mostrar ao instalar. */
    readme?: string;
}
/** Nome/caminho válido de asset `.wasm`: relativo com `/`, segmentos simples em ASCII e extensão `.wasm` minúscula. */
export declare function isValidWasmAssetName(name: string): boolean;
/** Confere a assinatura mágica `\0asm` e a versão 1. Devolve o motivo (ou `null` se o cabeçalho é válido). */
export declare function wasmHeaderIssue(bytes: Uint8Array): string | null;
/** Valida o texto do manifesto (mínimo do carregador). Campos desconhecidos não são repassados fora de `raw`. */
export declare function parseManifestText(text: string): PkgManifest;
/** Abre e valida um `.hestiapkg` (bytes do zip). Nada é executado. Lança `PkgError` ou `ZipReadError`. */
export declare function openPackage(bytes: Uint8Array, limits?: ZipReadLimits): Promise<OpenedPackage>;
/** Pasta de desenvolvimento já lida (caminho relativo → bytes): mesmas regras do zip, mesmos limites. */
export declare function openPackageFolder(files: readonly ZipEntryData[], limits?: ZipReadLimits): OpenedPackage;
