import { type Roof } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import type { IfcFlightGeo, IfcGeometry, IfcRampGeo } from './ifcTypes.ts';
/**
 * Tipo de laje (IfcSlabTypeEnum). A laje do Hestia sai como BASESLAB: o importador lê FLOOR como piso e só BASESLAB
 * (além de ROOF/LANDING/PAVEMENT) como laje — com FLOOR as lajes voltavam como pisos no round-trip.
 */
export declare const slabKindOf: (_typeName: string) => "BASESLAB";
/** Forma do telhado (IfcRoofTypeEnum): água única, duas águas, quatro águas; as demais formas saem como livre. */
export declare function roofKindOf(shape: Roof['shape']): string;
/** Pisos (.FLOOR.), lajes (.BASESLAB.) e forros (.CEILING.): um IFCSLAB/IFCCOVERING por elemento, com furos e camadas. */
export declare function addPlates(c: IfcCtx, geo: IfcGeometry): void;
/**
 * Telhados: IFCROOF (contido no pavimento) com uma IFCSLAB ROOF por água, agregada ao telhado e com as camadas do tipo.
 * Cada água é um prisma de faces planas: topo inclinado na cota da água e fundo paralelo, a espessura vertical das
 * camadas do tipo. O importador atual ainda lê `.ROOF.` como laje (`slabKind` por PredefinedType) e o IFCROOF como
 * genérico: a distinção de telhado nativo na volta depende do importador, não do exportador.
 */
export declare function addRoofs(c: IfcCtx, geo: IfcGeometry): void;
/** Comprimento do piso (TreadLength) do lance: passo mediano entre os centros dos degraus. */
export declare function flightTreadLength(fl: IfcFlightGeo): number | null;
/**
 * Tipo da escada (IfcStairTypeEnum) pela geometria: caracol, lance único reto e, com dois lances, reto (mesma direção),
 * em L (90°) ou em U (180°). Mais de dois lances fica NOTDEFINED.
 */
export declare function stairKindOf(s: IfcGeometry['stairs'][number]): string;
/**
 * Escadas: IFCSTAIR contido no pavimento de baixo, agregando um IFCSTAIRFLIGHT por lance (degraus, chegada e poste do
 * lance, em faces planas) e um IFCSLAB LANDING por patamar, contido no pavimento. Espelho, contagens e comprimento do
 * piso vão nos atributos do lance; o tipo da escada vem da geometria dos lances.
 */
export declare function addStairs(c: IfcCtx, geo: IfcGeometry): void;
/** Tipo do IFCRAMP pela forma e pelo número de lances. */
export declare function rampKindOf(shape: IfcRampGeo['shape'], flights: number): string;
/**
 * Rampas: IFCRAMP contido no pavimento de base, agregando um IFCRAMPFLIGHT por lance (prisma de topo inclinado) e um
 * IFCSLAB LANDING por patamar, contido no pavimento. O tipo do IFCRAMP segue a forma e o número de lances.
 */
export declare function addRamps(c: IfcCtx, geo: IfcGeometry): void;
