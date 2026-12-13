import { FAMILIA_ARMARIO, type Contorno, type Familia, type Peca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { validarFamilia } from './validar.ts';

const clone = <T>(x: T): T => structuredClone(x);
const comPeca = (extra: Partial<Peca>): Familia => {
  const f = clone(FAMILIA_ARMARIO);
  f.pecas = [{ id: 'p', nome: 'P', papel: 'painel', eixo: 'z', origem: ['0', '0', '0'], tamanho: ['L', 'P'], espessura: '18', ...extra }];
  return f;
};
const onde = (f: Familia, campo: string): string[] => validarFamilia(f).filter((p) => p.nivel === 'erro').map((p) => p.onde).filter((o) => o.includes(campo));

/* 0.2.9: inclinação e raios de canto entram como fórmulas conferidas (nada de valor solto no contorno). */

describe('validação da chapa curva/inclinada', () => {
  it('inclinação e raio de canto válidos passam nas regras 6 e 7', () => {
    expect(onde(comPeca({ inclinacao: '15', contorno: { tipo: 'retangulo', raioCanto: 'L / 10' } }), 'inclinacao')).toEqual([]);
    expect(onde(comPeca({ inclinacao: '15', contorno: { tipo: 'retangulo', raioCanto: 'L / 10' } }), 'contorno')).toEqual([]);
  });

  it('fórmula quebrada na inclinação é erro no campo certo', () => {
    expect(onde(comPeca({ inclinacao: 'L +' }), 'peca:p.inclinacao')).toEqual(['peca:p.inclinacao']);
    expect(onde(comPeca({ inclinacao: 'NaoExiste' }), 'peca:p.inclinacao')).toEqual(['peca:p.inclinacao']);
  });

  it('fórmula quebrada no raio do canto e no raio de um vértice é erro no campo certo', () => {
    expect(onde(comPeca({ contorno: { tipo: 'retangulo', raioCanto: '(L' } }), 'peca:p.contorno.raioCanto')).toEqual(['peca:p.contorno.raioCanto']);
    const poligono: Contorno = { tipo: 'poligono', pontos: [['0', '0'], ['L', '0'], ['L', 'P']], raios: ['10', 'X +', '0'] };
    expect(onde(comPeca({ contorno: poligono }), 'peca:p.contorno.raios[1]')).toEqual(['peca:p.contorno.raios[1]']);
  });
});
