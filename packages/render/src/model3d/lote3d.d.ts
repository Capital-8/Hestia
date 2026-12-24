import type { MalhaTerreno } from '@hestia/engine';
import { type Id, type Lot, type Project } from '@hestia/model';
/**
 * Linha de divisa do lote na vista 3D de trabalho: uma linha fina, de cor de anotação, que acompanha a superfície do
 * terreno ao longo do contorno do lote. Não é sólido nem parede: um `LineSegments` fora do export de cena do render.
 * A cota de cada amostra vem da malha de superfície do terreno (`MalhaTerreno`); sem terreno ou sem kernel, a linha fica
 * na cota do nível do lote.
 */
/** Passo máximo de amostragem ao longo do contorno (m): acompanha rampas, degraus e plataformas do terreno. */
export declare const PASSO_AMOSTRAGEM_LOTE = 0.5;
/** Levantamento mínimo acima da superfície (m), para a linha não concorrer com as faces do terreno (z-fighting). */
export declare const LEVANTAMENTO_LINHA_LOTE = 0.01;
/** Cores da linha na cena 3D: tom de anotação claro e escuro (o mesmo `inkSoft` do tema do desenho). */
export declare const COR_LINHA_LOTE_3D: {
    readonly light: "#7a828c";
    readonly dark: "#7d8691";
};
/**
 * Amostrador de cota da superfície do terreno proposta: interpola linearmente no triângulo que contém (x, y). Em
 * sobreposição, o último triângulo lido vence (como as partes de superfície são desenhadas). `undefined` fora da malha.
 */
export declare function amostradorDeTerreno(malhas: readonly MalhaTerreno[] | null | undefined): (x: number, y: number) => number | undefined;
/**
 * Segmentos (pares x, y, z) do contorno de um lote acompanhando a superfície dada. Cada lado é subdividido em trechos
 * de até `PASSO_AMOSTRAGEM_LOTE`; onde não há superfície, usa a cota de reserva `zReserva` (sem levantamento).
 */
export declare function segmentosDoLote3d(lote: Pick<Lot, 'contorno'>, amostra: (x: number, y: number) => number | undefined, zReserva: number, passo?: number): number[];
export interface Lotes3dOpcoes {
    /** Níveis que a cena 3D mostra. */
    levelIds: ReadonlySet<Id>;
    /** Elementos ocultos na vista (Hide in View + temporário). */
    ocultos?: ReadonlySet<Id>;
    /** Malhas do terreno já obtidas pela cena (null = kernel indisponível/recusado). */
    malhas?: readonly MalhaTerreno[] | null;
}
/** Um lote visível em 3D, com as posições dos seus segmentos (pares x, y, z). */
export interface LinhaLote3d {
    lotId: Id;
    positions: number[];
}
/**
 * Segmentos das linhas de todos os lotes visíveis do projeto, na ordem de criação. Lote de nível fora da cena ou oculto
 * não entra. A categoria `lot` é decidida por quem chama (a visibilidade é da vista 3D).
 */
export declare function linhasDosLotes3d(p: Pick<Project, 'elements' | 'levels'>, opts: Lotes3dOpcoes): LinhaLote3d[];
