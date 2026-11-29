import type { Familia } from '@hestia/model';

/*
 * Prévia do Flexionar: L, A e P não são mais editados ali (a medida final é a única fonte delas, em "Medidas finais").
 * Esta função diz quais parâmetros a prévia ainda oferece como campo editável.
 */

const MEDIDAS_FINAIS = ['L', 'A', 'P'] as const;

/** Ids dos parâmetros editáveis na prévia, na ordem da família: sem L/A/P e sem os calculados (com fórmula). */
export function parametrosDaPrevia(familia: Familia): string[] {
  return familia.parametros
    .filter((p) => p.formula === undefined && !(MEDIDAS_FINAIS as readonly string[]).includes(p.id))
    .map((p) => p.id);
}
