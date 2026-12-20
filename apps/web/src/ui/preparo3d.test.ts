import { describe, expect, it } from 'vitest';
import { iniciarPreparo3d, registrarPreparo3d } from './preparo3d.ts';

describe('ponte do preparo 3D em segundo plano', () => {
  it('registra uma única origem do preparo e a solta ao desmontar (sem manter cena extra)', () => {
    let chamadas = 0;
    registrarPreparo3d(() => {
      chamadas++;
      return { montados: 2, total: 5 };
    });
    expect(iniciarPreparo3d()).toEqual({ montados: 2, total: 5 });
    expect(chamadas).toBe(1);
    registrarPreparo3d(null);
    expect(iniciarPreparo3d()).toBeNull();
    expect(chamadas).toBe(1);
  });
});
