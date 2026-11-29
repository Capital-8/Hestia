import { criarFamiliaCaixaria, definirMedidaFinal } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { MEDIDAS_PADRAO, arredondarMm, medidasPadraoDe } from './familiaMedidasPadrao.ts';

describe('medidas padrão', () => {
  it('trazem as usuais de marcenaria: altura 850/700, profundidade 600/350', () => {
    expect(medidasPadraoDe('A')).toEqual(expect.arrayContaining([850, 700, 2100]));
    expect(medidasPadraoDe('P')).toEqual(expect.arrayContaining([600, 350, 560]));
    expect(medidasPadraoDe('L')).toEqual(expect.arrayContaining([300, 400, 600, 800, 1000, 1200]));
  });

  it('estão em ordem crescente e dentro do que o modelo aceita', () => {
    for (const id of ['L', 'A', 'P'] as const) {
      const lista = MEDIDAS_PADRAO[id];
      expect([...lista].sort((a, b) => a - b)).toEqual([...lista]);
      for (const mm of lista) {
        const f = criarFamiliaCaixaria();
        expect(definirMedidaFinal(f, id, mm), `${id} ${mm}`).toBeNull();
        expect(Number(f.parametros.find((p) => p.id === id)!.padrao)).toBe(mm);
      }
    }
  });

  it('arredondarMm: múltiplo de 10 por padrão, sem -0', () => {
    expect(arredondarMm(333)).toBe(330);
    expect(arredondarMm(335)).toBe(340);
    expect(arredondarMm(-2)).toBe(0);
    expect(Object.is(arredondarMm(-2), 0)).toBe(true);
    expect(arredondarMm(333, 50)).toBe(350);
  });
});
