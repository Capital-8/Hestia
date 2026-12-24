import { type GraphicsCategory, type Id, type Project } from '@hestia/model';
import { type ChamadaPlantaArmadura, type EstiloDetalhamentoConfig, type MapaCoresPapelArmadura, type PrimitivaPlantaArmadura } from '../armaduras/index.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
/**
 * Integração das armaduras na PLANTA: converte a projeção pura (`armaduras/planta.ts`) em operações do `PlanDrawList`.
 * Respeita o modo global (`off`/`sobrepor`/`isolar`), ocultação por elemento/categoria, cores por papel e a escala da vista
 * (peso de traço e mínimos em mm de papel). Tudo é memoizado por geometria e opções; pan/zoom não refazem nada.
 */
export type ModoArmadurasPlanta = 'off' | 'sobrepor' | 'isolar';
export interface ArmadurasPlantaOptions {
    modo: ModoArmadurasPlanta;
    /** Overrides de cor por papel; ausente = paleta compartilhada do 3D. */
    cores?: MapaCoresPapelArmadura;
    /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o padrão de detalhamento. */
    estiloDetalhamento?: EstiloDetalhamentoConfig;
}
/** Piso de legibilidade do circle do longitudinal/serviço em mm de papel (o diâmetro real da bitola continua no dado). */
export declare const DIAMETRO_MIN_PLANTA_MM = 0.8;
/** Piso em pixels de tela para o círculo no zoom distante. */
export declare const DIAMETRO_MIN_PX_PLANTA = 2;
/** Número de lados dos círculos preenchidos (dots) na planta. */
export declare const LADOS_DOT_PLANTA = 16;
/** Espessura neutra de cota/eixo em mm de papel (estilo único). */
export declare const TRACO_NEUTRO_MM: 0.13;
/** Espessura do contorno do concreto em mm de papel (estilo único). */
export declare const TRACO_CONTORNO_MM: 0.25;
/** Espessuras das barras em mm de papel (estilo único). */
export declare const TRACO_ESTRIBO_MM: 0.35;
export declare const TRACO_BARRA_MM: 0.6;
/** Corpo das chamadas de armadura em mm de papel (o mesmo das cotas). */
export declare const FONTE_CHAMADA_MM: 2;
export interface ArmadurasPlantaOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
export interface EntradaOpsArmadurasPlanta {
    project: Project;
    levelId: Id;
    /** Cota absoluta do corte da planta; ausente = padrão do nível. */
    planoZ?: number;
    /** Escala da vista (denominador: 50 = 1:50). */
    escala: number;
    /** Zoom atual (px/m), só para o `widthPx` de reserva no caminho CPU. */
    zoom: number;
    hidden?: ReadonlySet<Id>;
    /** Mapa de visibilidade das categorias (o mesmo de `PlanStyle.paint`): categoria oculta não desenha armadura. */
    categoriasOcultas?: ReadonlySet<GraphicsCategory>;
    cores?: MapaCoresPapelArmadura;
    /** Perfil "Estilo de detalhamento" (aditivo); ausente usa o padrão de detalhamento. */
    estiloDetalhamento?: EstiloDetalhamentoConfig;
    theme: PlanTheme;
    lang?: string;
}
export interface ResultadoOpsArmadurasPlanta extends ArmadurasPlantaOps {
    primitivas: number;
    chamadas: number;
}
export declare function zerarEstatisticasOpsPlanta(): void;
export declare function estatisticasOpsPlanta(): {
    montadas: number;
    reaproveitadas: number;
};
/** Converte primitivas/chamadas em fills/strokes/labels (sem filtros; o chamador já filtrou o que não entra). */
export declare function opsDePrimitivasPlanta(primitivas: readonly PrimitivaPlantaArmadura[], chamadas: readonly ChamadaPlantaArmadura[], opts: {
    escala: number;
    zoom: number;
    cores?: MapaCoresPapelArmadura;
    estiloDetalhamento?: EstiloDetalhamentoConfig;
    theme: PlanTheme;
}): ArmadurasPlantaOps;
declare function categoriasOcultasDePaint(paint: Partial<Record<GraphicsCategory, {
    visible?: boolean;
}>> | undefined): Set<GraphicsCategory>;
/**
 * Operações de armadura para a planta de um nível, com cache por geometria+opções da vista. O modo `off` não é chamado
 * aqui (o chamador o descarta antes). Ocultos por elemento/categoria são filtrados depois do cache da geometria.
 */
export declare function opsDeArmadurasDaPlanta(input: EntradaOpsArmadurasPlanta): ResultadoOpsArmadurasPlanta;
export { categoriasOcultasDePaint };
