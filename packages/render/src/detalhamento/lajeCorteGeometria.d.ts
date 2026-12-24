import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import { Pincel } from './pincel.ts';
import type { ContextoLaje } from './laje.ts';
import { type EixoCorte, type PlanoCorte } from './lajeCorte.ts';
/** Largura útil (mm de papel) das linhas de planta e corte na composição do detalhamento. */
export declare const LARGURA_MAX_CORTE_MM = 640;
interface BarraNoCorte {
    barra: BarraLocal;
    /** Perfil longitudinal no plano do corte: x já relativo ao início do corte (m), y = altura (m). */
    perfil?: Vec2[];
    /** Pontos de barras transversais cortadas: x relativo ao início do corte, y = altura. */
    pontos: Vec2[];
}
export interface ItemNoCorte {
    grupo: GrupoBarras;
    dir: EixoCorte;
    papel: 'barra' | 'barra-negativa';
    face: 'sup' | 'inf';
    raio: number;
    barras: BarraNoCorte[];
}
export interface Intervalo {
    a: number;
    b: number;
}
interface TrechoMapeado extends Intervalo {
    /** Início do trecho no desenho (coordenada x do corte, m). */
    x: number;
}
export interface LayoutCorte {
    quebrado: boolean;
    trechos: TrechoMapeado[];
    gapM: number;
    larguraM: number;
    contem: (s: number) => boolean;
    paraX: (s: number) => number;
}
export interface ApoioCorte {
    id: string;
    marca: string;
    tipo: 'viga' | 'pilar';
    s0: number;
    s1: number;
    z0: number;
    z1: number;
}
export declare function extrairBarrasNoCorte(c: ContextoLaje, plano: PlanoCorte): {
    itens: ItemNoCorte[];
    emendas: Intervalo[];
};
export declare function apoiosNoCorte(c: ContextoLaje, plano: PlanoCorte): ApoioCorte[];
export declare function planejarLayoutCorte(W: number, escala: number, eventos: readonly Intervalo[]): LayoutCorte;
/** Recorta uma polilinha (x, y) nos trechos mantidos e devolve os pedaços já mapeados para o desenho. */
export declare function recortarPolilinha(pts: readonly Vec2[], layout: LayoutCorte): Vec2[][];
export declare function pontoNoPerfil(pts: readonly Vec2[], frac: number): Vec2;
/** Círculo cheio no raio real da barra (sem o mínimo de legibilidade que encostaria na camada vizinha). */
export declare function pontoDoCorte(p: Pincel, centro: Vec2, raio: number, cor: string): void;
/** `N3 ø8 c/15`: a chamada da posição sem a quantidade e sem o comprimento. */
export declare function chamadaNoCorte(posicao: Parameters<typeof chamadaDaPosicao>[0], lang: Parameters<typeof chamadaDaPosicao>[1]): string;
export declare function cruzaSegmentos(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean;
export declare function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}, folga?: number): boolean;
export {};
