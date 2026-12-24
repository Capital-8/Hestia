/**
 * Sobrados de hall curto. A escada ocupa uma baia e o superior se distribui em volta de um patamar pequeno:
 * - `central`: a escada fica na faixa da frente, entre dois cômodos que ocupam toda a profundidade dela; o hall corre
 *   sobre a escada e os cômodos dos fundos encostam nele. Lotes médios e largos (e estreitos com um cômodo na frente).
 * - `meio`: lotes estreitos e fundos. Dois cômodos na frente, dois nos fundos e, entre eles, a escada com um corredor
 *   curto e uma coluna de banheiros.
 * Todos os quartos saem retangulares ou quase, sem cauda de corredor.
 */

import { central } from './sobradoCentral.ts';
import { meio } from './sobradoMeio.ts';
import type { Planta, Programa } from './tipos.ts';

export function* sobradoNucleo(p: Programa): Generator<Planta> {
  if (p.pavimentos !== 2) return;
  yield* meio(p);
  yield* central(p);
}
