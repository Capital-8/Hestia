import { FAMILIA_ARMARIO, adicionarAninhado, excluirAninhado, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFamilia } from './familiaStore.ts';

const estado = () => useFamilia.getState();

/** Armário com dois módulos aninhados, `a` e `b`, apontando para outra família. */
const comDoisAninhados = (): Familia => {
  const f = structuredClone(FAMILIA_ARMARIO);
  const base = { nome: 'Módulo', familiaId: 'outra', valores: {}, origem: ['0', '0', '0'] as [string, string, string] };
  expect(adicionarAninhado(f, { ...base, id: 'a' })).toBeNull();
  expect(adicionarAninhado(f, { ...base, id: 'b' })).toBeNull();
  return f;
};

beforeEach(() => {
  estado().novaFamilia(comDoisAninhados());
  estado().ocultar();
});

describe('selecionarAninhado', () => {
  it('sem somar troca a seleção pelo id; null limpa', () => {
    expect(estado().aninhadosSel).toEqual([]);
    estado().selecionarAninhado('a');
    expect(estado().aninhadosSel).toEqual(['a']);
    estado().selecionarAninhado('b');
    expect(estado().aninhadosSel).toEqual(['b']);
    estado().selecionarAninhado('a');
    expect(estado().aninhadosSel).toEqual(['a']);
    estado().selecionarAninhado(null);
    expect(estado().aninhadosSel).toEqual([]);
  });

  it('com somar alterna o id: entra se ausente, sai se presente', () => {
    estado().selecionarAninhado('a');
    estado().selecionarAninhado('b', true);
    expect(estado().aninhadosSel).toEqual(['a', 'b']);
    estado().selecionarAninhado('a', true);
    expect(estado().aninhadosSel).toEqual(['b']);
  });

  it('selecionar aninhado limpa a peça própria', () => {
    estado().selecionarPeca('latE');
    estado().selecionarAninhado('a');
    expect(estado().sel).toBeNull();
    expect(estado().aninhadosSel).toEqual(['a']);
  });
});

describe('limpeza da seleção de aninhado', () => {
  it('selecionarPeca limpa aninhadosSel', () => {
    estado().selecionarAninhado('a');
    estado().selecionarPeca('latE');
    expect(estado().aninhadosSel).toEqual([]);
  });

  it('novaFamilia zera aninhadosSel', () => {
    estado().selecionarAninhado('a', true);
    estado().selecionarAninhado('b', true);
    estado().novaFamilia(comDoisAninhados());
    expect(estado().aninhadosSel).toEqual([]);
  });

  it('excluir um aninhado selecionado tira o id da seleção', () => {
    estado().selecionarAninhado('a');
    estado().selecionarAninhado('b', true);
    estado().executar('Excluir módulo aninhado', (f) => excluirAninhado(f, 'a'));
    expect(estado().aninhadosSel).toEqual(['b']);
  });

  it('um executar que não toca nos aninhados mantém a seleção', () => {
    estado().selecionarAninhado('a');
    estado().selecionarAninhado('b', true);
    estado().executar('Renomear', (f) => { f.nome = 'Outro'; return null; });
    expect(estado().aninhadosSel).toEqual(['a', 'b']);
  });
});
