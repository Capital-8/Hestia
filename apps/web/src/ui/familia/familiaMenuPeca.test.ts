import { describe, expect, it } from 'vitest';
import { menuDaPeca, type RotulosMenuPeca } from './familiaMenuPeca.ts';

/*
 * Menu do botão direito na peça: as mesmas ações do Hide in View do projeto, com HH (Ocultar), HI (Ocultar outras/isolar)
 * e HR (Mostrar tudo). "Mostrar tudo" fica indisponível quando não há nada oculto.
 */

const ROTULOS: RotulosMenuPeca = {
  ocultar: 'Ocultar',
  ocultarDica: 'Oculta as peças selecionadas no editor (HH). Não apaga nem muda o plano de corte',
  ocultarOutras: 'Ocultar outras (isolar)',
  ocultarOutrasDica: 'Deixa visíveis só as peças selecionadas (HI)',
  mostrarTudo: 'Mostrar tudo',
  mostrarTudoDica: 'Volta a mostrar todas as peças (HR)',
  nadaOculto: 'Nada oculto',
};

describe('menu de contexto da peça', () => {
  it('traz Ocultar, Ocultar outras/isolar e Mostrar tudo, com os atalhos do projeto', () => {
    const itens = menuDaPeca(ROTULOS, true);
    expect(itens.map((i) => [i.id, i.label, i.shortcut])).toEqual([
      ['ocultarPeca', 'Ocultar', 'HH'],
      ['ocultarOutrasPecas', 'Ocultar outras (isolar)', 'HI'],
      ['mostrarTodasPecas', 'Mostrar tudo', 'HR'],
    ]);
    expect(itens.map((i) => i.hint)).toEqual([ROTULOS.ocultarDica, ROTULOS.ocultarOutrasDica, ROTULOS.mostrarTudoDica]);
  });

  it('sem peças ocultas, Mostrar tudo fica esmaecido com o motivo', () => {
    const itens = menuDaPeca(ROTULOS, false);
    expect(itens[2]).toMatchObject({ id: 'mostrarTodasPecas', disabled: true, hint: ROTULOS.nadaOculto });
    expect(itens[0]!.disabled).toBeUndefined();
    expect(itens[1]!.disabled).toBeUndefined();
  });
});
