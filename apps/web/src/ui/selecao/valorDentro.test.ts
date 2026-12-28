import { describe, expect, it } from 'vitest';
import { dentro } from './Valor.tsx';

describe('etiqueta dentro da vista', () => {
  it('encosta por dentro na borda, sem mexer no que já cabe nem no que está longe', () => {
    expect(dentro(990, 100, 1000)).toBe(946);
    expect(dentro(10, 100, 1000)).toBe(54);
    expect(dentro(500, 100, 1000)).toBe(500);
    expect(dentro(1800, 100, 1000)).toBe(1800);
  });
});
