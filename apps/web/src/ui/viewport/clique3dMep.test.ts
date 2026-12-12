import { describe, expect, it } from 'vitest';
import { ferramentaDeTracadoMep, permiteArrastoDeCorpo3d } from './clique3dMep.ts';

describe('roteamento do clique MEP no 3D', () => {
  it('Tubo, Eletroduto e Ligar são ferramentas de traçado: o clique pertence a elas', () => {
    expect(ferramentaDeTracadoMep('tubo')).toBe(true);
    expect(ferramentaDeTracadoMep('eletroduto')).toBe(true);
    expect(ferramentaDeTracadoMep('ligar')).toBe(true);
    expect(ferramentaDeTracadoMep('select')).toBe(false);
    expect(ferramentaDeTracadoMep('wall')).toBe(false);
  });

  it('as ferramentas de traçado não armam o arrasto do corpo de uma peça no 3D', () => {
    expect(permiteArrastoDeCorpo3d('select')).toBe(true);
    expect(permiteArrastoDeCorpo3d('wall')).toBe(true);
    expect(permiteArrastoDeCorpo3d('tubo')).toBe(false);
    expect(permiteArrastoDeCorpo3d('eletroduto')).toBe(false);
    expect(permiteArrastoDeCorpo3d('ligar')).toBe(false);
  });
});
