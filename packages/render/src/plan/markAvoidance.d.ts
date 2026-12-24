import { type Vec2 } from '@hestia/geom';
import type { SectionMarkGeometry } from '@hestia/model';
/** Círculo de uma marca (bolha), em metros de desenho. */
interface Circle {
    c: Vec2;
    r: number;
}
/** Polígono de uma marca (bandeira/pino), em metros de desenho. */
type Poly = readonly Vec2[];
/** Formas que o afastamento move: bolhas e bandeiras/pinos da marca. */
export interface MovingMark {
    circles: Circle[];
    polygons: Poly[];
}
/** Formas fixas que o marcador de elevação não pode cobrir: bolhas, bandeiras, pinos e traços da linha de corte. */
export interface MarkObstacle {
    circles: Circle[];
    polygons: Poly[];
    segments: Array<readonly [Vec2, Vec2]>;
}
/** Geometria visível do marcador (a linha de elevação fica de fora: ela continua no lugar). */
export declare function movingMarkOf(g: SectionMarkGeometry): MovingMark;
/** Geometria visível de uma marca de corte/elevação inteira, como obstáculo. */
export declare function obstacleOf(g: SectionMarkGeometry): MarkObstacle;
/**
 * Acha o menor deslocamento ao longo da linha de elevação (`u`, em metros) que tira o marcador de cima de qualquer
 * obstáculo (marcador ou linha de corte). Determinístico: testa distâncias crescentes, começando pelo sentido de a→b.
 * Sem colisão, devolve 0. `maxShift` limita o deslocamento para o marcador não sair da linha da elevação.
 */
export declare function findMarkerShift(mark: MovingMark, obstacles: readonly MarkObstacle[], u: Vec2, maxShift: number, mPerMm: number): number;
export {};
