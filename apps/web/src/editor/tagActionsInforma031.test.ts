import { familiaDaBiblioteca, createEmptyProject, etiquetaAutomaticaInforma } from '@hestia/model';
import { describe, expect, it } from 'vitest';

/* R1 da ficha hidro-restante: a etiqueta automática só entra onde informa (trecho e redução). */

describe('R1: etiquetas só onde informam', () => {
  const p = createEmptyProject('r1');
  for (const id of ['fam_pvc_esgoto_tubo_corte', 'fam_pvc_esgoto_te', 'fam_pvc_esgoto_reducao_excentrica', 'fam_vaso_sanitario']) {
    (p.componentFamilies ??= {})[id] = structuredClone(familiaDaBiblioteca(id)!);
  }
  it.each([
    ['fam_pvc_esgoto_tubo_corte', { L: 2000 }, true],
    ['fam_pvc_esgoto_tubo_corte', { L: 120 }, false],
    ['fam_pvc_esgoto_te', {}, false],
    ['fam_pvc_esgoto_reducao_excentrica', {}, true],
    ['fam_vaso_sanitario', {}, true],
  ] as const)('%s %o', (familyId, values, esperado) => {
    expect(etiquetaAutomaticaInforma(p, { familyId, values })).toBe(esperado);
  });
});
