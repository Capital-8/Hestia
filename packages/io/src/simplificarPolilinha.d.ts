/**
 * Simplificação de polilinhas de levantamento (Douglas-Peucker em planta). Só reduz vértices das FONTES importadas
 * (curvas e quebras); não gera malha nem curva nova. A cota (z) de um vértice mantido não muda.
 */
/**
 * Douglas-Peucker em planta. `v` é um vetor plano com `passo` números por vértice (2 = x, y; 3 = x, y, z); o erro é medido
 * só em (x, y). As pontas nunca saem. Tolerância ≤ 0 (ou vetor com menos de 3 vértices) devolve uma cópia. Em polilinha
 * `fechada` (sem repetir o primeiro vértice no fim) o anel é tratado com o primeiro vértice repetido no fim, e se sobrar
 * menos de 3 vértices o anel original é mantido.
 */
export declare function simplificarPolilinha(v: readonly number[], tolerancia: number, passo?: 2 | 3, fechada?: boolean): number[];
/** Maior distância em planta de um vértice de `original` à polilinha `simplificada` (para conferir o erro nos testes). */
export declare function erroMaximoSimplificacao(original: readonly number[], simplificada: readonly number[], passo?: 2 | 3): number;
