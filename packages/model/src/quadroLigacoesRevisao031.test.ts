import { describe, expect, it } from 'vitest';
import { escolherTerminalDoBarramento } from './index.ts';

describe('revisão 031: ligações internas e rotas do quadro', () => {
  it('terminal saturado distribui os condutores extras entre os terminais em vez de concentrar no 1', () => {
    const ocupacao = new Map<number, number>([
      [1, 2], [2, 1], [3, 0], [4, 0],
    ]);
    const livre = escolherTerminalDoBarramento(ocupacao, 4, 2);
    expect(livre).toEqual({ terminal: 2, excedeu: false, quantidade: 2 });
    ocupacao.set(livre.terminal, livre.quantidade);

    const cheio = new Map<number, number>([
      [1, 2], [2, 2], [3, 3], [4, 2],
    ]);
    const escolhas: number[] = [];
    for (let k = 0; k < 8; k++) {
      const escolha = escolherTerminalDoBarramento(cheio, 4, 2);
      expect(escolha.excedeu).toBe(true);
      escolhas.push(escolha.terminal);
      cheio.set(escolha.terminal, escolha.quantidade);
    }
    expect(escolhas.slice(0, 4)).toEqual([1, 2, 4, 1]);
    expect(escolhas.filter((t) => t === 1)).toHaveLength(3);
    expect(new Set(escolhas).size).toBe(4);
    expect(Math.max(...cheio.values()) - Math.min(...cheio.values())).toBeLessThanOrEqual(1);
  });
});
