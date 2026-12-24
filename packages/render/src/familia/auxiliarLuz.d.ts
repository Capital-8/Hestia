import type { FormaFonteDeLuz, TipoFonteDeLuz } from '@hestia/model';
import { Group, Object3D } from 'three';
/** Dados do auxiliar já em metros (o editor aplica fórmulas e converte mm antes de montar). */
export interface DadosAuxiliarLuz {
    tipo: TipoFonteDeLuz;
    posicao: readonly [number, number, number];
    direcao: {
        x: number;
        y: number;
        z: number;
    };
    /** Comprimento do cone/eixo (m). */
    alcanceM: number;
    conesGraus?: {
        interno: number;
        externo: number;
    };
    forma?: FormaFonteDeLuz;
    tamanhoMm?: {
        largura: number;
        altura?: number;
        raio?: number;
    };
}
type Ponto = [number, number, number];
export declare const SEGMENTOS_DO_AUXILIAR = 48;
export declare const COR_DO_AUXILIAR = 16756736;
/** Geometria do auxiliar por tipo. Pura e determinística (sem three para os pontos). */
export declare function segmentosDoAuxiliar(dados: DadosAuxiliarLuz): {
    externos: Array<[Ponto, Ponto]>;
    internos: Array<[Ponto, Ponto]>;
};
/** Grupo three.js do auxiliar, posicionado na fonte e alinhado ao feixe. Quem chama guarda e libera com `liberarAuxiliarLuz`. */
export declare function montarAuxiliarLuz(dados: DadosAuxiliarLuz): Group;
/** Libera geometrias e materiais do auxiliar (idempotente). */
export declare function liberarAuxiliarLuz(grupo: Object3D): void;
/** Tira `atual` de `raiz` (liberando-o) e monta o auxiliar de `dados` nela; devolve o novo grupo, ou `null` sem dados. */
export declare function trocarAuxiliarLuz(raiz: Object3D, atual: Group | null, dados: DadosAuxiliarLuz | null): Group | null;
export {};
