import { describe, expect, it } from 'vitest';
import type { PecaResolvida } from '@hestia/engine';
import {
  alvosDeAlcaDoMovel,
  caixaDoMovel,
  novaMedidaDoMovel,
  parametroDaAlcaDoMovel,
} from './alcasMovel.ts';

function peca(id: string, origem: [number, number, number], extensao: [number, number, number], vazio = false): PecaResolvida {
  return {
    id,
    indice: 0,
    nome: id,
    papel: 'lateral',
    eixo: 'x',
    origem,
    tamanho: [extensao[1], extensao[2]],
    espessura: extensao[0],
    extensao,
    contorno: null,
    material: 'corpo',
    fita: {},
    veio: 'livre',
    vazio,
    grupo: null,
    chapa: null,
    usinagens: [],
    deAninhado: null,
  };
}

describe('alcasMovel (E11)', () => {
  it('calcula caixa envolvente em metros e devolve alças nos 3 eixos', () => {
    expect(caixaDoMovel([])).toBeNull();
    const caixa = caixaDoMovel([
      peca('a', [0, 0, 0], [0.018, 0.56, 0.72]),
      peca('b', [0.782, 0, 0], [0.018, 0.56, 0.72]),
      peca('v', [0.018, 0, 0], [0.764, 0.56, 0.72], true),
    ]);
    expect(caixa).not.toBeNull();
    expect(caixa!.min).toEqual([0, 0, 0]);
    expect(caixa!.max[0]).toBeCloseTo(0.8, 4);
    expect(caixa!.max[1]).toBeCloseTo(0.56, 4);
    expect(caixa!.max[2]).toBeCloseTo(0.72, 4);

    const alvos = alvosDeAlcaDoMovel(caixa);
    expect(alvos).toEqual({ min: caixa!.min, max: caixa!.max, moverEixo: null });
    expect(parametroDaAlcaDoMovel(0)).toBe('L');
    expect(parametroDaAlcaDoMovel(1)).toBe('P');
    expect(parametroDaAlcaDoMovel(2)).toBe('A');
  });

  it('aplica snap de 10 mm, Shift de 1 mm, Alt livre e respeita limites 200..4000', () => {
    expect(novaMedidaDoMovel(800, 34, { shift: false, alt: false })).toBe(830);
    expect(novaMedidaDoMovel(800, 34, { shift: true, alt: false })).toBe(834);
    expect(novaMedidaDoMovel(800, 34.6, { shift: false, alt: true })).toBe(834.6);
    expect(novaMedidaDoMovel(300, -500, { shift: false, alt: false })).toBe(200);
    expect(novaMedidaDoMovel(3900, 500, { shift: false, alt: false })).toBe(4000);
  });
});
