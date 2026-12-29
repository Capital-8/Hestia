import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, makeWall, type Component, type Familia } from '../../index.ts';
import {
  estatisticasLegendaPreventivo,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  zerarEstatisticasLegendaPreventivo,
} from './legendaIncendio.ts';

function cenario(): ProjectStore {
  const p = createEmptyProject('legenda');
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs') as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: 'pqs6', levelId: 'lv_0', order: 2,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: '',
  } as Component;
  p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return new ProjectStore(p);
}

describe('legenda e quantitativo do preventivo: cache por conteúdo entre versões', () => {
  it('mover parede não recalcula; mover componente recalcula uma vez', () => {
    const s = cenario();
    zerarEstatisticasLegendaPreventivo();
    const legenda = itensLegendaPreventivo(s.project, { lang: 'pt' });
    expect(legenda).toHaveLength(1);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ calculos: 1, acertos: 0 });

    zerarEstatisticasLegendaPreventivo();
    s.exec({ type: 'setWallEnds', id: 'w1', a: { x: 0, y: 1 }, b: { x: 4, y: 1 } });
    expect(itensLegendaPreventivo(s.project, { lang: 'pt' })).toEqual(legenda);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ calculos: 0, acertos: 1 });

    zerarEstatisticasLegendaPreventivo();
    s.exec({ type: 'updateComponent', id: 'c1', patch: { x: 2 } });
    expect(itensLegendaPreventivo(s.project, { lang: 'pt' })).toEqual(legenda);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ calculos: 1, acertos: 0 });
  });

  it('quantitativo: parede não invalida, componente invalida, mesmo projeto reaproveita', () => {
    const s = cenario();
    zerarEstatisticasLegendaPreventivo();
    const linhas = linhasQuantitativoPreventivo(s.project, 'pt');
    expect(linhas).toHaveLength(1);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ quantitativos: 1, acertosQuantitativo: 0 });

    zerarEstatisticasLegendaPreventivo();
    expect(linhasQuantitativoPreventivo(s.project, 'pt')).toBe(linhas);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ quantitativos: 0, acertosQuantitativo: 1 });

    s.exec({ type: 'setWallEnds', id: 'w1', a: { x: 0, y: 1 }, b: { x: 4, y: 1 } });
    zerarEstatisticasLegendaPreventivo();
    expect(linhasQuantitativoPreventivo(s.project, 'pt')).toBe(linhas);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ quantitativos: 0, acertosQuantitativo: 1 });

    s.exec({ type: 'updateComponent', id: 'c1', patch: { x: 2 } });
    zerarEstatisticasLegendaPreventivo();
    expect(linhasQuantitativoPreventivo(s.project, 'pt')).toEqual(linhas);
    expect(estatisticasLegendaPreventivo()).toMatchObject({ quantitativos: 1, acertosQuantitativo: 0 });
  });
});
