import { describe, expect, it } from 'vitest';
import type { ConjuntoSimbolos, DesenhoSimbolo, Project } from '@hestia/model';
import { alternarVistaDoDesenho, copiarConjunto, familiasDoProjeto, idDeCopia, listaComConjunto, listaSemConjunto, nomeDeCopia } from './edicaoConjunto.ts';

const conjunto = (id: string, nome: string, extra: Partial<ConjuntoSimbolos> = {}): ConjuntoSimbolos => ({
  id, nome, origem: 'escritorio', escala: 'modelo', desenhos: {}, ...extra,
});

const desenho: DesenhoSimbolo = { id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }] };

describe('edição da lista de conjuntos', () => {
  it('troca o conjunto pelo id e acrescenta o novo no fim', () => {
    const a = conjunto('a', 'A');
    const b = conjunto('b', 'B');
    expect(listaComConjunto([a, b], { ...a, nome: 'A2' }).map((c) => c.nome)).toEqual(['A2', 'B']);
    expect(listaComConjunto([a, b], conjunto('c', 'C')).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  it('remove pelo id sem tocar nos demais', () => {
    expect(listaSemConjunto([conjunto('a', 'A'), conjunto('b', 'B')], 'a').map((c) => c.id)).toEqual(['b']);
  });

  it('id de cópia não repete e nunca usa o id do programa', () => {
    expect(idDeCopia([], 'a')).toBe('a');
    expect(idDeCopia([conjunto('a', 'A')], 'a')).toBe('a_2');
    expect(idDeCopia([conjunto('a', 'A'), conjunto('a_2', 'A2')], 'a')).toBe('a_3');
    expect(idDeCopia([], 'programa')).toBe('conjunto');
  });

  it('a cópia é profunda e nasce do escritório', () => {
    const original = conjunto('a', 'A', { escala: 'papel', fallbackId: 'b', desenhos: { fam_x: desenho } });
    const copia = copiarConjunto(original, 'c', 'C');
    expect(copia).toMatchObject({ id: 'c', nome: 'C', origem: 'escritorio', escala: 'papel', fallbackId: 'b' });
    expect(copia.desenhos.fam_x).toEqual(desenho);
    expect(copia.desenhos.fam_x).not.toBe(desenho);
  });

  it('nome de cópia não repete', () => {
    expect(nomeDeCopia('Escritório', [])).toBe('Escritório 2');
    expect(nomeDeCopia('Escritório', ['Escritório 2'])).toBe('Escritório 3');
    expect(nomeDeCopia('', [])).toBe('Conjunto 2');
  });
});

describe('vistas do desenho e famílias', () => {
  it('liga e desliga a vista, mantendo ao menos uma', () => {
    expect(alternarVistaDoDesenho(desenho, 'corte', true).vistas).toEqual(['planta', 'corte']);
    expect(alternarVistaDoDesenho(desenho, 'corte', true)).not.toBe(desenho);
    expect(alternarVistaDoDesenho(desenho, 'planta', false)).toBe(desenho);
    const duas = alternarVistaDoDesenho(desenho, 'corte', true);
    expect(alternarVistaDoDesenho(duas, 'planta', false).vistas).toEqual(['corte']);
  });

  it('lista as famílias do projeto por nome', () => {
    const p = { componentFamilies: { b: { id: 'b', nome: 'Zeta' }, a: { id: 'a', nome: 'Alfa' } } } as unknown as Pick<Project, 'componentFamilies'>;
    expect(familiasDoProjeto(p)).toEqual([{ id: 'a', nome: 'Alfa' }, { id: 'b', nome: 'Zeta' }]);
    expect(familiasDoProjeto({})).toEqual([]);
  });
});
