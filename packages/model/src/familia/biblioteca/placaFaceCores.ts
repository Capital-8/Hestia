/*
 * Cores únicas das placas de sinalização de emergência. Todos os desenhos, textos e fundos
 * saem exclusivamente destas constantes.
 */

export const CORES_PLACA = {
  verde: '#0b6b3c',
  vermelho: '#c62a24',
  branco: '#f7f4ea',
  amarelo: '#f2c200',
  preto: '#171717',
  claroFotoluminescente: '#ebe6b4',
  claroIluminada: '#ffffff',
} as const;

export type CorPlaca = (typeof CORES_PLACA)[keyof typeof CORES_PLACA];
