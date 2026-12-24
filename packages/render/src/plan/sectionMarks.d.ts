import { type Vec2 } from '@hestia/geom';
import { type Id, type Project, type SectionMarkStyle } from '@hestia/model';
import { type PlanPaint } from './style.ts';
import type { Espessura, FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
/** Marca de corte ou elevação. `dashed` é a pré-visualização da ferramenta. */
export interface MarkSpec {
    a: Vec2;
    b: Vec2;
    /** Vértices intermediários da linha segmentada; ausente = linha reta. */
    vertices?: readonly Vec2[];
    label?: string;
    /** Número da prancha onde a vista está publicada; ausente = "-" dentro da bolha. */
    sheetLabel?: string;
    dashed?: boolean;
    elevation?: boolean;
    /** Desenha a linha da vista (padrão true). `false` = só a marca/pino, sem o traço que liga as pontas. */
    showLine?: boolean;
    /** Aparência configurada na vista; ausente = padrão. */
    mark?: SectionMarkStyle;
    selected?: boolean;
    /** Deslocamento do marcador ao longo da linha (m), calculado só no desenho; nunca gravado no projeto. */
    markerShift?: number;
}
export interface MarkOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
export interface MarkLook {
    color: string;
    /** Espessura do traço: em papel (a GPU aplica o zoom) ou em px. Ausente = 1,5 px (prévia), 1 px (elevação) ou 1,2 px. */
    espessura: Espessura;
    /**
     * Espessura do trecho do MEIO da linha, quando a tabela de penas separa as pontas (`espessura`) do meio (marca de corte:
     * pontas grossas, meio fino). Ausente = a linha toda com `espessura`.
     */
    espessuraMeio?: Espessura;
    /** Espessura da bolha e do texto (anotação) quando a tabela de penas separa as pontas da bolha. Ausente = `espessura`. */
    espessuraBolha?: Espessura;
    /** Corpo do texto em mm de papel. Ausente = o padrão do tipo de vista (`sectionMarkLookOf`). */
    fontMm: number;
    selectColor: string;
    /** Denominador da escala da vista (1:100 → 100). */
    scale: number;
}
/**
 * Linha de corte/elevação em planta: traço-ponto (corte) ou contínua (elevação), com seta curta em cada extremidade
 * apontando para o lado de visão (esquerda de a→b) e o rótulo nas pontas. A geometria nasce em mm de papel
 * (`sectionMarkGeometry`), então a marca tem o mesmo tamanho na tela e na prancha.
 */
export declare function sectionMarkOps(m: MarkSpec, theme: PlanTheme, look?: Partial<MarkLook>): MarkOps;
/**
 * Todas as marcas de cortes e elevações do projeto, para a planta. A categoria `annotation` manda na visibilidade,
 * cor e espessura; a vista selecionada sai na cor de seleção. O marcador de elevação que cai sobre um marcador ou uma
 * linha de corte desliza ao longo da própria linha de elevação (determinístico, só no desenho): a mesma geometria vale
 * para a tela, a prancha e o PDF, e o projeto não é alterado.
 */
export declare function sectionMarksOf(p: Pick<Project, 'views' | 'elements' | 'sheets'>, theme: PlanTheme, paint: PlanPaint, scale: number, selection?: Id[], opts?: {
    elevationLines?: boolean;
}): MarkOps;
