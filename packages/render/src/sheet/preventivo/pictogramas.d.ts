import { Desenho } from './desenho.ts';
export type TipoPictograma = 'extintor' | 'hidrante' | 'recalque' | 'acionador' | 'saida' | 'voceAqui' | 'encontro';
/** Pincel em papel: 1 unidade local = 1 mm de papel, origem em (cx, cy). */
export declare const pincelDePapel: (cx: number, cy: number, dec?: "," | ".") => Desenho;
/** Desenha o pictograma centrado no pincel (origem local). `s` é o lado em mm de papel. */
export declare function desenharPictograma(d: Desenho, tipo: TipoPictograma, s: number): void;
/** Amostra do traço do caminho de saída (legenda): linha tracejada verde com ponta de seta. */
export declare function amostraDoCaminho(d: Desenho, comprimento: number): void;
