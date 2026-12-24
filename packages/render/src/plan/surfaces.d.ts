import { type MultiPolygon, type Vec2 } from '@hestia/geom';
import { type DetailLevel, type Discipline, type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import type { PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/** Ponto médio do contorno: o centro da caixa envolvente (onde se mede a cota da face superior de pisos e lajes). */
export declare function contourMid(polygon: MultiPolygon): Vec2;
/** Uma peça de piso ou laje pronta para pintar: as operações dela e o estilo da categoria. */
export interface SurfaceOps {
    ops: FloorOps;
    paint: PlanPaint;
}
/**
 * Pisos e lajes do nível na ordem de pintura da planta (decisão 0023 §3, P6): crescente pela cota da face superior no
 * ponto médio do contorno, então o mais alto desenha por último e não fica escondido atrás de um mais baixo. Empate:
 * a ordem da lista (lajes antes dos pisos, como antes), pois `sort` é estável. As paredes continuam por cima, fora daqui.
 */
export declare function floorAndSlabOps(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, hidden: ReadonlySet<Id> | undefined, paint: {
    floor: PlanPaint;
    slab: PlanPaint;
}, scale?: number, disciplina?: Discipline): SurfaceOps[];
