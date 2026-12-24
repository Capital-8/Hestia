import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import type { Pincel } from './pincel.ts';
export interface PontoLegenda {
    x: number;
    y: number;
    bitolaMm: number;
    raio: number;
    pele?: boolean;
    /** Número da posição (N) da barra, quando a legenda deve dizer qual é. */
    numero?: number;
}
/** Legendas `n ø bitola` à direita de uma seção, uma por grupo, com líder curto e texto afastado para não colidir. */
export declare function legendarPontos(p: Pincel, pts: readonly PontoLegenda[], lang: Lang, xBorda: number, porBitola?: boolean): void;
/** Marca de nível: linha, triângulo cheio apontando para ela e o nome do nível. `lado` 1 escreve à direita, -1 à esquerda. */
export declare function marcaNivel(p: Pincel, x0: number, x1: number, y: number, nome: string, lado?: 1 | -1): void;
/** Linha de chamada com cotovelo: do ponto da barra ao texto (que fica à esquerda de `xTexto`, a linha de base em `yTexto`). */
export declare function chamadaComLider(p: Pincel, de: Vec2, xTexto: number, yTexto: number, texto: string): void;
/** Marca de corte genérica: haste saindo de `base` na direção `fora`, ressalto e seta na direção `seta`, com a letra do corte. */
export declare function marcaCorteGen(p: Pincel, base: Vec2, fora: Vec2, seta: Vec2, letra: string): void;
