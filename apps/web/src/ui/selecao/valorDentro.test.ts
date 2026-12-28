import { describe, expect, it } from 'vitest';
import { aoLongo, dentro } from './Valor.tsx';

describe('etiqueta dentro da vista', () => {
  it('encosta por dentro na borda, sem mexer no que já cabe nem no que está longe', () => {
    expect(dentro(990, 100, 1000)).toBe(946);
    expect(dentro(10, 100, 1000)).toBe(54);
    expect(dentro(500, 100, 1000)).toBe(500);
    expect(dentro(1800, 100, 1000)).toBe(1800);
  });
});

describe('etiqueta além do fim da seta', () => {
  it('a borda próxima começa no ponto dado, contando a meia medida na direção', () => {
    expect(aoLongo({ x: 100, y: 50 }, { x: 1, y: 0 }, 116, 20)).toEqual({ x: 158, y: 50 });
    expect(aoLongo({ x: 100, y: 50 }, { x: 0, y: 1 }, 116, 20)).toEqual({ x: 100, y: 60 });
  });
});
