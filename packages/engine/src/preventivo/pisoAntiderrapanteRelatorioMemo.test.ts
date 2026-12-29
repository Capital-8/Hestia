import { describe, expect, it } from 'vitest';
import { ProjectStore, type Component } from '@hestia/model';
import { familiaExtintorTeste, salaIsolada } from './fixturePreventivo.ts';
import {
  estatisticasPisoAntiderrapante,
  relatorioPisoAntiderrapante,
  zerarEstatisticasPisoAntiderrapante,
} from './pisoAntiderrapante.ts';

/** Projeto com ambiente marcado e um componente comum: mover o componente não muda o relatório de piso. */
function cenario(): ProjectStore {
  const s = salaIsolada(10, 8, [familiaExtintorTeste('fam_inc_extintor_pqs')]);
  s.exec({ type: 'updateElements', ids: ['sala'], patch: { pisoAntiderrapante: 'Classe 2' } });
  s.exec({
    type: 'addComponent',
    component: {
      id: 'c1', kind: 'component', familyId: 'fam_inc_extintor_pqs', typeId: 'padrao', levelId: 'lv_0',
      order: 5, x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    } as Component,
  });
  return s;
}

describe('relatório de piso antiderrapante: cache por conteúdo e sem varrer o projeto à toa', () => {
  it('mover um componente reaproveita o relatório; mover o ambiente marcado recalcula só a área dele', () => {
    const s = cenario();
    zerarEstatisticasPisoAntiderrapante();
    const r0 = relatorioPisoAntiderrapante(s.project);
    expect(r0.linhas).toHaveLength(1);
    expect(r0.linhas[0]!.areaM2).toBeCloseTo(80, 6);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 1, relatorios: 1 });

    // Mesmo projeto: cache por snapshot, sem relatório nem área.
    zerarEstatisticasPisoAntiderrapante();
    expect(relatorioPisoAntiderrapante(s.project)).toBe(r0);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 0, relatorios: 0 });

    // Mover componente: nenhuma fonte do relatório mudou.
    zerarEstatisticasPisoAntiderrapante();
    s.exec({ type: 'updateComponent', id: 'c1', patch: { x: 3 } });
    const r1 = relatorioPisoAntiderrapante(s.project);
    expect(r1).toBe(r0);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 0, relatorios: 0 });

    // Mover o ambiente marcado: refaz uma área e o relatório.
    zerarEstatisticasPisoAntiderrapante();
    s.exec({ type: 'updateElements', ids: ['sala'], patch: { point: { x: 5.2, y: 4.1 } } });
    const r2 = relatorioPisoAntiderrapante(s.project);
    expect(r2).not.toBe(r0);
    expect(r2.linhas[0]!.areaM2).toBeCloseTo(80, 6);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 1, relatorios: 1 });

    // Projeto sem marcação: não percorre os níveis para montar linhas vazias.
    const vazio = salaIsolada(10, 8).project;
    expect(relatorioPisoAntiderrapante(vazio)).toEqual({ linhas: [], porClasse: [], totalM2: 0 });
  });
});
