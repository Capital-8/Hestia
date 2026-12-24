import { type Component, type Project } from '@hestia/model';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';
export declare function temaDasRedes(theme: PlanTheme): PlanTheme;
/** Peça de instalação (tubo, duto, eletroduto, conexão, aparelho de rede). A louça segue como mobiliário, em cinza. */
export declare function ehDeInstalacao(p: Project, c: Component): boolean;
/** Linha própria das instalações na tabela de penas (espessura e cor); símbolo com peso definido na família mantém o dele. */
export declare function aplicarPenaDasRedes(strokes: StrokeOp[], inicio: number, pena: Espessura & {
    color?: string;
}): void;
/** Nome do sistema de cada elemento (árvore de sistemas, F7); o primeiro sistema que o contém vale. */
export declare function sistemaPorElemento(p: Project): Map<string, string>;
