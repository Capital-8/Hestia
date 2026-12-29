/** Quanto a câmera chega perto de uma superfície (m) antes de o passo seguinte atravessá-la. */
export const FOLGA_DO_ZOOM = 0.5;
/** Onde a câmera para do outro lado (m depois da face de entrada): passa da espessura de uma parede comum. */
const ALEM_DA_FACE = 0.35;
/** Passo mínimo por unidade de roda (m): 15 cm por clique, para o avanço e a volta não morrerem perto da parede. */
const PASSO_MINIMO = 0.0015;

/**
 * Passo da roda (m) com uma superfície a `distancia`: positivo avança, negativo recua. Longe, é proporcional à distância;
 * perto, nunca menor que o mínimo. O avanço para na folga e só o passo dado a partir dela atravessa, de uma vez, para a
 * câmera não parar dentro da parede.
 */
export function passoDoZoom(distancia: number, delta: number): { passo: number; atravessou: boolean } {
  const proporcional = distancia * (1 - Math.pow(1.0016, delta));
  const minimo = -delta * PASSO_MINIMO;
  if (delta >= 0) return { passo: Math.min(proporcional, minimo), atravessou: false };
  if (distancia <= FOLGA_DO_ZOOM + 1e-6) return { passo: distancia + ALEM_DA_FACE, atravessou: true };
  return { passo: Math.min(Math.max(proporcional, minimo), distancia - FOLGA_DO_ZOOM), atravessou: false };
}
