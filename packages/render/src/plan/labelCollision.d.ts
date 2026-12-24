import type { LabelOp } from './types.ts';
/**
 * Afasta rótulos que se sobrepõem (ArchiCAD: anti-colisão de etiquetas). Só se movem os rótulos de posição
 * automática (`auto`): a etiqueta que o usuário colocou fica onde ele pôs. Cada par que se cobre se afasta pelo eixo
 * de menor penetração. Função pura sobre a lista: devolve quantos rótulos foram movidos.
 */
export declare function separateAutoLabels(labels: LabelOp[], scale: number): number;
