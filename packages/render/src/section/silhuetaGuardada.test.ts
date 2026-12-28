/** Silhueta guardada da elevação: mesma união, refeita só quando as partes mudam. */
import { describe, expect, it } from 'vitest';
import { semFrestas } from '@hestia/engine';
import { union, type MultiPolygon } from '@hestia/geom';
import { silhuetaDe } from './silhuetaGuardada.ts';

const caixa = (x: number, y: number, l = 2): MultiPolygon => [[[{ x, y }, { x: x + l, y }, { x: x + l, y: y + l }, { x, y: y + l }]]];

describe('silhueta guardada', () => {
  it('é a união das partes, e partes iguais (mesmo em objetos novos) devolvem a mesma silhueta', () => {
    const partes = (): MultiPolygon[] => [caixa(0, 0), caixa(1, 1), caixa(10, 0)];
    const a = silhuetaDe(partes());
    expect(a).toEqual(semFrestas(union(...partes())));
    expect(silhuetaDe(partes())).toBe(a);
  });

  it('qualquer coordenada, parte a mais ou divisão diferente refaz', () => {
    const a = silhuetaDe([caixa(0, 0), caixa(1, 1)]);
    const b = silhuetaDe([caixa(0, 0), caixa(1, 1.000001)]);
    expect(b).not.toBe(a);
    expect(b).toEqual(semFrestas(union(caixa(0, 0), caixa(1, 1.000001))));
    expect(silhuetaDe([caixa(0, 0), caixa(1, 1), caixa(5, 5)])).not.toBe(a);
    expect(silhuetaDe([[...caixa(0, 0), ...caixa(1, 1)]])).not.toBe(a);
    expect(silhuetaDe([])).toEqual([]);
  });
});
