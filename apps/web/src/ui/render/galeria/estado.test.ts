/**
 * Seleção e `Esc` da galeria (W10c), com valores literais: a seleção mantém no máximo duas
 * capturas (as da comparação) e o `Esc` fecha ampliada → comparação → galeria, nunca a view.
 */

import { describe, expect, it } from 'vitest';
import { alvoDoEsc, alternarSelecao, SELECAO_MAX } from './estado.ts';

describe('alternarSelecao', () => {
  it('marca, desmarca e mantém no máximo duas', () => {
    expect(SELECAO_MAX).toBe(2);
    expect(alternarSelecao([], 'a.png')).toEqual(['a.png']);
    expect(alternarSelecao(['a.png'], 'b.png')).toEqual(['a.png', 'b.png']);
    expect(alternarSelecao(['a.png', 'b.png'], 'a.png')).toEqual(['b.png']);
    expect(alternarSelecao(['a.png', 'b.png'], 'c.png')).toEqual(['b.png', 'c.png']);
    expect(alternarSelecao(['a.png', 'b.png'], 'b.png')).toEqual(['a.png']);
  });

  it('não muta a seleção atual', () => {
    const atual = ['a.png'];
    const nova = alternarSelecao(atual, 'b.png');
    expect(atual).toEqual(['a.png']);
    expect(nova).not.toBe(atual);
  });
});

describe('alvoDoEsc', () => {
  it('fecha a ampliada, depois a comparação, e só então a galeria', () => {
    expect(alvoDoEsc({ visualizando: true, comparando: true })).toBe('visualizador');
    expect(alvoDoEsc({ visualizando: false, comparando: true })).toBe('comparador');
    expect(alvoDoEsc({ visualizando: false, comparando: false })).toBe('galeria');
  });
});
