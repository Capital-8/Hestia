import { FAMILIA_ARMARIO, createEmptyProject, lerVeio, type Component, type Corpo, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildComponentSolids } from './componentSolids.ts';

const tabua = (id: string, y: string, extra: Partial<Corpo> = {}): Corpo => ({
  id,
  nome: id,
  papel: 'corpo',
  material: 'comp_nogueira',
  forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '1000', altura: '150' }, comprimento: '36' },
  quadro: { origem: ['0', y, '0'] },
  ...extra,
});

describe('veio variado nos lotes do projeto (mesma conta do editor e do render)', () => {
  it('cada tábua cai em um lote de variante do mesmo material; sem variarVeio, o lote é o do material', () => {
    const fam: Familia = {
      ...structuredClone(FAMILIA_ARMARIO),
      id: 'veio-f',
      pecas: [],
      corpos: [tabua('t1', '(i - 1) * 160', { variarVeio: 'tabuas', repetir: '3' }), tabua('t3', '600')],
    };
    const p = createEmptyProject('t');
    p.componentFamilies = { 'veio-f': fam };
    const levelId = p.levels[0]!.id;
    const comp: Component = { id: 'c1', kind: 'component', familyId: 'veio-f', typeId: null, levelId, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1' };
    p.elements.c1 = comp;
    const ids = buildComponentSolids(p, levelId).map((b) => b.materialId);
    const comVeio = ids.filter((i) => lerVeio(i) !== null);
    expect(comVeio.length).toBe(3);
    expect(new Set(comVeio.map((i) => lerVeio(i)!.base)).size).toBe(1);
    expect(new Set(comVeio).size).toBe(3);
    expect(ids.some((i) => lerVeio(i) === null)).toBe(true);
  });
});
