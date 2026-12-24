import type { Vec2 } from '@hestia/geom';
import type { SimboloPlanta2d } from '../vegetacao/catalogo.ts';
/** Geometria 2D do símbolo de uma planta: anéis fechados (copa, vaso) e traços abertos (folhas, tronco). */
export interface SimboloPlantaGeom {
    aneis: Vec2[][];
    tracos: Vec2[][];
    /** Raio da copa (m): metade do diâmetro real. */
    raio: number;
}
/**
 * Símbolo em planta pelo tipo de espécie, com o diâmetro REAL da copa: o maior raio do desenho é `copa / 2`. O giro
 * e a semente só mudam o detalhe (contorno irregular, folhas), nunca o diâmetro. Todos os tipos têm a marca do tronco.
 */
export declare function simboloPlanta(simbolo: SimboloPlanta2d, at: Vec2, copa: number, giro: number, semente: number): SimboloPlantaGeom;
/** Maior distância de um ponto do desenho ao centro (m): a conferência de que o diâmetro é o real. */
export declare function raioDoSimbolo(g: SimboloPlantaGeom, at: Vec2): number;
