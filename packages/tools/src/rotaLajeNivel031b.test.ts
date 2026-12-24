import { describe, expect, it } from 'vitest';
import { planejarLigacaoDeTodos } from '@hestia/engine';
import { familiaDaBiblioteca, makeLevel, type CircuitoEletrico, type Component } from '@hestia/model';
import { gravarLigacoes } from './ligarQuadro.ts';
import { makeEnv } from './testEnv.ts';

/* Item 7: rota automática no pavimento superior grava o eletroduto em cota relativa ao nível, sem subir acima da cobertura. */
describe('rota automática em nível elevado usa cota local', () => {
  it('eletrodutos do pavimento superior ficam abaixo da laje (não somam a elevação do nível)', () => {
    const { store } = makeEnv();
    for (const id of ['fam_quadro_distribuicao_eletrico', 'fam_eletrica_tubo_corte', 'fam_caixa_4x4', 'fam_tomada_2p_t']) {
      store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
    }
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3.1 }) });
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Cobertura', elevation: 6.35 }) });
    store.exec({ type: 'setNotaProjeto', chave: 'eletroduto.descontoLaje', valor: 100 });
    const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
      id, kind: 'component', familyId, typeId: null, levelId: 'lv_1', order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    });
    store.exec({ type: 'addComponent', component: comp('qd', 'fam_quadro_distribuicao_eletrico', 0, 2, { values: { hInst: 1500 } }) });
    store.exec({ type: 'addComponent', component: comp('cx1', 'fam_caixa_4x4', 6, 2, { values: { hInst: 400 } }) });
    store.exec({ type: 'addComponent', component: comp('t1', 'fam_tomada_2p_t', 6, 2, { caixaId: 'cx1', values: { hInst: 400 } }) });
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } as CircuitoEletrico,
    });
    const antes = new Set(Object.keys(store.project.elements));
    const r = gravarLigacoes(store, 'lv_1', planejarLigacaoDeTodos(store.project));
    expect(r.recusados).toEqual([]);
    const novos = Object.values(store.project.elements).filter((e): e is Component => e.kind === 'component' && !antes.has(e.id));
    expect(novos.length).toBeGreaterThan(0);
    for (const e of novos) {
      expect(e.z, `${e.id} ${e.familyId}`).toBeLessThan(3.3);
      expect(e.z).toBeGreaterThan(-0.1);
    }
  });
});
