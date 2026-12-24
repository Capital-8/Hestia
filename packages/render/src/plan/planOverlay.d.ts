import type { PlanInput } from './build.ts';
import { type PlanOps } from './types.ts';
/**
 * Sobreposição de seleção e hover. Não depende do cursor, da pré-visualização nem da captura: mudar o cursor refaz só a
 * camada viva (`buildPlanLiveOverlay`), e mudar o hover refaz só a camada de hover (`buildPlanHoverOverlay`), sem tocar
 * nos destaques da seleção nem na geometria do nível.
 */
export declare function buildPlanSelectionOverlay(input: PlanInput): PlanOps;
/** Sobreposição do alvo sob o cursor. Só o elemento em hover (o selecionado não se repete). */
export declare function buildPlanHoverOverlay(input: PlanInput): PlanOps;
/** Sobreposição viva da ferramenta: pré-visualização, guias, marcador de captura e o balão de inferência. */
export declare function buildPlanLiveOverlay(input: PlanInput): PlanOps;
/**
 * Sobreposição da planta completa (modo CPU, plotagem e testes), na mesma ordem de desenho de sempre: destaques de
 * seleção e hover, pré-visualização e inferência. Na tela, as três partes são camadas separadas da cena (`PlanFrame`),
 * para uma não refazer as outras.
 */
export declare function buildPlanOverlay(input: PlanInput): PlanOps;
/**
 * Sobreposição da tela: a de `buildPlanOverlay` mais o contorno fantasma dos selecionados que estão fora do intervalo de
 * vista (decisão 0013 §4). A planta não os desenha; o fantasma vai por último, como antes.
 */
export declare function buildPlanScreenOverlay(input: PlanInput): PlanOps;
