/*
 * Tamanho de papel do balão numerado (chamada) do preventivo: o mesmo para equipamentos e placas, na planta, na
 * prancha, na legenda numerada e no DXF. Medidas em mm de papel (o mesmo tamanho em 1:50 e 1:100).
 */

/** Raio do círculo da chamada numerada (balão), em mm de papel. */
export const RAIO_CHAMADA_MM = 2.5;
/** Corpo do número da chamada numerada, em mm de papel. */
export const FONTE_CHAMADA_MM = 2.2;

/** Altura real da letra maiúscula/dígito em relação ao corpo (Helvetica/Arial), em em. */
export const ALTURA_LETRA_EM = 0.718;
/** Meia altura real da letra em mm de papel: recuo da linha de base para centrar o texto em torno do ponto. */
export function meiaAlturaLetraMm(fontMm: number): number {
  return (fontMm * ALTURA_LETRA_EM) / 2;
}
