import type { PecaResolvida } from '@hestia/engine';
import type { AlvoAlcasPeca, EixoAlca } from './alcasPeca.ts';
export interface CaixaMovel {
    min: [number, number, number];
    max: [number, number, number];
}
export type MedidaMovel = 'L' | 'P' | 'A';
/** Calcula o envolvente `[min, max]` em metros das peças sólidas (ou de todas, se só houver vazias). */
export declare function caixaDoMovel(pecas: readonly PecaResolvida[]): CaixaMovel | null;
/** Constrói o alvo para `VisualizadorFamilia.definirAlcasPeca` a partir da caixa do móvel. */
export declare function alvosDeAlcaDoMovel(caixa: CaixaMovel | null): AlvoAlcasPeca | null;
/** Mapeia o eixo do mundo 3D (`0` = X, `1` = Y, `2` = Z) ao parâmetro final do móvel. */
export declare function parametroDaAlcaDoMovel(eixo: EixoAlca): MedidaMovel;
export interface OpcoesMedidaMovel {
    shift: boolean;
    alt: boolean;
    min?: number;
    max?: number;
}
/** Nova medida total (mm) durante o arraste: grade 10 mm, Shift 1 mm, Alt livre, limitada a `[200, 4000]`. */
export declare function novaMedidaDoMovel(atualMm: number, deltaMm: number, opts: OpcoesMedidaMovel): number;
