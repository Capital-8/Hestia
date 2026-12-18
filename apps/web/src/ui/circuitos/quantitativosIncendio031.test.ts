import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Component, type Project } from '@hestia/model';
import { quantitativosIncendio, quantitativosIncendioTexto } from './quantitativosIncendio.ts';

/* 0.3.0: abrigo de gás, ventilação permanente e suporte de extintor entram no quantitativo pela legenda de incêndio. */

function componente(p: Project, id: string, familyId: string): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id };
}

describe('quantitativo de incêndio: itens novos (0.3.0)', () => {
  it('conta as três famílias na ordem da legenda com o rótulo da legenda', () => {
    const p = createEmptyProject('prev031');
    p.elements.s = componente(p, 's', 'fam_inc_suporte_extintor');
    p.elements.a = componente(p, 'a', 'fam_inc_abrigo_gas');
    p.elements.v = componente(p, 'v', 'fam_inc_ventilacao_permanente');
    p.elements.v2 = componente(p, 'v2', 'fam_inc_ventilacao_permanente');
    const linhas = quantitativosIncendio(p);
    expect(linhas).toEqual([
      { familiaId: 'fam_inc_abrigo_gas', tipoId: 'gas2', rotulo: 'Abrigo de gás', quantidade: 1 },
      { familiaId: 'fam_inc_ventilacao_permanente', tipoId: 'par', rotulo: 'Ventilação permanente', quantidade: 2 },
      { familiaId: 'fam_inc_suporte_extintor', tipoId: 'parede', rotulo: 'Suporte de extintor', quantidade: 1 },
    ]);
    expect(quantitativosIncendioTexto(linhas).split('\n')).toEqual([
      '1 × Abrigo de gás (gas2)',
      '2 × Ventilação permanente (par)',
      '1 × Suporte de extintor (parede)',
      'Total de peças: 4',
    ]);
  });
});
