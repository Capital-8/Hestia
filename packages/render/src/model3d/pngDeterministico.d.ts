/**
 * PNG determinístico a partir de RGBA (MATERIAL-UNICO §3, B3.4).
 *
 * As texturas procedurais (B3.5) precisam chegar ao sidecar como bytes, e os bytes não podem depender do motor nem da
 * versão da plataforma: nada de `CompressionStream`, nada de compressão. O PNG leva UM IDAT com zlib em blocos
 * **armazenados** (sem compressão), CRC-32 e Adler-32 próprios — a mesma entrada dá exatamente os mesmos bytes aqui e em
 * qualquer outro lugar. O alfa é preservado (o render o descarta depois, mas o PNG é válido como imagem).
 */
/**
 * Codifica RGBA (8 bits por canal, `largura × altura × 4` bytes, linha a linha) em PNG determinístico:
 * assinatura, IHDR (8 bits, RGBA), UM IDAT com zlib sem compressão e IEND. Cada linha leva o filtro 0 (None).
 * Lança `Error` para dimensões inválidas ou tamanho de `rgba` diferente de `largura × altura × 4`.
 */
export declare function codificarPngRgba(largura: number, altura: number, rgba: Uint8Array | readonly number[]): Uint8Array;
