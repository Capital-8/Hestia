import { type Dimension, type DimTick, type ElementTag, type Id, type Project, type DetailRegion } from '@hestia/model';
import type { DxfPoint } from './dxf.ts';
import type { DxfTextEntity } from './dxfDoc.ts';
import { type DxfHatchEntity } from './dxfHatch.ts';
/** Camadas das anotações da planta (decisão 0019): cotas em LINE e TEXT; textos livres em TEXT. */
export declare const DXF_LAYER_COTAS = "COTAS";
export declare const DXF_LAYER_TEXTOS = "TEXTOS";
export declare const DXF_LAYER_DETALHE = "DETALHE";
export declare const DXF_LAYER_ETIQUETAS = "ETIQUETAS";
export interface DxfNoteText {
    at: DxfPoint;
    text: string;
    /** Altura em metros de desenho (já na escala da vista). */
    height: number;
    /** Graus, anti-horário. */
    rotation: number;
    layer: string;
}
/** Anotações do nível para o DXF: linhas de cota (camada `COTAS`) e textos (`COTAS` para o valor, `TEXTOS` para o livre). */
export interface DxfNotes {
    lines: Array<[DxfPoint, DxfPoint]>;
    texts: DxfNoteText[];
    otherLines?: Array<{
        a: DxfPoint;
        b: DxfPoint;
        layer: string;
    }>;
    /** Polilinhas fechadas das anotações (contorno da etiqueta em círculo/hexágono/retângulo), na camada dada. */
    polylines?: Array<{
        pts: DxfPoint[];
        closed: boolean;
        layer: string;
    }>;
    /** Contornos das regiões preenchidas (externo e furos), como polilinhas fechadas na camada de detalhe. */
    regions?: DxfPoint[][];
    /** Hachuras das regiões preenchidas (entidade HATCH). Em metros de desenho, já na escala da vista. */
    hatches?: Array<Omit<DxfHatchEntity, 'layer'>>;
}
/**
 * Contorno da etiqueta (círculo/hexágono/retângulo) no DXF, em metros de desenho, centrado no ponto do texto e girado
 * pela orientação da etiqueta. Mesma aproximação de tamanho do desenho na prancha (`convert.ts`), para o contorno da
 * família de esquadria sair também no DXF (antes só o texto saía).
 */
export declare function tagBadgePolyline(p: Project, tag: Pick<ElementTag, 'at' | 'orientation' | 'familyId' | 'property'>, value: string, mPerMm: number): {
    pts: DxfPoint[];
    closed: boolean;
    layer: string;
} | null;
/** Marcas de ponta da cota no DXF (traço/ponto/seta), na escala da vista. Exportada para o DXF do corte/elevação. */
export declare function dimensionMarks(a: DxfPoint, b: DxfPoint, slash: Array<[DxfPoint, DxfPoint]>, style: DimTick | undefined, mPerMm: number): Array<[DxfPoint, DxfPoint]>;
/**
 * Cotas de uma vista no DXF, com o estilo da família de cada cota (ou o global) e na escala da vista: as mesmas folgas,
 * marcas e convenção de leitura do desenho, e o valor formatado pela família. Geometria em metros de desenho. `levelId`
 * só serve às cotas angulares (a referência de parede da planta); no corte/elevação a geometria já vem resolvida.
 */
export declare function dimensionLinesDxfOf(p: Project, levelId: Id | null, dims: readonly Dimension[], scale: number, out: DxfNotes): void;
/** Texto de uma etiqueta de elemento (o mesmo valor da tela), ou vazio quando o hóspede sumiu. Planta e corte/elevação. */
export declare function tagValueText(p: Project, tag: ElementTag): string;
/**
 * Anotações do nível em metros de desenho. `scale` é o denominador da vista (1:100 → 100): 1 mm de papel = scale/1000 m.
 * Quem chama decide a visibilidade da categoria (a geometria sai inteira aqui). `planId` (decisão 0060 §7): planta de
 * disciplina resolvida neste nível sai só com as anotações dela; ausente ou que não resolve = as do nível, como antes.
 */
export declare function notesDxfOf(p: Project, levelId: Id, scale: number, planId?: Id): DxfNotes;
/**
 * Regiões preenchidas no DXF: o contorno de cada uma (externo e furos) e a HATCH do tipo (fundo sólido e hachura, com o
 * passo em mm de papel na escala da vista e o ângulo do tipo). A Máscara não tem HATCH (ela só esconde o modelo na tela).
 */
export declare function regionsDxfOf(p: Project, regions: readonly DetailRegion[], scale: number): Pick<DxfNotes, 'regions' | 'hatches'>;
/**
 * Texto para o grupo 1 do DXF: o que não é ASCII visível vira `\U+XXXX`. O AutoCAD lê o R2000 (AC1015) em página de código legada (com
 * `$DWGCODEPAGE` da página 1252), então o UTF-8 cru sairia como dois caracteres por acento; e uma quebra de linha no valor
 * partiria o par código/valor do arquivo. O `\U+XXXX` é lido por todas as versões do AutoCAD.
 */
export declare function dxfEscapeText(text: string): string;
/** Entidade TEXT do documento R2000 para uma anotação: centrada no ponto (72 = 1 e 73 = 2), o escritor escapa o texto. */
export declare function dxfTextEntity(t: DxfNoteText): DxfTextEntity;
