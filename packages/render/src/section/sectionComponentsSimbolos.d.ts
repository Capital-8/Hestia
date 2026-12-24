import type { Vec2 } from '@hestia/geom';
import { type DetalhePlanta } from '@hestia/engine';
import { type Component, type ConjuntoSimbolos, type PlanoSimbolo, type Project } from '@hestia/model';
import type { LabelOp, StrokeOp } from '../plan/types.ts';
export interface SimbolosDeCorte {
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Plano do símbolo que vale para esta linha, ou `null` quando a linha é oblíqua aos eixos. */
export declare function planoDaLinha(a: Vec2, b: Vec2): {
    plano: PlanoSimbolo;
    d: Vec2;
} | null;
/**
 * Símbolos de um componente na linha de corte/elevação `a`→`b`, já em (t, z) do corte. `largura` é o traço da categoria de
 * componentes (o mesmo estilo que a build já usa para os símbolos). Um símbolo sai só se algum ponto cai no vão t [0, comprimento].
 */
export declare function simbolosDoCorte(p: Project, c: Component, linha: {
    a: Vec2;
    b: Vec2;
}, cor: string, largura: {
    widthPx: number;
    papel?: StrokeOp['papel'];
}, detalhe: DetalhePlanta, conjunto?: ConjuntoSimbolos, escala?: number): SimbolosDeCorte;
