import { FAMILIA_ARMARIO } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  idsSelecionados,
  mostrarNaLista,
  ocultarNaLista,
  ocultasValidas,
  outrasPecas,
  resolverSequenciaOcultar,
  semOcultas,
} from './familiaOcultar.ts';

/*
 * Regras puras do Hide do editor de famílias: as mesmas teclas do Hide in View do projeto (HH oculta, HR reexibe),
 * seleção múltipla e o "Ocultar outras". Nada aqui toca na família: a lista e o plano de corte não mudam.
 */

describe('sequências HH e HR', () => {
  it('HH oculta e HR reexibe, com o buffer igual ao do projeto', () => {
    expect(resolverSequenciaOcultar('', 'h')).toEqual({ tipo: 'pendente', buffer: 'H' });
    expect(resolverSequenciaOcultar('H', 'h')).toEqual({ tipo: 'acao', acao: 'ocultar' });
    expect(resolverSequenciaOcultar('', 'r')).toBeNull();
    expect(resolverSequenciaOcultar('R', 'r')).toBeNull();
    expect(resolverSequenciaOcultar('H', 'r')).toEqual({ tipo: 'acao', acao: 'mostrar' });
  });

  it('qualquer outra tecla não pertence às sequências', () => {
    expect(resolverSequenciaOcultar('', 'x')).toBeNull();
    expect(resolverSequenciaOcultar('H', 'x')).toBeNull();
    expect(resolverSequenciaOcultar('', '1')).toBeNull();
  });
});

describe('listas de peças ocultas', () => {
  it('a seleção é a múltipla mais a principal, sem repetir', () => {
    expect(idsSelecionados({ sel: 'latD', pecasSel: ['latE', 'latD'] })).toEqual(['latE', 'latD']);
    expect(idsSelecionados({ sel: null, pecasSel: ['base'] })).toEqual(['base']);
    expect(idsSelecionados({ sel: null, pecasSel: [] })).toEqual([]);
  });

  it('ocultar acrescenta sem repetir; mostrar tira só os ids pedidos', () => {
    expect(ocultarNaLista(['latE'], ['latE', 'latD'])).toEqual(['latE', 'latD']);
    expect(ocultarNaLista([], ['porta'])).toEqual(['porta']);
    expect(mostrarNaLista(['latE', 'latD', 'base'], ['latE'])).toEqual(['latD', 'base']);
    expect(mostrarNaLista(['porta'], ['base'])).toEqual(['porta']);
  });

  it('Ocultar outras mantém só o que está na seleção', () => {
    expect(outrasPecas(['latE', 'latD', 'base'], ['latD'])).toEqual(['latE', 'base']);
    expect(outrasPecas(['latE', 'latD'], ['latE', 'latD'])).toEqual([]);
  });

  it('peças excluídas da família saem da lista de ocultas', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    expect(ocultasValidas(familia, ['latE', 'nao_existe'])).toEqual(['latE']);
    expect(ocultasValidas(familia, ['nao_existe'])).toEqual([]);
    expect(ocultasValidas(familia, [])).toEqual([]);
  });

  it('filtrar o desenho tira as ocultas e mantém as demais', () => {
    const pecas = [{ id: 'latE' }, { id: 'latD' }, { id: 'base' }];
    expect(semOcultas(pecas, ['latD'])).toEqual([{ id: 'latE' }, { id: 'base' }]);
    expect(semOcultas(pecas, [])).toEqual(pecas);
  });
});
