import { type Grid } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import type { IfcPoint } from './ifcTypes.ts';
/** Trechos usados para amostrar um eixo em arco (`Grid.sag`): 16 dá erro de flecha < 1 mm em vãos usuais. */
export declare const ARC_SEGMENTS = 16;
/**
 * Pontos do eixo em planta. Grade reta ou multissegmento (`points`) sai como está; grade de dois pontos com `sag` vira a
 * polilinha que amostra o arco (16 trechos, pontas exatas). O IFC não tem arco de grade no formato que o importador do
 * Hestia lê (`IFCPOLYLINE`), então a amostragem é o caminho interoperável; a flecha é perdida na volta.
 */
export declare function axisPoints(g: Pick<Grid, 'points' | 'sag'>): IfcPoint[];
/** Família do eixo pelo nome: letra em U, número em V; o resto (fora do padrão) vai em W. */
export declare function axisFamily(name: string): 'U' | 'V' | 'W';
/**
 * Grades: um `IFCGRID` para o sistema de eixos do projeto, com um `IFCGRIDAXIS(AxisTag, AxisCurve, SameSense)` por grade
 * (`Grid.name` é o `AxisTag`) e o eixo em `UAxes` (letras), `VAxes` (números) ou `WAxes` (nomes fora do padrão), como os
 * exportadores IFC fazem. Os eixos vão em coordenadas de mundo; a grade é contida no edifício (é do projeto, não do
 * pavimento). O `GlobalId` do sistema sai da primeira grade, na ordem de criação.
 */
export declare function addGrids(c: IfcCtx): void;
