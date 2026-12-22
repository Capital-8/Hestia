import { describe, expect, it } from 'vitest';
import { notaDe } from './analisar.ts';
import { areaEstreita, dentroComFolga, LARGURA_APROVEITAVEL, TETO_REPROVADO } from './notaArquitetonica.ts';
import type { ProblemaCritico } from './tipos.ts';

const problema = (tetoNota?: number): ProblemaCritico => ({
  regraId: 'x', familia: 'dimensoes', nivel: 'importante', ambienteIds: [], elementoIds: [], pavimentoId: 'lv_0', pavimentoNome: 'Térreo',
  mensagem: '', sugestao: '', ...(tetoNota === undefined ? {} : { tetoNota }),
});

describe('defeitos que reprovam a planta', () => {
  it('mede o braço estreito de um ambiente em L e ignora o L com os dois braços largos', () => {
    const comBraco = [{ x0: 0, y0: 0, x1: 3, y1: 3 }, { x0: 1.2, y0: 3, x1: 3, y1: 4 }, { x0: 3, y0: 0, x1: 5, y1: 0.6 }];
    expect(areaEstreita(comBraco, LARGURA_APROVEITAVEL)).toBeCloseTo(1.2, 2);
    const largo = [{ x0: 0, y0: 0, x1: 4, y1: 2 }, { x0: 0, y0: 2, x1: 1.5, y1: 4 }];
    expect(areaEstreita(largo, LARGURA_APROVEITAVEL)).toBe(0);
  });

  it('distingue o pilar no meio do pilar no canto ou na emenda da parede', () => {
    const rets = [{ x0: 0, y0: 0, x1: 4, y1: 2 }, { x0: 0, y0: 2, x1: 4, y1: 4 }];
    expect(dentroComFolga(rets, 2, 2, 0.45)).toBe(true);
    expect(dentroComFolga(rets, 0.1, 2, 0.45)).toBe(false);
    expect(dentroComFolga(rets, 4, 4, 0.45)).toBe(false);
  });

  it('a nota não passa do teto, mesmo diluída num projeto grande, e cai com cada defeito a mais', () => {
    expect(notaDe([problema()], 20)).toBeGreaterThan(9);
    expect(notaDe([problema(TETO_REPROVADO)], 20)).toBe(TETO_REPROVADO);
    expect(notaDe([problema(TETO_REPROVADO), problema(TETO_REPROVADO)], 20)).toBeLessThan(TETO_REPROVADO);
  });
});
