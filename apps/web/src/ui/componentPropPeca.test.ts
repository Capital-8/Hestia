import { describe, expect, it } from 'vitest';
import { diagnosticarRede, posicionarConexao, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component } from '@hestia/model';
import { reaplicarTipoPeloPainel, resumoPecasDaSelecao, trocarPecaPeloPainel } from './componentPropPeca.ts';

const TUBO = 'fam_pvc_esgoto_tubo_corte';
const JOELHO = 'fam_pvc_esgoto_joelho90';
const CURVA = 'fam_pvc_esgoto_curva90_longa';

function cenarioJoelho() {
  const store = new ProjectStore(createEmptyProject('ui-m11'));
  const lv = store.project.levels[0]!.id;
  const fTubo = familiaDaBiblioteca(TUBO)!;
  const fJoelho = familiaDaBiblioteca(JOELHO)!;
  const fCurva = familiaDaBiblioteca(CURVA)!;
  for (const f of [fTubo, fJoelho, fCurva]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });

  const t1 = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 100, { id: 't1', levelId: lv })!;
  const t2 = trechoDeTubo([2, 0, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't2', levelId: lv })!;
  const pos = posicionarConexao(fJoelho, [2, 0, 0.5], { tipo: 'curva90', familiaId: JOELHO, direcoes: [[-1, 0, 0], [0, 1, 0]], diametros: [100, 100] })!;
  store.exec({ type: 'addComponent', component: t1 });
  store.exec({ type: 'addComponent', component: t2 });
  store.exec({
    type: 'addComponent',
    component: { id: 'j1', kind: 'component', familyId: JOELHO, typeId: pos.typeId ?? null, levelId: lv, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: 'J1' },
  });
  const idA = fTubo.ligacoes![0]!.id;
  const idB = fTubo.ligacoes![1]!.id;
  store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[0]!, b: 't1', ligacaoB: idB });
  store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[1]!, b: 't2', ligacaoB: idA });
  return store;
}

describe('componentPropPeca (M11 UI)', () => {
  it('resume opções compatíveis e aplica troca pelo painel com 1 desfazer', () => {
    const store = cenarioJoelho();
    const snapAntes = JSON.stringify(store.project);
    const j = store.project.elements['j1'] as Component;
    const resumo = resumoPecasDaSelecao(store.project, [j]);
    expect(resumo.atualFamilyId).toBe(JOELHO);
    expect(resumo.opcoes.some((o) => o.familyId === CURVA && o.compativel)).toBe(true);

    const res = trocarPecaPeloPainel(store, [j.id], CURVA);
    expect(res.ok).toBe(true);
    expect(res.trocadas).toBe(1);
    expect((store.project.elements['j1'] as Component).familyId).toBe(CURVA);
    expect(diagnosticarRede(store.project).filter((d) => d.codigo === 'conexao_afastada')).toEqual([]);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(snapAntes);
  });

  it('reaplica regra do tipo pelo botão em 1 transação', () => {
    const store = cenarioJoelho();
    store.exec({ type: 'setTipoTubulacaoEdicao', tipoId: 'pvc_esgoto', edicao: { regras: { curva90: CURVA } } });
    const res = reaplicarTipoPeloPainel(store, 't1');
    expect(res.ok).toBe(true);
    expect(res.trocadas).toBe(1);
    expect(isComponent(store.project.elements['j1']) && store.project.elements['j1'].familyId).toBe(CURVA);
  });
});
