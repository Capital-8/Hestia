import { type EspecieVegetacao, type IdadeVegetacao } from './catalogo.ts';
import { type SlotVegetacao } from './gerador.ts';
export interface CenaSnapshotVegetacao {
    contract: 'render-scene/1.3';
    projectId: string;
    projectName: string;
    revision: number;
    units: {
        length: 'm';
        angle: 'rad';
    };
    axes: {
        up: 'z';
        handedness: 'right';
        east: 'x';
        north: 'y';
    };
    sceneHash: {
        algo: 'sha256';
        value: string;
    };
    entities: Array<Record<string, unknown>>;
    materials: Array<Record<string, unknown>>;
    textures: Array<Record<string, unknown>>;
    lights: Array<Record<string, unknown>>;
    camera: Record<string, unknown>;
    terrain: {
        entityId: string | null;
        planeFallback: {
            color: string;
            roughness: number;
        };
    };
    visibility: {
        mode: 'all';
        hiddenLevels: string[];
        hiddenCategories: string[];
    };
    overrides?: Record<string, {
        params: Record<string, unknown>;
    }>;
}
export declare function registrarMateriaisEspecie(sp: EspecieVegetacao, materials: Array<Record<string, unknown>>, textures: Array<Record<string, unknown>>, texVistas: Set<string>, matVistas: Set<string>): Record<SlotVegetacao, string>;
export declare function criarCenaEstudioEspecie(especieId: string, opts?: {
    variacao?: number;
    idade?: IdadeVegetacao;
    distanciaM?: number;
    tintHex?: string;
    comGrama?: boolean;
}): CenaSnapshotVegetacao;
