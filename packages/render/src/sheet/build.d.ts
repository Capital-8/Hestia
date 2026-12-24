import { type Id, type Project, type SheetViewport } from '@hestia/model';
import { type ResolvedLevel, type SectionResult } from '@hestia/engine';
import { type SheetDrawList, type SheetPoint, type SheetRect, type ViewportParts } from './types.ts';
import type { Lang } from '../i18n.ts';
/** Partes de uma vista pelo cache (ver `partsCache.ts`); `exact` não aceita deslocamento (saída idêntica ao cálculo direto). */
export declare function viewportPartsCached(p: Project, v: SheetViewport, lang: Lang, exact?: boolean): {
    parts: ViewportParts;
    shift: SheetPoint;
};
/** Prepara o cache de uma vista que ainda não está na prancha (ao arrastá-la do Navegador): o soltar vira acerto de cache. */
export declare function prefetchViewportParts(p: Project, v: SheetViewport, lang?: Lang): ViewportParts;
/** Camada de uma vista para a tela: o desenho do cache (sem copiar) e o deslocamento de papel a aplicar. */
export interface SheetLayer {
    id: Id;
    /** Recorte já na posição atual da caixa (mm de papel); null = sem recorte. */
    clip: SheetRect | null;
    /** Partes na coordenada do cache; somar `shift` para obter o papel. */
    parts: ViewportParts;
    shift: SheetPoint;
}
export interface SheetLayers {
    widthMm: number;
    heightMm: number;
    layers: SheetLayer[];
    /** Moldura, legendas e carimbo (já em papel). */
    furniture: ViewportParts;
}
/** Opções de montagem das camadas da prancha para a tela (permite resolver vistas 3D e cortes fora da thread principal). */
export interface BuildSheetLayersOpcoes {
    /** Se fornecido, substitui o cálculo síncrono de vistas 3D (devolve `null` enquanto calcula em 2º plano). */
    resolverVista3d?: (v: SheetViewport) => ViewportParts | null;
    /** Se fornecido, fornece cortes/elevações já calculados em 2º plano (`null` enquanto calcula; `undefined` usa cálculo síncrono). */
    resolverSecao?: (sectionId: Id) => SectionResult | null | undefined;
    /** Se fornecido, fornece níveis já resolvidos para vistas de planta (`null` enquanto calcula; `undefined` usa cálculo síncrono). */
    resolverNivel?: (levelId: Id) => ResolvedLevel | null | undefined;
    /** Máximo de vistas não cacheadas calculadas nesta chamada (permite montagem progressiva 1 por quadro). */
    limiteNovasVistas?: number;
}
/** Camadas da prancha para a tela (usa e alimenta o cache; mover uma vista não recalcula nenhum desenho). */
export declare function buildSheetLayers(p: Project, sheetId: Id, lang?: Lang, opcoes?: BuildSheetLayersOpcoes): SheetLayers | null;
/**
 * Lista de desenho de uma prancha em mm de papel (decisão 0022): cada vista num grupo recortado à sua caixa e, por
 * último, a moldura, as legendas e o carimbo. Prancha inexistente: null. Usa o cache só com acerto na mesma posição
 * (o PDF e o DXF saem idênticos ao cálculo direto).
 */
export declare function buildSheetDrawList(p: Project, sheetId: Id, lang?: Lang): SheetDrawList | null;
/** Lista de desenho a partir das camadas (para quem precisa das coordenadas de papel: encaixe, Alinhar e Mover). */
export declare function drawListOfLayers(l: SheetLayers): SheetDrawList;
/** Como `drawListOfLayers`, mas os grupos só são montados no primeiro acesso (quem só desenha na tela nunca paga a cópia). */
export declare function lazyDrawListOfLayers(l: SheetLayers): SheetDrawList;
/** Cópia das partes deslocada em mm de papel; com deslocamento zero devolve o próprio objeto. */
export declare function shiftedParts(parts: ViewportParts, shift: SheetPoint): ViewportParts;
