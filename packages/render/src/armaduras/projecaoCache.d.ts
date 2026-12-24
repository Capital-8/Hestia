import type { CaixaVista, ModoVista, OpcoesProjecaoArmadura, PlanoDeVista, ResultadoProjecaoArmaduras } from './tipos.ts';
export interface EntradaProjecaoElemento {
    barraRef: unknown;
    quantidade: number;
    resultado: ResultadoProjecaoArmaduras;
}
export declare function lerEntradaProjecao(chaveElemento: object, chave: string): EntradaProjecaoElemento | undefined;
export declare function guardarEntradaProjecao(chaveElemento: object, chave: string, entrada: EntradaProjecaoElemento): void;
export declare function chaveProjecao(plano: PlanoDeVista, opts: OpcoesProjecaoArmadura): string;
export declare function mesclarProjecoes(resultados: readonly ResultadoProjecaoArmaduras[], caixa: CaixaVista, modo: ModoVista, avisosColeta: readonly string[], truncadoColeta: boolean): ResultadoProjecaoArmaduras;
