import type { PlanInput } from './build.ts';
import type { PlanOps } from './types.ts';
/**
 * Desenho do meio-tom da disciplina (decisão 0060 §4.3): os elementos de `input.halftone` saem da geometria normal
 * (entram em `hidden` no `planContext`) e voltam aqui como contorno atenuado, por baixo do desenho normal. É a mesma
 * técnica do fantasma dos ocultos (`hiddenSelectionOps`, em planOverlay.ts/view.ts): reaproveita a geometria que a
 * planta já resolve (parede inteira, vão da abertura, pegada de piso/laje/telhado/escada/rampa e dos estruturais) e
 * desenha só o contorno, sem preenchimento nem hachura de corte. Peso de projeção mínimo (`MEIO_TOM_PX`) e cor
 * misturada ao cinza da planta.
 */
export declare function buildPlanHalftone(input: PlanInput): PlanOps;
