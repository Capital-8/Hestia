import { describe, expect, it } from 'vitest';
import { areaDaSelecao, type FolhaDaSelecao } from './selecaoVaos.ts';

// Folhas de uma grade 2 × 2: a = (c0,r0), b = (c1,r0), c = (c0,r1), d = (c1,r1).
const FOLHAS: FolhaDaSelecao[] = [
  { id: 'a', c0: 0, c1: 0, r0: 0, r1: 0 },
  { id: 'b', c0: 1, c1: 1, r0: 0, r1: 0 },
  { id: 'c', c0: 0, c1: 0, r0: 1, r1: 1 },
  { id: 'd', c0: 1, c1: 1, r0: 1, r1: 1 },
];

describe('areaDaSelecao', () => {
  it('2 colunas lado a lado (c 0 e 1, r 0) formam a área c0 0, c1 1, r0 0, r1 0', () => {
    expect(areaDaSelecao(['a', 'b'], FOLHAS)).toEqual({ id: 'area-c0-r0', c0: 0, c1: 1, r0: 0, r1: 0 });
  });

  it('duas colunas em diagonal não formam retângulo', () => {
    expect(areaDaSelecao(['a', 'd'], FOLHAS)).toBe('a seleção não forma um retângulo');
  });

  it('lista vazia não seleciona nenhum vão', () => {
    expect(areaDaSelecao([], FOLHAS)).toBe('nenhum vão selecionado');
  });
});
