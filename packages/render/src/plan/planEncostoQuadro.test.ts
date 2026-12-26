import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { encostosDosLigadosAoQuadro } from './planEncostoQuadro.ts';

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

/* Trecho horizontal de 500 mm que começa em x = 0,4; o símbolo do quadro vai até x = 0,3. */
function cena(ligado: boolean): Project {
  const ids = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido'];
  const lig = (componenteId: string, ligacaoId: string) => (ligado ? { componenteId, ligacaoId } : undefined);
  const qd = comp('qd', ids[0]!, { ligacoes: ligado ? { a: lig('t1', 'a')! } : {} });
  const t1 = comp('t1', ids[1]!, { typeId: 'dn20', x: 0.4, inclinacao: [Math.PI / 2, 0], values: { L: 500, DN: 20 }, ligacoes: ligado ? { a: lig('qd', 'a')! } : {} });
  return {
    ...createEmptyProject('t'),
    componentFamilies: Object.fromEntries(ids.map((id) => [id, familiaDaBiblioteca(id)!])),
    elements: { qd, t1 },
  };
}
const quadros = [{ minX: 0.1, minY: -0.05, maxX: 0.3, maxY: 0.05 }];

describe('eletroduto ligado ao quadro chega ao símbolo', () => {
  it('desenha os dois lados do tubo da ponta até o símbolo', () => {
    const s = encostosDosLigadosAoQuadro(cena(true), 'lv_0', undefined, quadros, { ink: '#000' });
    expect(s).toHaveLength(2);
    for (const linha of s) {
      expect(linha.pts[0]!.x).toBeCloseTo(0.4, 3);
      expect(linha.pts[1]!.x).toBeCloseTo(0.3, 3);
      expect(Math.abs(linha.pts[0]!.y)).toBeCloseTo(0.01, 3);
    }
  });

  it('sem ligação não desenha nada', () => {
    expect(encostosDosLigadosAoQuadro(cena(false), 'lv_0', undefined, quadros, { ink: '#000' })).toEqual([]);
  });
});
