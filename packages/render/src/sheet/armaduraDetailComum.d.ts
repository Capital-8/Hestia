import type { ArmaduraDetailKind, ArmaduraPapel } from '@hestia/model';
import { corDaPrimitivaArmadura, projetarArmadurasDeElementos, type CaixaVista, type PlanoDeVista, type PrimitivaPlantaArmadura } from '../armaduras/index.ts';
export declare const INK = "#16181c";
export declare const PAD_M = 0.06;
export interface PontoDetalhe {
    x: number;
    y: number;
}
export type PrimitivaDetalhe = {
    tipo: 'linha';
    pontos: PontoDetalhe[];
    fechada: boolean;
    bitolaMm: number;
    cor: string;
    papel: ArmaduraPapel;
    neutro?: boolean;
} | {
    tipo: 'dot';
    x: number;
    y: number;
    bitolaMm: number;
    cor: string;
};
export interface DesenhoDetalhe {
    primitivas: PrimitivaDetalhe[];
    contornos: PontoDetalhe[][];
    chamadas: string[];
    caixa: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
}
export declare const corDaBarra: (papel: Parameters<typeof corDaPrimitivaArmadura>[0]["papel"], kind: ArmaduraDetailKind) => string;
export declare function caixaDePontos(pontos: readonly PontoDetalhe[]): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
} | null;
export declare function daPrimitivaPlanta(p: PrimitivaPlantaArmadura, kind: ArmaduraDetailKind, out: PrimitivaDetalhe[]): void;
export declare function daProjecao(p: ReturnType<typeof projetarArmadurasDeElementos>, kind: ArmaduraDetailKind, out: PrimitivaDetalhe[]): void;
export declare function plano(origem: readonly [number, number, number], direcao: readonly [number, number, number], normal: readonly [number, number, number], janela: CaixaVista, modo: 'corte' | 'elevacao'): PlanoDeVista;
