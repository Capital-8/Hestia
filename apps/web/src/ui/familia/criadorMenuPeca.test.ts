import { describe, expect, it } from 'vitest';
import { menuDaPecaCriador, type RotulosMenuCriador } from './criadorMenuPeca.ts';

const ROTULOS: RotulosMenuCriador = {
  trocar: 'Trocar peça…',
  trocarDica: 'Substitui a peça por outra da biblioteca',
  variacao: 'Salvar como variação',
  variacaoDica: 'Guarda uma cópia em Meus modelos',
};

describe('menu do criador na peça', () => {
  it('traz Trocar peça (só com seleção) e Salvar como variação, depois das ações de ocultar', () => {
    const itens = menuDaPecaCriador(ROTULOS, true);
    expect(itens.map((i) => [i.id, i.label, i.separatorBefore ?? false])).toEqual([
      ['trocarPeca', 'Trocar peça…', true],
      ['salvarVariacao', 'Salvar como variação', false],
    ]);
    expect(itens[0]!.disabled).toBe(false);
    expect(itens[1]!.disabled).toBeUndefined();
  });

  it('sem peça selecionada, Trocar peça fica esmaecido; Salvar variação continua', () => {
    const itens = menuDaPecaCriador(ROTULOS, false);
    expect(itens[0]).toMatchObject({ id: 'trocarPeca', disabled: true, hint: ROTULOS.trocarDica });
    expect(itens[1]).toMatchObject({ id: 'salvarVariacao', hint: ROTULOS.variacaoDica });
  });
});
