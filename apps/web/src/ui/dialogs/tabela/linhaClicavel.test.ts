import { describe, expect, it, vi } from 'vitest';

const mostrar = vi.hoisted(() => vi.fn());
vi.mock('../../../editor/mostrarElementos.ts', () => ({ mostrarElementos: mostrar }));

import { linhaClicavel } from './linhaClicavel.ts';

const linha = {};
const tecla = (mais: object = {}) => ({ key: 'Enter', ctrlKey: false, metaKey: false, target: linha, currentTarget: linha, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...mais });

describe('linha que leva ao desenho', () => {
  const at = linhaClicavel('pt', 'wsched-vrow', () => ['w1', 'w2']);

  it('é focável e responde a clique e Enter', () => {
    expect(at).toMatchObject({ className: 'wsched-vrow', tabIndex: 0, title: 'Clique para selecionar no desenho' });
    at.onClick!({} as never);
    at.onKeyDown!(tecla() as never);
    expect(mostrar.mock.calls).toEqual([[['w1', 'w2']], [['w1', 'w2']]]);
  });

  it('deixa passar Ctrl+Enter, outras teclas e Enter vindo de um controle dentro da linha', () => {
    mostrar.mockClear();
    for (const t of [tecla({ ctrlKey: true }), tecla({ key: 'Tab' }), tecla({ target: {} })]) at.onKeyDown!(t as never);
    expect(mostrar).not.toHaveBeenCalled();
  });

  it('sem alvos a linha fica como antes', () => {
    expect(linhaClicavel('pt', '')).toEqual({});
  });
});
