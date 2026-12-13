import type { PecaResolvida } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { indicesDasPecas } from './familia3d.ts';

const pecas = [
  { id: 'a' },
  { id: 'b' },
  { id: 'a' },
  { id: 'c' },
] as unknown as PecaResolvida[];

describe('índices da seleção múltipla', () => {
  it('devolve todas as instâncias dos ids pedidos, na ordem da lista resolvida', () => {
    expect(indicesDasPecas(pecas, ['a', 'c'])).toEqual([0, 2, 3]);
    expect(indicesDasPecas(pecas, ['c', 'a'])).toEqual([0, 2, 3]);
  });

  it('lista vazia ou id inexistente não realça nada', () => {
    expect(indicesDasPecas(pecas, [])).toEqual([]);
    expect(indicesDasPecas(pecas, ['x'])).toEqual([]);
  });
});
