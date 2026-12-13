import { FAMILIA_ARMARIO, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { CHAVE_RECENTES, LIMITE_RECENTES, lerRecentes, registrarRecente, removerRecente } from './criadorRecentes.ts';

const clone = <T,>(x: T): T => structuredClone(x);

class Memoria {
  readonly itens = new Map<string, string>();
  getItem(chave: string): string | null { return this.itens.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.itens.set(chave, valor); }
  remover(chave: string): void { this.itens.delete(chave); }
}

let storage: Memoria;
beforeEach(() => { storage = new Memoria(); });

const familia = (id: string, criadorTipo?: string): Familia => ({ ...clone(FAMILIA_ARMARIO), id, nome: `Móvel ${id}`, ...(criadorTipo === undefined ? {} : { criadorTipo }) });

describe('recentes do criador', () => {
  it('guarda a família inteira e o tipo; a mais nova fica na frente', () => {
    registrarRecente(storage, familia('a', 'sofa'), 'sofa', 10);
    const lista = registrarRecente(storage, familia('b', 'cadeira'), 'cadeira', 20);
    expect(lista.map((r) => r.familia.id)).toEqual(['b', 'a']);
    expect(lista.map((r) => r.tipo)).toEqual(['cadeira', 'sofa']);
    expect(lerRecentes(storage).map((r) => r.familia.nome)).toEqual(['Móvel b', 'Móvel a']);
  });

  it('reabrir a mesma família atualiza a posição em vez de duplicar', () => {
    registrarRecente(storage, familia('a', 'sofa'), 'sofa', 10);
    registrarRecente(storage, familia('b', 'sofa'), 'sofa', 20);
    const lista = registrarRecente(storage, { ...familia('a', 'sofa'), nome: 'Móvel a editado' }, 'sofa', 30);
    expect(lista.map((r) => r.familia.id)).toEqual(['a', 'b']);
    expect(lista[0]!.familia.nome).toBe('Móvel a editado');
    expect(lista[0]!.abertoEm).toBe(30);
  });

  it('limita a lista e usa o criadorTipo quando o tipo não é passado', () => {
    for (let i = 0; i < LIMITE_RECENTES + 3; i++) registrarRecente(storage, familia(`f${i}`, 'mesa'), undefined, i);
    const lista = lerRecentes(storage);
    expect(lista).toHaveLength(LIMITE_RECENTES);
    expect(lista.every((r) => r.tipo === 'mesa')).toBe(true);
  });

  it('remove pelo id da família', () => {
    registrarRecente(storage, familia('a'), null, 1);
    registrarRecente(storage, familia('b'), null, 2);
    expect(removerRecente(storage, 'a').map((r) => r.familia.id)).toEqual(['b']);
  });

  it('texto corrompido, item estranho e família inválida viram lista vazia (ou são descartados)', () => {
    storage.setItem(CHAVE_RECENTES, '{');
    expect(lerRecentes(storage)).toEqual([]);
    storage.setItem(CHAVE_RECENTES, JSON.stringify({ itens: 'x' }));
    expect(lerRecentes(storage)).toEqual([]);
    const invalida = familia('ruim');
    invalida.parametros = invalida.parametros.filter((p) => p.id !== 'L');
    storage.setItem(CHAVE_RECENTES, JSON.stringify({ itens: [null, 3, { familia: {} }, { familia: invalida }] }));
    expect(lerRecentes(storage)).toEqual([]);
    storage.setItem(CHAVE_RECENTES, JSON.stringify({ itens: [{ tipo: 'sofa', abertoEm: 7, familia: familia('boa', 'sofa') }] }));
    const lista = lerRecentes(storage);
    expect(lista).toHaveLength(1);
    expect(lista[0]!.familia.id).toBe('boa');
    expect(lista[0]!.tipo).toBe('sofa');
    expect(lista[0]!.abertoEm).toBe(7);
  });

  it('armazenamento que lança não quebra a leitura', () => {
    const quebrado = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
    expect(lerRecentes(quebrado)).toEqual([]);
    expect(() => registrarRecente(quebrado, familia('a'))).not.toThrow();
  });
});
