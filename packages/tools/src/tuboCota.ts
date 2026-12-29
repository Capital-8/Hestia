import type { ModoCota } from './tuboPrumada.ts';

/*
 * Cota do ponto final livre do traçado (uma conta só para planta, corte, 3D e valor digitado, em todos os sistemas).
 * Sem cota pedida, o trecho com declividade segue o caimento a partir do início. Com cota pedida (o usuário mudou a cota no
 * meio do traçado, digitou a altura ou apontou outra altura no corte) ELA VENCE: sobe ou desce na prumada e o trecho
 * horizontal continua com o caimento a partir dela. O canto da prumada vai em `patamar` (ver `planejarPrumada` e o eletroduto flexível).
 */

/** Distância em planta (m) abaixo da qual o trecho é só vertical. */
const HORIZONTAL_NULA = 0.001;

export interface CotaDoFim {
  z: number;
  /** Cota do canto intermediário (prumada) quando há cota pedida num trecho com declividade. */
  patamar?: number;
}

/** `declividade` em % (negativa desce no sentido do traçado); `pedida` em m no mesmo quadro de `a`, ou `null`. */
export function cotaDoFim(a: readonly number[], x: number, y: number, declividade: number, pedida: number | null, modo: ModoCota): CotaDoFim {
  const az = a[2] ?? 0;
  const h = Math.hypot(x - (a[0] ?? 0), y - (a[1] ?? 0));
  const queda = (declividade / 100) * h;
  if (pedida === null) return { z: az + queda };
  if (h < HORIZONTAL_NULA || modo === 'diagonal') return { z: pedida };
  if (modo === 'andar_primeiro') return { z: pedida, patamar: az + queda };
  return { z: pedida + queda, patamar: pedida };
}
