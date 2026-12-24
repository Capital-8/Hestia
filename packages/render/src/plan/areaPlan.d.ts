import { type Vec2 } from '@hestia/geom';
import type { ResolvedRoom } from '@hestia/engine';
import { type AreaPlan, type Id, type Project, type Room, type RoomTag } from '@hestia/model';
import { type FloorOps } from './floors.ts';
import type { PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
import { type Lang } from '../i18n.ts';
/** Ponto de referência do ambiente: override do modelo ou o centroide/polo do polígono resolvido. */
export declare function referenceAt(room: Room, resolved: ResolvedRoom): Vec2;
/** Diagonais de referência do ambiente, recortadas pelo polígono. */
export declare function referenceSegments(room: Room, resolved: ResolvedRoom): Array<{
    a: Vec2;
    b: Vec2;
}>;
/** Linhas de texto da etiqueta: nome na primeira, o resto na segunda (ou o que os campos pedirem). */
export declare function roomTagLines(p: Project, room: Room, r: ResolvedRoom, campos: Pick<RoomTag, 'fields' | 'custom'>): string[];
/** Caixa do bloco de texto em metros (para o halo e para o posicionamento automático). */
export declare function tagBoxModel(lines: readonly string[], scale: number): {
    w: number;
    h: number;
};
/**
 * Preenchimento, contorno e linhas de referência dos ambientes. Sem esquema de cores não há preenchimento
 * (a planta nasce em preto e branco); as diagonais atravessam o ambiente e se cruzam no ponto de referência.
 */
export declare function areaPlanRoomOps(p: Project, plan: AreaPlan, theme: PlanTheme, dark: boolean, scale: number, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, resolved: readonly ResolvedRoom[], selected?: ReadonlySet<Id>): FloorOps;
/** Etiquetas da planta (texto em duas linhas, halo e chamada). Desenhadas por cima das paredes. */
export declare function areaPlanTagOps(p: Project, plan: AreaPlan, scale: number, hidden: ReadonlySet<Id> | undefined, resolved: readonly ResolvedRoom[], hideRoomId?: Id, dark?: boolean, dimMm?: number): FloorOps;
/**
 * Fantasma do rótulo em arraste (planta de piso ou de área): desenha o bloco na posição do cursor, com
 * caixa tracejada e chamada. É uma camada leve, refeita a cada quadro sem refazer a geometria do nível.
 */
export declare function labelGhostOps(p: Project, levelId: Id, ghost: {
    roomId: Id;
    at: Vec2;
    rotation?: number;
}, scale: number, fields?: readonly RoomTag['fields'][number][], dark?: boolean): FloorOps;
/** Legenda de cores (só existe com esquema aplicado). */
export declare function areaPlanLegendOps(p: Project, plan: AreaPlan, scale: number, theme: PlanTheme, dark?: boolean): FloorOps;
/** Quadro de áreas da planta (número, nome, nível, categoria, área, %, perímetro, volume). */
export declare function areaPlanTableOps(p: Project, plan: AreaPlan, scale: number, dark?: boolean, lang?: Lang): FloorOps;
/** Todas as operações da planta de área: ambientes, referências, etiquetas, legenda e quadro. */
export declare function areaPlanOps(p: Project, plan: AreaPlan, theme: PlanTheme, dark: boolean, scale: number, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, resolved: readonly ResolvedRoom[], withFurniture?: boolean, lang?: Lang): FloorOps;
