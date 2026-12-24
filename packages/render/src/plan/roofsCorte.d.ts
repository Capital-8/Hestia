import { type Vec2 } from '@hestia/geom';
import { type ResolvedRoof, type ViewClass } from '@hestia/engine';
import type { Id } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import type { EspessurasDoTelhado } from './roofsTracos.ts';
import type { PlanTheme } from './types.ts';
/** Telhado cortado pelo plano da vista: o que ficou (abaixo do plano) e os trechos onde a superfície cruza o plano. */
export interface TelhadoCortado {
    roof: ResolvedRoof;
    corte: Array<[Vec2, Vec2]>;
}
/** Telhado inteiro de cada telhado cortado (para o que não depende do recorte, como a área real da etiqueta). */
export declare const telhadoOriginal: WeakMap<ResolvedRoof, ResolvedRoof>;
/**
 * Corta o telhado pelo plano de corte da planta: só a parte da superfície que está abaixo do plano é vista (como no
 * Revit), com a linha de corte onde a superfície cruza o plano. Null quando nada do telhado fica abaixo do plano.
 */
export declare function cortarTelhado(r: ResolvedRoof, cutZ: number): TelhadoCortado | null;
/**
 * Aplica o corte aos telhados classificados como `cut` (o plano atravessa a faixa de cotas do telhado). Os demais, e a
 * planta de cobertura, ficam como estão. Devolve os telhados a desenhar e os trechos da linha de corte.
 */
export declare function aplicarCorte(roofs: ResolvedRoof[], classes: ReadonlyMap<Id, ViewClass> | undefined, cutZ: number | undefined, planMode: boolean): {
    roofs: ResolvedRoof[];
    corte: Array<[Vec2, Vec2]>;
};
/** A linha de corte: onde a superfície do telhado cruza o plano, no peso de corte da categoria e na tinta do tema. */
export declare function linhaDeCorteOps(corte: Array<[Vec2, Vec2]>, theme: PlanTheme, esp: EspessurasDoTelhado): FloorOps;
