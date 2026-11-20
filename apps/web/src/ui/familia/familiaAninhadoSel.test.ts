import { describe, expect, it } from 'vitest';
import { aninhadoDaPeca, indicesDoGrupo, instanciaDaPeca } from './familiaAninhadoSel.ts';

describe('indicesDoGrupo', () => {
  const pecas = [{}, { deAninhado: 'a' }, { deAninhado: 'a' }, { deAninhado: 'b' }];

  it('acha as peças do grupo pelo id do aninhado', () => {
    expect(indicesDoGrupo(pecas, 'a')).toEqual([1, 2]);
    expect(indicesDoGrupo(pecas, 'b')).toEqual([3]);
  });

  it('id sem peças devolve lista vazia', () => {
    expect(indicesDoGrupo(pecas, 'z')).toEqual([]);
  });
});

describe('aninhadoDaPeca', () => {
  it('devolve o id do aninhado ou null', () => {
    expect(aninhadoDaPeca({ deAninhado: 'a' })).toBe('a');
    expect(aninhadoDaPeca({})).toBeNull();
    expect(aninhadoDaPeca({ deAninhado: null })).toBeNull();
    expect(aninhadoDaPeca({ deAninhado: '' })).toBeNull();
  });
});

describe('instanciaDaPeca', () => {
  it('pega o trecho antes do primeiro /', () => {
    expect(instanciaDaPeca('a[2]/p1')).toBe('a[2]');
    expect(instanciaDaPeca('a/p1')).toBe('a');
  });

  it('sem / (ou com / no início) devolve null', () => {
    expect(instanciaDaPeca('latE')).toBeNull();
    expect(instanciaDaPeca('/p1')).toBeNull();
  });
});
