import { describe, expect, it } from 'vitest';
import { guardaResultadoDoCorte, resultadoDeCorteVazio } from './corteTentativa.ts';

const secaoVazia = { length: 4, zMin: 0, zMax: 3, cut: [], silhouette: [], beyond: [], openings: [], membranes: [], levels: [] };
const secaoComParede = {
  length: 4,
  zMin: 0,
  zMax: 3,
  cut: [{ materialId: 'm', polygons: [[[{ x: 0, y: 0 }]]], sources: [] }],
  silhouette: [[[{ x: 0, y: 0 }]]],
  beyond: [],
  openings: [],
  membranes: [],
  levels: [],
};

describe(' corte vazio pedido antes do kernel pronto', () => {
  it('reconhece o resultado vazio de uma vista e não confunde um fragmento sem forma de seção', () => {
    expect(resultadoDeCorteVazio(secaoVazia)).toBe(true);
    expect(resultadoDeCorteVazio(secaoComParede)).toBe(false);
    expect(resultadoDeCorteVazio({ parts: [] })).toBe(false);
  });

  it('não guarda o vazio enquanto o kernel não está pronto, mas guarda depois de pronto', () => {
    expect(guardaResultadoDoCorte(secaoVazia, 1, 1)).toBe(false);
    expect(guardaResultadoDoCorte(secaoVazia, 1, 1, false)).toBe(false);
    expect(guardaResultadoDoCorte(secaoVazia, 1, 1, true)).toBe(true);
    expect(guardaResultadoDoCorte(secaoComParede, 1, 1, false)).toBe(true);
  });

  it('resultado da geração antiga não entra mesmo que tenha geometria', () => {
    expect(guardaResultadoDoCorte(secaoComParede, 1, 2, true)).toBe(false);
  });
});
