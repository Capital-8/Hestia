import type { CaixaVista, OpcoesPickingArmadura, PrimitivaArmadura, PontoVista } from './tipos.ts';
/** Recorta uma lista de primitivas para uma janela (detalhe/zoom), preservando ids e ordem. */
export declare function recortarPrimitivas(primitivas: readonly PrimitivaArmadura[], caixa: CaixaVista): PrimitivaArmadura[];
/**
 * Picking simples por proximidade em metros de modelo: retorna a primitiva mais próxima dentro da tolerância
 * (padrão 2 cm). Considera o raio da bitola (dot) e a espessura (linha). Em empate, prefere a visível e a primeira
 * na ordem determinística da lista.
 */
export declare function primitivaNoPonto(primitivas: readonly PrimitivaArmadura[], ponto: PontoVista, opts?: OpcoesPickingArmadura): PrimitivaArmadura | null;
