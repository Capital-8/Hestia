import { createEmptyProject } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { precisaDeTipoEspelhado } from './ifcOpeningTypes.ts';

describe('operação da janela e tipo espelhado', () => {
  it('só pede tipo espelhado quando inverter a mão muda a operação de alguma folha', () => {
    const base = createEmptyProject('x');
    const janela = Object.values(base.openingTypes).find((t) => t.kind === 'window' && t.plan === 'hinged')!;
    const correr = Object.values(base.openingTypes).find((t) => t.kind === 'window' && t.plan === 'sliding')!;
    expect(precisaDeTipoEspelhado(janela, true)).toBe(true);
    expect(precisaDeTipoEspelhado(janela, false)).toBe(false);
    expect(precisaDeTipoEspelhado(correr, true)).toBe(false);
  });
});
