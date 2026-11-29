import { FAMILIA_ARMARIO, adicionarAninhado, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { moverAninhado } from './aninhadoMover.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

/** Armário com um aninhado `a` na origem dada, apontando para `familiaId`. */
const comAninhado = (origem: [string, string, string], familiaId = 'outra'): Familia => {
  const f = structuredClone(FAMILIA_ARMARIO);
  expect(adicionarAninhado(f, { id: 'a', nome: 'Módulo', familiaId, valores: {}, origem })).toBeNull();
  return f;
};

const origemDe = (): readonly string[] | undefined =>
  estado().familia().aninhados.find((x) => x.id === 'a')?.origem;

beforeEach(() => {
  estado().novaFamilia(comAninhado(['100', '0', '0']));
  estado().ocultar();
});

describe('moverAninhado', () => {
  it('soma o delta em mm na origem e cria um passo de desfazer', () => {
    expect(moverAninhado('a', [25, 0, -10])).toBeNull();
    expect(origemDe()).toEqual(['125', '0', '-10']);
    expect(estado().historico.podeDesfazer).toBe(true);
  });

  it('um único desfazer volta à origem original', () => {
    moverAninhado('a', [25, 0, -10]);
    estado().desfazer();
    expect(origemDe()).toEqual(['100', '0', '0']);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('delta zero não grava e não cria passo', () => {
    expect(moverAninhado('a', [0, 0, 0])).toBeNull();
    expect(estado().historico.podeDesfazer).toBe(false);
    expect(origemDe()).toEqual(['100', '0', '0']);
  });

  it('id inexistente recusa com o motivo e não muda nada', () => {
    expect(moverAninhado('zz', [10, 0, 0])).toBe('módulo aninhado não encontrado');
    expect(origemDe()).toEqual(['100', '0', '0']);
    expect(estado().historico.podeDesfazer).toBe(false);
  });

  it('origem com parâmetro mantém a fórmula e soma o deslocamento como termo fixo', () => {
    estado().novaFamilia(comAninhado(['L - esp', '0', '0']));
    expect(moverAninhado('a', [15, 0, 0])).toBeNull();
    expect(origemDe()?.[0]).toBe('(L - esp) + 15');
  });

  it('a resolução desloca as peças do aninhado pelo mesmo delta (15 mm = 0,015 m)', () => {
    estado().novaFamilia(comAninhado(['L - esp', '0', '0'], 'fam_gaveta'));
    const xDoAninhado = (): number => {
      const peca = resolucaoCorrente().pecas.find((p) => p.deAninhado === 'a');
      if (peca === undefined) throw new Error('sem peças do aninhado');
      return peca.origem[0];
    };
    const antes = xDoAninhado();
    expect(moverAninhado('a', [15, 0, 0])).toBeNull();
    expect(xDoAninhado() - antes).toBeCloseTo(0.015, 6);
  });
});
