/**
 * Topo de parede com perfil (anexada ao telhado, ao piso ou editada à mão): a pegada exata da junção extrudada até a
 * altura máxima e recortada, trecho a trecho do perfil, por um semiespaço sobre o plano do topo
 * (`IfcBooleanClippingResult` DIFFERENCE + `IfcPolygonalBoundedHalfSpace`, representação `Clipping`).
 *
 * É o modo como os programas BIM escrevem uma parede anexada ao telhado: sem o recorte, o oitão sobe até o ponto mais
 * alto e atravessa o telhado dos dois lados. Cada trecho do perfil vira um plano que contém a horizontal perpendicular
 * ao eixo, e o semiespaço é limitado ao trecho (as pontas se estendem para fora da parede, sem deixar sobra).
 */
import type { IfcCtx, IfcStorey } from './ifcCtx.ts';
import type { IfcPolygon, IfcWallGeo } from './ifcTypes.ts';
import { type Wall } from '@hestia/model';
/**
 * Sólidos da parede com o topo recortado pelo perfil resolvido (`g.topProfile`), um por pegada. `extrude` escreve o prisma
 * da pegada até a altura máxima. Devolve `null` quando o topo é plano (nada a recortar) ou a parede não tem eixo.
 */
export declare function wallTopClipSolids(c: IfcCtx, st: IfcStorey, wall: Wall, g: IfcWallGeo, extrude: (footprint: IfcPolygon) => number): number[] | null;
