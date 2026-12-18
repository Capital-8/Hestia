import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaHidranteTeste } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { previasDeHidrantes } from './coberturaHidrantes.ts';

/* Ficha M95: o alcance do hidrante é pintado em azul, e o que não alcança em vermelho. */

describe('previasDeHidrantes', () => {
  it('com portas e alcance de 30 m, tudo azul', () => {
    const s = casaDeTresComodos({ portaDivisoriaY: 3, portaLesteX: 7, familias: [familiaHidranteTeste('fam_inc_hidrante_abrigo')] });
    const { previas } = previasDeHidrantes(comComponentes(s, [componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 2.5, 3.8)]), 'lv_0');
    expect(previas.length).toBeGreaterThan(0);
    expect(previas.every((x) => x.kind === 'polygon' && x.tone === 'reached')).toBe(true);
  });

  it('sem portas, o vizinho fica vermelho; sem hidrante, nada é pintado', () => {
    const s = casaDeTresComodos({ familias: [familiaHidranteTeste('fam_inc_hidrante_abrigo')] });
    expect(previasDeHidrantes(s.project, 'lv_0').previas).toEqual([]);
    const { previas } = previasDeHidrantes(comComponentes(s, [componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 2.5, 3.8)]), 'lv_0');
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'uncovered')).toBe(true);
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'reached')).toBe(true);
  });
});
