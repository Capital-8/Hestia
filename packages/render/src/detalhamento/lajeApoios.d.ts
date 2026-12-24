import { type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { type CaixaTextoMm, Pincel } from './pincel.ts';
/** Folga máxima (m) entre a peça de apoio e a laje para a peça ser considerada encostada nela. */
export declare const FOLGA_APOIO_LAJE_M = 0.05;
export interface ApoioLaje {
    id: string;
    tipo: 'viga' | 'pilar';
    marca: string;
    secao: string;
    rotulo: string;
    /** Pegada da peça no projeto (viga: retângulo em torno do eixo; pilar: seção girada). */
    poligono: Vec2[];
}
export interface Retangulo {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Vigas e pilares do mesmo nível que encostam na laje (folga até 5 cm). */
export declare function apoiosDaLaje(project: Project, slab: Slab): ApoioLaje[];
/** Apoios que encostam em pelo menos uma das lajes da folha, sem repetição. */
export declare function apoiosDasLajes(project: Project, slabs: readonly Slab[]): ApoioLaje[];
export interface ApoioDesenhado {
    apoio: ApoioLaje;
    caixa: Retangulo;
}
/** Desenha a pegada dos apoios (com ruptura no recorte) e devolve o que foi desenhado, para rotular depois. */
export declare function desenharPecasDeApoio(p: Pincel, apoios: readonly ApoioLaje[], map: (q: Vec2) => Vec2, janela: Retangulo): ApoioDesenhado[];
/** Escreve marca e seção de cada apoio fora das peças, dos textos já postos e das áreas reservadas. */
export declare function rotularApoios(p: Pincel, desenhados: readonly ApoioDesenhado[], opts?: {
    fontMm?: number;
    evitar?: readonly Retangulo[];
}): CaixaTextoMm[];
