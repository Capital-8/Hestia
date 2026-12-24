import { type Footing, type Project } from '@hestia/model';
import { type ChamadaPlantaArmadura, type PrimitivaPlantaArmadura } from './plantaComum.ts';
export declare function primitivasDaSapata(project: Project, footing: Footing, out: {
    primitivas: PrimitivaPlantaArmadura[];
    chamadas: ChamadaPlantaArmadura[];
    avisos: string[];
}): void;
