import type { Vec2 } from '@hestia/geom';
import type { Pincel } from './pincel.ts';
/** Caixa ocupada por um texto já escrito (unidades do desenho), para as anotações não se sobreporem. */
export interface CaixaTexto {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    texto: string;
}
export declare const caixaDoTexto: (p: Pincel, x: number, y: number, texto: string, fontMm: number) => CaixaTexto;
export declare const cruzaTexto: (p: Pincel, c: CaixaTexto, outras: readonly CaixaTexto[]) => boolean;
/**
 * Marca o ângulo de uma dobra: arco entre o prolongamento da barra e a perna, mais o valor do ângulo. Com `ocupado`, o
 * valor procura um lugar livre ao longo da bissetriz; sem lugar, o mesmo valor já escrito ali perto basta.
 */
export declare function arcoDeAngulo(p: Pincel, v: Vec2, extDir: Vec2, legDir: Vec2, angulo: number, texto?: string, ocupado?: CaixaTexto[]): void;
