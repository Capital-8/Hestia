import { describe, expect, it } from 'vitest';
import { contornoDePontos, raiosDoContorno } from './familiaContorno.ts';

/* 0.2.9: o editor do contorno poligonal preserva os raios de arco ao aplicar os vértices. */

describe('contorno poligonal com raios', () => {
  it('lê e grava os raios por vértice, sem inventar a chave quando não há arco', () => {
    const comArco = { tipo: 'poligono' as const, pontos: [['0', '0'], ['L', '0'], ['0', 'A']] as Array<[string, string]>, raios: ['20', '0', '5'] };
    expect(raiosDoContorno(comArco)).toEqual(['20', '0', '5']);
    expect(contornoDePontos(comArco.pontos, raiosDoContorno(comArco))).toEqual(comArco);
    expect(contornoDePontos(comArco.pontos, ['', '0'])).toEqual({ tipo: 'poligono', pontos: comArco.pontos });
    expect(raiosDoContorno({ tipo: 'retangulo', raioCanto: '10' })).toEqual([]);
  });
});
