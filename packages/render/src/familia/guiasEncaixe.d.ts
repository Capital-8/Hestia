import * as THREE from 'three';
export type EixoGuia = 0 | 1 | 2;
export type Segmento = [[number, number, number], [number, number, number]];
export interface GuiaVisual {
    eixo: EixoGuia;
    tipo: 'encosta' | 'alinha';
    /** Coordenada final da face no eixo, em metros. */
    posicaoM: number;
}
export interface CaixaVisual {
    min: readonly [number, number, number];
    max: readonly [number, number, number];
}
/** Conversão mm → m (divisão direta, sem `-0`). */
export declare function mmParaMetros(mm: number): number;
/** A guia 'alinha' é tracejada; a 'encosta' é linha cheia. */
export declare function ehTracejada(tipo: GuiaVisual['tipo']): boolean;
/**
 * Quatro arestas do contorno da face: o retângulo no plano perpendicular a `eixo` em `posicaoM`, cobrindo a caixa nos
 * outros dois eixos. Cada aresta é um par de pontos (início, fim), em metros.
 */
export declare function arestasDaGuia(eixo: EixoGuia, posicaoM: number, caixa: CaixaVisual): Segmento[];
/** Guias do encaixe no visualizador: `definirGuias` troca as guias atuais; `limpar` as remove (sem liberar o grupo). */
export declare class GuiasEncaixe {
    private readonly grupo;
    private readonly materialSolido;
    private readonly materialTracejado;
    private geometrias;
    private destruido;
    constructor(raiz: THREE.Object3D);
    /** Mostra as guias sobre a caixa (metros). Caixa null ou lista vazia esconde tudo. */
    definirGuias(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void;
    /** Remove as guias e libera as geometrias delas (os materiais são compartilhados e ficam até `destruir`). */
    limpar(): void;
    destruir(): void;
}
