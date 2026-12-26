import { describe, expect, it } from 'vitest';
import { conjuntoPadraoDoPrograma, createEmptyProject, type Project } from '@hestia/model';
import { estatisticasLayoutEletrico, layoutEletrico, zerarEstatisticasLayoutEletrico } from './planFiacao.ts';

describe('leiaute elétrico em cache', () => {
  it('o conjunto de símbolos padrão, recriado a cada desenho, não refaz o leiaute', () => {
    const p: Project = { ...createEmptyProject('cache'), circuitosEletricos: {} };
    const nivel = p.levels[0]!.id;
    zerarEstatisticasLayoutEletrico();
    for (let i = 0; i < 3; i++) layoutEletrico(p, nivel, undefined, 50, { ink: '#000' }, { conjunto: conjuntoPadraoDoPrograma() });
    expect(estatisticasLayoutEletrico()).toEqual({ calculos: 1, acertos: 2 });
  });

  it('a vista que esconde elementos e a legenda sem filtro não se desalojam', () => {
    const p: Project = { ...createEmptyProject('cache'), circuitosEletricos: {} };
    const nivel = p.levels[0]!.id;
    zerarEstatisticasLayoutEletrico();
    for (let i = 0; i < 2; i++) for (const ocultos of [undefined, new Set(['x'])]) layoutEletrico(p, nivel, ocultos, 50, { ink: '#000' });
    expect(estatisticasLayoutEletrico()).toEqual({ calculos: 2, acertos: 2 });
  });
});
