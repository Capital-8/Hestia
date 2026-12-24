import type { Vec2 } from '@hestia/geom';
import type { PapelTraco } from './estilo.ts';
import type { Pincel } from './pincel.ts';
/** Verdadeiro quando todo o traço `a` (vértices e meios dos segmentos) corre a menos de `tol` do traço `b`. */
export declare function tracoCoberto(a: readonly Vec2[], b: readonly Vec2[], tol: number): boolean;
/**
 * Barras em profundidades diferentes que caem quase na mesma linha de uma vista viravam um traço duplo ou uma faixa
 * grossa: aqui só a primeira é desenhada quando a seguinte corre a menos de 1,5 mm de papel dela (mesma família). A
 * quantidade continua na chamada, que vem da posição.
 */
export declare class LinhasUnicas {
    private readonly p;
    private readonly tolMm;
    private readonly desenhadas;
    constructor(p: Pincel, tolMm?: number);
    linha(papel: PapelTraco, pts: readonly Vec2[], opts?: {
        mm?: number;
        cor?: string;
    }): boolean;
}
/** Traço interrompido (arestas escondidas): segmento dividido em tracinhos de `tracoMm` com vãos de `vaoMm`. */
export declare function tracejado(p: Pincel, papel: PapelTraco, a: Vec2, b: Vec2, tracoMm?: number, vaoMm?: number, mm?: number): void;
