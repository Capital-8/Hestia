import { describe, expect, it } from 'vitest';
import { caixaDosPrimitivos, type DesenhoSimbolo } from '@hestia/model';
import { caixaDaPrevia, primitivasDaPrevia } from './editorSimboloPrevia.ts';

const desenho: DesenhoSimbolo = {
  id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', ancora: 'centro',
  primitivos: [
    { tipo: 'linha', de: [-2, 0], ate: [2, 0], traco: 0.35, cor: 'vermelho-preventivo' },
    { tipo: 'retangulo', de: [-2, -1], ate: [2, 1] },
    { tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1.4 },
    { tipo: 'hachura', pontos: [[-1, -1], [1, -1], [1, 1], [-1, 1]], espacamento: 1, anguloGraus: 45 },
  ],
};

describe('prévia do símbolo nas escalas 1:50, 1:100 e 1:200', () => {
  it('a caixa em mm de papel é a mesma nas três escalas', () => {
    const b50 = caixaDaPrevia(desenho, 50);
    const b100 = caixaDaPrevia(desenho, 100);
    const b200 = caixaDaPrevia(desenho, 200);
    expect(b50.largura).toBeCloseTo(b100.largura, 6);
    expect(b50.altura).toBeCloseTo(b100.altura, 6);
    expect(b100.largura).toBeCloseTo(b200.largura, 6);
    expect(b100.altura).toBeCloseTo(b200.altura, 6);
    expect(b50.largura).toBeGreaterThan(3.9);
    expect(b50.altura).toBeCloseTo(2.4, 6);
  });

  it('mantém espessura de papel, cor da paleta e altura mínima de texto', () => {
    const p50 = primitivasDaPrevia(desenho, 50);
    const p200 = primitivasDaPrevia(desenho, 200);
    const linha50 = p50.find((p) => p.tipo === 'linha');
    const linha200 = p200.find((p) => p.tipo === 'linha');
    expect(linha50).toMatchObject({ traco: 0.35, cor: 'vermelho-preventivo' });
    expect(linha200).toMatchObject({ traco: 0.35, cor: 'vermelho-preventivo' });
    if (linha50?.tipo === 'linha' && linha200?.tipo === 'linha') {
      expect(linha50.ate[0] - linha50.de[0]).toBeCloseTo(4, 6);
      expect(linha200.ate[0] - linha200.de[0]).toBeCloseTo(4, 6);
    }
    const texto = p50.find((p) => p.tipo === 'texto');
    expect(texto).toMatchObject({ altura: 1.4 });
    expect(caixaDosPrimitivos(p50).minX).toBeCloseTo(caixaDosPrimitivos(p200).minX, 6);
  });
});
