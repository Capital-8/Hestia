import type { ImportedModel } from './types';
/** Pixels RGBA 8 bits (sRGB), `width * height * 4` bytes, como o `getImageData` do canvas. */
export interface SmallImage {
    width: number;
    height: number;
    data: Uint8ClampedArray | Uint8Array;
}
/** Decodifica PNG/JPEG e devolve uma versao pequena (ate ~32 px de lado). Devolve null se nao for possivel. */
export type ImageDecoder = (bytes: Uint8Array, mime: string) => Promise<SmallImage | null>;
/**
 * Cor media de uma imagem, calculada em espaco LINEAR e devolvida em sRGB 0..1. Pixels quase transparentes pesam menos
 * (peso = alfa). Devolve null se a imagem nao tem pixels opacos.
 */
export declare function averageColor(img: SmallImage): [number, number, number] | null;
/** Decodificador do navegador/Worker (createImageBitmap + OffscreenCanvas). Em Node nao existe e devolve null. */
export declare const browserImageDecoder: ImageDecoder;
/**
 * Para cada material com textura, troca a cor de reserva do arquivo (no .skp costuma ser uma cor qualquer, por exemplo um
 * vermelho) pela COR MEDIA da imagem. Sem decodificador a cor fica como esta e o aviso e registrado uma vez.
 * Devolve quantos materiais mudaram.
 */
export declare function applyAverageTextureColors(model: ImportedModel, decode?: ImageDecoder): Promise<number>;
