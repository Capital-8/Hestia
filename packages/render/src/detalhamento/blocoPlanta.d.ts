import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoSapata } from './sapataContexto.ts';
/** Camada de armadura desenhada numa planta própria do bloco. `todas` reúne o que existir (compatibilidade). */
export type CamadaBloco = 'arranque' | 'tirante' | 'estribo' | 'todas';
export declare function camadaDoGrupo(g: {
    posicao: {
        papel: string;
    };
}): Exclude<CamadaBloco, 'todas'>;
/** Planta do bloco sobre estacas 1:25: contorno, estacas em círculo, pilar, cotas, marcas A/B e UMA camada de armadura. */
export declare function desenharPlantaBloco(c: ContextoSapata, camada?: CamadaBloco, id?: string): DesenhoDetalhe;
