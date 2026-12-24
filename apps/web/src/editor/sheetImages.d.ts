import { type Project } from '@hestia/model';
import type { SheetDrawList } from '@hestia/render';
import type { PdfSheet } from '@hestia/io';
/**
 * Imagens da prancha no PDF. O navegador só decodifica imagem de forma assíncrona, então o PDF (síncrono) usa as
 * imagens já decodificadas: `prepareSheetImages` as prepara antes de exportar e `pdfSheetOf` converte a lista de
 * desenho. Uma imagem que não estiver pronta (ou não decodificar) fica fora do PDF, sem derrubar a exportação.
 */
export interface DecodedImage {
    pixelsW: number;
    pixelsH: number;
    /** RGB de 8 bits, composto sobre o branco do papel. */
    rgb: Uint8Array;
}
/** Maior lado, em pixels, de uma imagem no PDF (mantém o arquivo leve). */
export declare const PDF_IMAGE_MAX_PX = 1024;
/** Registra uma imagem já decodificada (usado pelo preparo e pelos testes). */
export declare const registerDecodedImage: (src: string, img: DecodedImage) => void;
export declare const clearDecodedImages: () => void;
/** Todas as imagens que as pranchas do projeto desenham (logotipos de carimbo e imagens livres). */
export declare function sheetImageSources(p: Project): string[];
/** Decodifica as imagens das pranchas que ainda não estão prontas. Falha de uma imagem não impede as outras. */
export declare function prepareSheetImages(p: Project, decode?: (src: string) => Promise<DecodedImage>): Promise<void>;
/** Lista de desenho da prancha na forma que o PDF recebe (imagens como pixels). */
export declare function pdfSheetOf(list: SheetDrawList): PdfSheet;
/** Lê um arquivo de imagem do usuário e devolve um data URL PNG reduzido (maior lado `maxPx`). */
export declare function readImageFile(file: File, maxPx?: number): Promise<string>;
