import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { createEmptyProject } from './defaults.ts';
import { problemasDeConexoes } from './sistemasMep.ts';
import type { Component, Project } from './types.ts';

/* A redução de eletroduto liga um DN 25 a um DN 20 de propósito: não é DN incoerente. Sem ela, continua sendo. */
const TUBO = 'fam_eletrica_tubo_corte';
const REDUCAO = 'fam_eletroduto_reducao_real';

function cena(pecas: [string, string, Record<string, number>, Record<string, [string, string]>][]): Project {
  const p = createEmptyProject('reducao');
  p.componentFamilies = Object.fromEntries([TUBO, REDUCAO].map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  for (const [id, familyId, values, lig] of pecas) {
    const ligacoes = Object.fromEntries(Object.entries(lig).map(([porta, [componenteId, ligacaoId]]) => [porta, { componenteId, ligacaoId }]));
    p.elements[id] = { id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values, ligacoes } as Component;
  }
  return p;
}

const dn = (p: Project): string[] => problemasDeConexoes(p).map((i) => i.mensagem).filter((m) => m.startsWith('DN incoerente'));

describe('DN incoerente com redução de eletroduto', () => {
  it.each([['t25', 't20', 'red'], ['red', 't25', 't20'], ['t20', 'red', 't25']])('redução entre DN 25 e DN 20 não acusa (ids na ordem %s, %s, %s)', (...ordem) => {
    const [a, b, c] = ordem.map((nome) => ({ t25: 'aaa', t20: 'bbb', red: 'ccc' })[nome]!);
    const id = (nome: string) => ({ [ordem[0]!]: a, [ordem[1]!]: b, [ordem[2]!]: c })[nome]!;
    const p = cena([
      [id('t25'), TUBO, { L: 500, DN: 25 }, { b: [id('red'), 'a'] }],
      [id('red'), REDUCAO, { DN: 25, DN2: 20 }, { a: [id('t25'), 'b'], b: [id('t20'), 'a'] }],
      [id('t20'), TUBO, { L: 500, DN: 20 }, { a: [id('red'), 'b'] }],
    ]);
    expect(dn(p)).toEqual([]);
  });

  it('DN 25 ligado direto em DN 20 continua acusando', () => {
    const p = cena([
      ['t25', TUBO, { L: 500, DN: 25 }, { b: ['t20', 'a'] }],
      ['t20', TUBO, { L: 500, DN: 20 }, { a: ['t25', 'b'] }],
    ]);
    expect(dn(p)).toHaveLength(1);
  });
});
