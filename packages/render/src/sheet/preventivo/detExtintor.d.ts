import { Desenho } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
/** Extintor em vista frontal: corpo vermelho, válvula, alavanca, manômetro e mangueira. Base em (cx, base). */
export declare function extintorFrente(d: Desenho, cx: number, base: number, diam: number, alt: number): void;
/** Extintor em vista lateral (a parede à esquerda): corpo, válvula, alavanca. Face posterior em x. */
export declare function extintorLado(d: Desenho, x: number, base: number, diam: number, alt: number): void;
/** Detalhe: extintor fixado na parede (vista frontal e corte). */
export declare function desenharExtintorParede(v: Record<string, number>, lang: Lang, d: Desenho): void;
/** Detalhe: extintor sobre suporte de piso, com cinta na parede, placa e área de piso demarcada. */
export declare function desenharExtintorPiso(v: Record<string, number>, lang: Lang, d: Desenho): void;
