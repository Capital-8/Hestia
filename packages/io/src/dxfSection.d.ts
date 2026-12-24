import type { DxfLayerStyle, GraphicsCategory, Id, Project } from '@hestia/model';
import type { DxfPoint, DxfPolygons } from './dxf.ts';
import type { DxfHatchEntity } from './dxfHatch.ts';
import { type DxfDoc, type DxfUnit } from './dxfDoc.ts';
import { type DxfNotes } from './dxfNotes.ts';
import { type Lang } from './i18n.ts';
/**
 * DXF do corte e da elevação (decisão 0015 §2.7). O desenho é (t, z), com z para cima; o peso da categoria na escala da
 * vista fica em `lineWeights`, que vira o 370 de cada camada no R2000. O io não conhece o motor: quem monta a geometria é o
 * app, que entrega os polígonos já visíveis e a categoria de cada um.
 */
/** Categoria de uma camada do corte/elevação e se o peso é o de corte ou o de projeção. */
export type DxfSectionRole = {
    category: GraphicsCategory;
    view: 'cut' | 'projection';
};
/**
 * Anel de um vão com contorno: vértices e o `bulge` de cada um (o arco até o próximo vértice; 0 = reta). Sai como polilinha
 * fechada com arcos nativos (código 42), sem tesselar.
 */
export interface DxfArcoRing {
    pts: DxfPoint[];
    bulges: number[];
}
/** Item do desenho: polígonos em (t, z) e a categoria gráfica que dá cor/peso à camada. */
export interface DxfSectionItem {
    category: GraphicsCategory;
    polygons: DxfPolygons;
    /** Vão com contorno: os anéis com arcos. Presente = sai no lugar de `polygons` (que segue igual para a tela). */
    arcos?: DxfArcoRing[];
    /** Espessura própria do item (370, centésimos de mm): divisas de camada da parede no corte, na camada comum. Ausente = a da camada. */
    lineWeight?: number;
}
/** Geometria do corte/elevação para o DXF. */
export interface DxfSectionGeometry {
    /** Regiões atravessadas pelo plano de corte (peso de corte). */
    cut: DxfSectionItem[];
    /** O que está além do plano, visível (peso de projeção). */
    beyond: DxfSectionItem[];
    /** Linhas soltas do que está além do plano (divisas entre águas do telhado: cumeeira, espigão, rincão), no peso de projeção. */
    lines?: Array<{
        category: GraphicsCategory;
        a: DxfPoint;
        b: DxfPoint;
    }>;
    /** Vãos visíveis: corte ou projeção, com a categoria porta/janela. */
    openings?: Array<DxfSectionItem & {
        cut: boolean;
    }>;
    /** Contorno externo do desenho (peso de corte da parede). */
    silhouette?: DxfPolygons;
    /**
     * Largura de linha de cada camada, em centésimos de mm (arredondada ao valor DXF válido). Quem monta preenche com
     * `sectionLineWeightsOf` (apps/web), na escala da vista; sai no código 370 da tabela LAYER.
     */
    lineWeights?: Partial<Record<string, number>>;
    /** Estilo por camada vindo da tabela editável do projeto; ausente = `dxfSectionLayerStyleOf`. */
    layerStyles?: Record<string, DxfLayerStyle>;
    /**
     * Anotações da vista no plano `(t,z)` (cotas, textos, detalhes e etiquetas), nas mesmas camadas da planta. Quem monta
     * preenche com `sectionNotesDxfOf`; ausente = o corte sai só com a geometria, como antes.
     */
    notes?: DxfNotes;
    /** Unidade de saída do arquivo; ausente = metros. A geometria (t, z) continua em metros. */
    units?: DxfUnit;
    /**
     * Terreno no corte (ficha X1): as linhas de `terreno_corte` do kernel em `(s, z)`, todas na camada `CORTE_TERRENO`. O solo cortado é fechado;
     * o perfil existente sai tracejado e a silhueta, aberta. Ausente = sem terreno (sem kernel pronto ou categoria oculta).
     */
    terrain?: DxfSectionPath[];
    /** Hachuras da faixa de solo no corte (mesma geometria da tela/prancha); a camada é a do terreno. */
    terrainHatches?: Array<Omit<DxfHatchEntity, 'layer'>>;
}
/** Polilinha do terreno no corte: pontos em `(s, z)` metros; fechada no solo cortado; `dashed` no perfil do terreno existente. */
export interface DxfSectionPath {
    pts: DxfPoint[];
    closed: boolean;
    dashed?: boolean;
}
/** Contorno externo do corte/elevação (união das regiões visíveis). */
export declare const DXF_SECTION_LAYER_SILHOUETTE = "CORTE_CONTORNO";
/** Linhas de nível: anotação, sem largura de linha (0). */
export declare const DXF_SECTION_LAYER_LEVELS = "CORTE_NIVEIS";
/** Camada de uma categoria no corte (`view = 'cut'`) ou na projeção (`view = 'projection'`). */
export declare function dxfSectionLayerOf(category: GraphicsCategory, view?: 'cut' | 'projection', lang?: Lang): string;
/** Categoria e papel de uma camada do corte/elevação; `annotation` para os níveis e as anotações; `undefined` para a camada 0. */
export declare function dxfSectionLineRoleOf(layer: string): DxfSectionRole | 'annotation' | undefined;
/** Nomes das camadas que `exportSectionDxf` põe na tabela (a base de `lineWeights`). */
export declare function dxfSectionLayersOf(geo: DxfSectionGeometry, lang?: Lang): string[];
/** Estilo padrão de uma camada do corte: cor da categoria (cinza na projeção), contínua e a espessura pedida. */
export declare function dxfSectionLayerStyleOf(layer: string, lineWeight?: number): DxfLayerStyle;
/**
 * Documento R2000 (AC1015) do corte ou da elevação: unidades em metros, z para cima. As camadas seguem a categoria
 * (`CORTE_PAREDE`, `CORTE_PISO`, …, `_PROJECAO` para o que está além) e o contorno externo vai em `CORTE_CONTORNO`. Cada
 * camada leva a largura de linha de `geo.lineWeights` (código 370, o que o R12 não guardava) e o estilo de `layerStyles`,
 * ou o padrão de `dxfSectionLayerStyleOf`.
 */
export declare function sectionDxfDocOf(geo: DxfSectionGeometry, lang?: Lang): DxfDoc;
/**
 * Corte ou elevação em DXF R2000 (AC1015): o `writeDxf2000` do documento de `sectionDxfDocOf`. Só a existência da vista é
 * conferida aqui (o io não conhece o motor): quem monta a geometria é o app.
 */
export declare function exportSectionDxf(project: Project, viewId: Id, geo: DxfSectionGeometry, lang?: Lang): string;
