/**
 * Parâmetros do gramado 3D do motor, os mesmos na cena do projeto e no estúdio das espécies. O motor cobre com tufos as
 * faces voltadas para cima do material que recebe estes parâmetros; a textura continua valendo ao longe.
 */
export const PARAMS_GRAMADO: Readonly<Record<string, number | boolean>> = Object.freeze({
  grassEnabled: true,
  grassHeightM: 0.1,
  grassHeightVariation: 0.35,
  grassDensity: 1,
  grassCurvature: 0.45,
  grassDryRatio: 0.08,
});
