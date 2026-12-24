import type { ArmaduraBarra, ArmaduraFace, ArmaduraPapel, Id } from '@hestia/model';
import type { TipoElementoArmadura } from './paleta.ts';
/**
 * Tipos e geometria básica compartilhados pela projeção das armaduras na PLANTA (ver `planta.ts`).
 */
export interface PontoPlantaArmadura {
    x: number;
    y: number;
}
export interface PrimitivaPlantaBase {
    id: string;
    barraId?: string;
    elementoId: Id;
    elementoKind?: TipoElementoArmadura;
    papel: ArmaduraPapel;
    face?: ArmaduraFace;
    bitolaMm: number;
    material: string;
}
export interface PrimitivaPlantaLinha extends PrimitivaPlantaBase {
    tipo: 'linha';
    pontos: PontoPlantaArmadura[];
    fechada: boolean;
    /** Espessura nominal em metros na escala real (`bitolaMm / 1000`). */
    espessuraM: number;
    /** Contorno de peça (ex.: fuste da estaca) desenhado com traço neutro, não como barra. */
    contorno?: boolean;
    /** Papel especial do traço (cota de cobrimento neutra); ausente = barra colorida pela paleta. */
    traco?: 'barra' | 'contorno' | 'cota';
}
export interface PrimitivaPlantaDot extends PrimitivaPlantaBase {
    tipo: 'dot';
    x: number;
    y: number;
    /** Diâmetro nominal em metros na escala real (`bitolaMm / 1000`). */
    diametroM: number;
}
export type PrimitivaPlantaArmadura = PrimitivaPlantaLinha | PrimitivaPlantaDot;
export interface ChamadaPlantaArmadura {
    id: string;
    elementoId: Id;
    papel: ArmaduraPapel;
    at: PontoPlantaArmadura;
    texto: string;
}
export interface OpcoesProjecaoArmadurasPlanta {
    levelId: Id;
    /** Cota absoluta (m) do plano de corte da planta; ausente = nível + corte do intervalo de vista. */
    planoZ?: number;
    /** Teto de barras processadas (proteção contra modelos patológicos). */
    maxBarras?: number;
}
export interface ResultadoProjecaoArmadurasPlanta {
    primitivas: PrimitivaPlantaArmadura[];
    linhas: PrimitivaPlantaLinha[];
    dots: PrimitivaPlantaDot[];
    chamadas: ChamadaPlantaArmadura[];
    elementos: Id[];
    barrasProcessadas: number;
    avisos: string[];
    truncado: boolean;
}
export interface EstatisticasProjecaoPlantaArmadura {
    /** Geometrias montadas do zero. */
    geometrias: number;
    /** Chamadas que reaproveitaram a geometria da mesma vista. */
    geometriasReaproveitadas: number;
}
export declare const EPS = 0.00001;
export declare function limparPolilinha(pontos: readonly PontoPlantaArmadura[]): PontoPlantaArmadura[];
export declare function comprimento2D(pontos: readonly PontoPlantaArmadura[]): number;
export declare function projetarXY(barra: ArmaduraBarra): PontoPlantaArmadura[];
/** Eixo vertical da barra (segmento de maior variação em Z) e a cota média da barra. */
export declare function eixoVertical(barra: ArmaduraBarra): {
    x: number;
    y: number;
    zMin: number;
    zMax: number;
    zMedio: number;
} | null;
export declare function zMedioDaBarra(barra: ArmaduraBarra): number;
export declare function barraMaisProximaDeZ(barras: readonly ArmaduraBarra[], z: number): ArmaduraBarra | null;
export declare function extremosDoSegmento(pontos: readonly PontoPlantaArmadura[]): [PontoPlantaArmadura, PontoPlantaArmadura] | null;
export declare function caixaDePontos(pontos: readonly PontoPlantaArmadura[]): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
export declare function circulo(cx: number, cy: number, raio: number, lados?: number): PontoPlantaArmadura[];
