import type { Familia } from '../tipos.ts';
import {
  ALUMINIO,
  BRANCO,
  CINZA,
  COBRE,
  DIFUSOR,
  METAL,
  PRETO,
  PRISMATICO,
  TECIDO,
} from './luminariasExtras031Apoio.ts';
import { LUMINARIAS_EXTRAS_031_A } from './luminariasExtras031LuzesA.ts';
import { LUMINARIAS_EXTRAS_031_B } from './luminariasExtras031LuzesB.ts';
import { LUMINARIAS_EXTRAS_031_C } from './luminariasExtras031LuzesC.ts';

/** Luminárias extras da ficha elet-luz-extras, na ordem da ficha. */
export const LUMINARIAS_EXTRAS_031: Familia[] = [
  ...LUMINARIAS_EXTRAS_031_A,
  ...LUMINARIAS_EXTRAS_031_B,
  ...LUMINARIAS_EXTRAS_031_C,
];

/** Materiais novos desta frente (ids canônicos e apelidos da biblioteca única). */
export const MATERIAIS_LUMINARIAS_EXTRAS_031 = {
  difusorBrancoAceso: DIFUSOR,
  difusorPrismatico: PRISMATICO,
  corpoBranco: BRANCO,
  aluminio: ALUMINIO,
  metal: METAL,
  preto: PRETO,
  cinza: CINZA,
  cobre: COBRE,
  tecido: TECIDO,
} as const;
