import type { PlanOps } from './types.ts';
/**
 * Quanto da cor some no fundo nos preenchimentos: 0 = cor original, 1 = só o fundo. O resto do desenho fica num cinza
 * claro, ainda legível como referência (era 0,88, que sumia com a planta).
 */
export declare const DIM_AMOUNT = 0.6;
/**
 * Traços finos (1 px, antialiasing) e hachura perdem mais contraste que um preenchimento do mesmo valor; por isso
 * esmaecem só esta fração do valor dos preenchimentos, e a planta continua legível para posicionar o perímetro.
 */
export declare const DIM_STROKE_RATIO = 0.65;
/**
 * Valor efetivo do esmaecimento, num só ponto. Os testes de navegador (`?debug=1`) podem definir
 * `window.__hestiaDimAmount` para comparar valores numa mesma construção; fora disso vale `DIM_AMOUNT`.
 */
export declare function dimAmount(): number;
/** Cor em cinza (luminância) misturada com o fundo; cores que não são hexadecimais passam sem mudança. */
export declare function dimColor(color: string, bg: string, amount?: number): string;
/**
 * Desenho da planta em tom cinza bem claro, como o Revit faz enquanto se desenha o perímetro: o esboço (que não passa
 * por aqui) fica em cor cheia e se destaca. Só as cores mudam; a geometria e os limiares de zoom ficam como estão.
 */
export declare function dimPlanOps(o: PlanOps, bg: string, amount?: number): PlanOps;
