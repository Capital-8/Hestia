import { casaDeTresComodos, comComponentes, componenteDeTeste, distanciasAPartirDe } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { previasDeCobertura, previasDeExtintores } from './coberturaExtintores.ts';

/* Ficha M94: a cobertura vira poucos retângulos; verde onde o extintor alcança e vermelho onde não. */

describe('previasDeCobertura', () => {
  it('sem alcance nenhum: só retângulos vermelhos, muito menos que as células', () => {
    const g = distanciasAPartirDe(casaDeTresComodos().project, 'lv_0', [[1, 1]]);
    const previas = previasDeCobertura(g, () => false);
    expect(previas.length).toBeGreaterThan(0);
    expect(previas.every((x) => x.kind === 'polygon' && x.tone === 'uncovered')).toBe(true);
    expect(previas.length).toBeLessThan(g.andavel.reduce((a, b) => a + b, 0) / 5);
  });

  it('retângulo cobre exatamente as células: a área verde somada é a das células andáveis', () => {
    const g = distanciasAPartirDe(casaDeTresComodos().project, 'lv_0', [[1, 1]]);
    const previas = previasDeCobertura(g, () => true);
    const h = g.passoMm / 1000;
    const area = previas.reduce((s, x) => {
      if (x.kind !== 'polygon') return s;
      const [a, , c] = x.ring;
      return s + Math.abs((c!.x - a!.x) * (c!.y - a!.y));
    }, 0);
    expect(area).toBeCloseTo(g.andavel.reduce((a, b) => a + b, 0) * h * h, 6);
  });
});

describe('previasDeExtintores', () => {
  it('com 1 extintor e portas ligando tudo, o piso inteiro é verde', () => {
    const p = comComponentes(casaDeTresComodos({ portaDivisoriaY: 3, portaLesteX: 7 }), [componenteDeTeste('e1', 'fam_inc_extintor_pqs', 2.5, 3.5)]);
    const { previas } = previasDeExtintores(p, 'lv_0');
    expect(previas.length).toBeGreaterThan(0);
    expect(previas.every((x) => x.kind === 'polygon' && x.tone === 'covered')).toBe(true);
  });

  it('sem porta, os ambientes vizinhos ficam vermelhos', () => {
    const p = comComponentes(casaDeTresComodos(), [componenteDeTeste('e1', 'fam_inc_extintor_pqs', 2.5, 3.5)]);
    const { previas } = previasDeExtintores(p, 'lv_0');
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'uncovered')).toBe(true);
    expect(previas.some((x) => x.kind === 'polygon' && x.tone === 'covered')).toBe(true);
  });

  it('nível sem ambiente: nada a pintar', () => {
    expect(previasDeExtintores(casaDeTresComodos().project, 'nao_existe').previas).toEqual([]);
  });
});
