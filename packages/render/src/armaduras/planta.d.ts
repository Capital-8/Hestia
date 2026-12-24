import { type Project } from '@hestia/model';
import { type EstatisticasProjecaoPlantaArmadura, type OpcoesProjecaoArmadurasPlanta, type ResultadoProjecaoArmadurasPlanta } from './plantaComum.ts';
export type { ChamadaPlantaArmadura, EstatisticasProjecaoPlantaArmadura, OpcoesProjecaoArmadurasPlanta, PontoPlantaArmadura, PrimitivaPlantaArmadura, PrimitivaPlantaBase, PrimitivaPlantaDot, PrimitivaPlantaLinha, ResultadoProjecaoArmadurasPlanta, } from './plantaComum.ts';
export declare function zerarEstatisticasProjecaoPlantaArmadura(): void;
export declare function estatisticasProjecaoPlantaArmadura(): EstatisticasProjecaoPlantaArmadura;
/**
 * Projeta as armaduras de um nível na planta. Resultado memoizado por projeto/nível/plano de corte (o projeto é imutável);
 * edições preservam o cache por elemento das barras, então só o que mudou é regerado.
 */
export declare function projetarArmadurasPlanta(project: Project, opts: OpcoesProjecaoArmadurasPlanta): ResultadoProjecaoArmadurasPlanta;
