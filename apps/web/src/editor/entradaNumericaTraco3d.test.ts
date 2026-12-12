import { describe, expect, it } from 'vitest';
import { aceitaCaractereNumerico } from './entradaNumerica.ts';

describe('entrada numérica do traçado 3D', () => {
  it('aceita o separador de coordenada relativa x;y;z depois do primeiro dígito', () => {
    expect(aceitaCaractereNumerico(';', '1')).toBe(true);
    expect(aceitaCaractereNumerico(';', '1,5')).toBe(true);
  });
});
