import { type Id, type Project, type Wall } from '@hestia/model';
import type { IfcPoint, IfcWallGeo } from './ifcTypes.ts';
export declare function wallAxis(w: Wall): IfcPoint | null;
/** Normal externa em planta: lado esquerdo de a→b, invertido por `flipped` (docs/05 §3). */
export declare function outwardNormal(w: Wall, u: IfcPoint): IfcPoint;
/**
 * Paredes externas: a face externa (lado esquerdo de a→b, invertido por `flipped`) é a que dá para fora. A parede é
 * externa quando, em pelo menos uma amostra do vão, o raio para fora não encontra outra parede do mesmo nível — fachada
 * dá para o vazio e divisória tem outra parede à frente. O modelo não guarda "interno/externo" e o io não importa o
 * motor, então a classificação é geométrica, sem depender do nome do tipo.
 */
export declare function externalWalls(p: Project, walls: readonly IfcWallGeo[]): Set<Id>;
/**
 * `IFCMATERIALLAYERSET` do tipo de parede, criado uma vez por tipo. As camadas saem na ordem do modelo (face externa →
 * interna), com material, espessura e nome; camada de espessura zero (membrana) não entra no conjunto.
 */
