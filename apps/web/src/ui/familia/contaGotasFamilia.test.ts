import { describe, expect, it } from 'vitest';
import type { PecaResolvida } from '@hestia/engine';
import { aplicarNaClicada, resumoFamilia, usosDoMaterial } from './contaGotasFamilia.ts';

const pecas = [
  { id: 'cx_a', material: 'comp_carvalho' },
  { id: 'cx_b', material: 'comp_branco', faces: { topo: { material: 'comp_carvalho' } } },
  { id: 'cx_c', material: 'comp_branco' },
] as unknown as PecaResolvida[];

describe('conta-gotas da família', () => {
  it('acha peças inteiras e faces avulsas e conta como o 3D normal', () => {
    const usos = usosDoMaterial(pecas, 'comp_carvalho');
    expect(usos.map((u) => u.pecaId)).toEqual(['cx_a', 'cx_b']);
    expect(usos[1]).toMatchObject({ inteira: false, faces: ['topo'] });
    expect(resumoFamilia(usos)).toEqual({ faces: 7, elementos: 2, pavimentos: 1 });
    expect(resumoFamilia([])).toEqual({ faces: 0, elementos: 0, pavimentos: 0 });
  });
  it('aplicar na clicada recusa peça inexistente (mesma regra do modelo)', () => {
    const f = { pecas: [] } as never;
    expect(aplicarNaClicada(f, { pecaId: 'x', face: null }, 'elemento', 'comp_x')).toMatch(/não existe/);
  });
});
