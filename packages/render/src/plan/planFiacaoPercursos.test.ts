import { describe, expect, it } from 'vitest';
import { juntarRepetidos, type Percurso } from './planFiacaoPercursos.ts';

const item = (id: string, seg: [number, number, number, number], nos: string[], chave = 'a') => ({
  chave,
  r: { trechoIds: [id], segmentos: [seg], ponto: [seg[0], seg[1]], nos } as Percurso,
});
const caixa = (): [number, number] => [1, 0];

describe('uma chamada para o percurso que segue em linha', () => {
  const antes = item('t1', [0, 0, 0.9, 0], ['cx']);
  const depois = item('t2', [1.1, 0, 2, 0], ['cx']);

  it('junta os dois lados de uma caixa sem derivação', () => {
    expect(juntarRepetidos([antes, depois], caixa)).toHaveLength(1);
  });

  it('com derivação na caixa, cada lado diz os seus fios', () => {
    const ramo = item('t3', [1, 0.1, 1, 1], ['cx'], 'b');
    expect(juntarRepetidos([antes, depois, ramo], caixa)).toHaveLength(3);
  });
});
