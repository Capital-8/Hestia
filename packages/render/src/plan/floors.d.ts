import { type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { type ElementJunction, type ResolvedFloor } from '@hestia/engine';
import { type DetailLevel, type Discipline, type Id, type Project, type ResolvedUnits } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type PlanPaint } from './style.ts';
import type { Espessura, FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
export interface FloorOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Linha da membrana de piso ou laje: o contorno (furos incluídos), fino e tracejado, como a membrana da parede (decisão 0023 §5). */
export declare function membraneLineOps(polygon: MultiPolygon, theme: PlanTheme, pen?: Espessura): StrokeOp[];
/** Área nas unidades do projeto, com o número de casas pedido, como nas demais etiquetas da planta. */
export declare const fmtArea: (u: ResolvedUnits, a: number, digits: number) => string;
/**
 * Ponto para a etiqueta do piso: o centroide do maior polígono se cair dentro dele (furos incluídos). Se cair fora
 * (piso em L, por exemplo), usa o meio do maior trecho interno na mesma altura.
 */
export declare function labelPoint(m: MultiPolygon): Vec2 | null;
/**
 * Pisos do nível na planta (D1). O piso fica atrás das paredes (decisão 0006): preenchimento com a cor do material
 * da camada de topo, mais claro que o das paredes; hachura em médio/fino com zoom suficiente (no fino, sempre);
 * contorno fino de 1 px com os furos. No grosseiro só o preenchimento chapado. Com etiquetas ligadas, o código do
 * tipo e a área no centroide.
 */
export declare function floorFills(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, hidden?: ReadonlySet<Id>, paint?: PlanPaint, scale?: number, disciplina?: Discipline): FloorOps;
/**
 * Operações de um piso (preenchimento, contorno, etiqueta). `floorFills` as junta; a planta as ordena pela cota. Com a
 * junção resolvida (`el.cut`, decisão 0023 §3, P7b), o preenchimento e o contorno são a região que o piso ocupa depois
 * do recorte; sem corte, o contorno do piso, como antes.
 */
/** Tamanho da fonte das etiquetas de piso e laje em mm de papel (mesmo padrão dos ambientes). */
export declare const SURFACE_TEXT_MM = 1.6;
export declare function floorOpsOf(p: Project, f: ResolvedFloor, theme: PlanTheme, dark: boolean, detail: DetailLevel, _v: Viewport, paint: PlanPaint, el?: ElementJunction, scale?: number, disciplina?: Discipline): FloorOps;
/** Junta operações de várias peças, na ordem dada (a ordem dos preenchimentos é a de pintura). */
export declare function concatOps(list: FloorOps[]): FloorOps;
/** Peça de piso, laje ou telhado para destaque: id e contorno em planta (furos incluídos); `area` substitui a área em planta (telhado: real). */
export interface OutlinedPart {
    id: Id;
    polygon: MultiPolygon;
    area?: number;
    /** Quais vértices do anel recebem quadradinho de alça; ausente = todos (telhado em arco mostra só os cantos lógicos). */
    grips?: (ring: Ring) => boolean[];
}
/**
 * Destaque de seleção e de hover de peças (pisos e lajes): azul translúcido; selecionado ganha contorno de 2 px,
 * quadradinhos nos vértices e, quando `areaLabel` está ligado, a área no centroide (a etiqueta de tipo já a mostra
 * com as etiquetas ligadas). `grips` desliga só os quadradinhos: a planta de área mantém o destaque e o contorno, mas
 * não oferece alça de elemento de modelo.
 */
export declare function outlineSelectionOps(parts: OutlinedPart[], selection: Id[], hover: Id | null, areaLabel: boolean, theme: PlanTheme, u: ResolvedUnits, _v?: Viewport, grips?: boolean): FloorOps;
/** Destaque dos pisos do nível (D1). */
export declare function floorSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, hidden?: ReadonlySet<Id>, grips?: boolean): FloorOps;
/** Pisos do nível abaixo, como referência apagada (D4): mesma linguagem do subpavimento das paredes. */
export declare function belowFloorOps(floors: Array<Pick<ResolvedFloor, 'polygon'>>, theme: PlanTheme): FloorOps;
