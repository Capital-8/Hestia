import { planejarLigacaoDeTodos } from '@hestia/engine';
import { familiaDaBiblioteca, makeLevel, type CircuitoEletrico, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { gravarLigacoes } from './ligarQuadro.ts';
import { makeEnv } from './testEnv.ts';

/*
 * Julgamento 031, item 1: o pavimento da rota é o dos pontos/caixa que o trecho liga, nunca o da vista ativa.
 * A cena tem o quadro e o ponto só no pavimento superior; gravar com a vista no térreo ainda assim cria os
 * eletrodutos e curvas no pavimento superior.
 */

const comp = (id: string, familyId: string, levelId: string, x: number, y: number, z: number, extra: Partial<Component> = {}): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId, typeId: null, levelId, x, y, z, rotation: 0, mirrored: false, mark: id, ...extra,
});

describe('031: ligações de quadro respeitam o pavimento de cada trecho', () => {
  it('circuito no pavimento superior grava tubos e curvas no superior mesmo com a vista no térreo', () => {
    const { store } = makeEnv();
    for (const id of ['fam_quadro_distribuicao_eletrico', 'fam_eletrica_tubo_corte', 'fam_caixa_4x4', 'fam_tomada_2p_t']) {
      store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(id)!) });
    }
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }) });
    store.exec({ type: 'setNotaProjeto', chave: 'eletroduto.descontoLaje', valor: 250 });
    store.exec({ type: 'addComponent', component: comp('qd', 'fam_quadro_distribuicao_eletrico', 'lv_1', 0, 2, 0, { values: { hInst: 1500 } }) });
    store.exec({ type: 'addComponent', component: comp('cx1', 'fam_caixa_4x4', 'lv_1', 6, 2, 0, { values: { hInst: 400 } }) });
    store.exec({ type: 'addComponent', component: comp('t1', 'fam_tomada_2p_t', 'lv_1', 6, 2, 0, { caixaId: 'cx1', values: { hInst: 400 } }) });
    store.exec({
      type: 'addCircuitoEletrico',
      circuito: { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } as CircuitoEletrico,
    });
    const antes = new Set(Object.keys(store.project.elements));
    const planos = planejarLigacaoDeTodos(store.project);
    const r = gravarLigacoes(store, 'lv_0', planos);
    expect(r.recusados).toEqual([]);
    expect(r.gravados).toBeGreaterThan(0);
    const novos = Object.values(store.project.elements).filter((e): e is Component => e.kind === 'component' && !antes.has(e.id));
    expect(novos.length).toBeGreaterThan(0);
    expect(novos.some((e) => e.familyId === 'fam_eletrica_tubo_corte')).toBe(true);
    expect(novos.some((e) => e.familyId === 'fam_eletrica_tubo_corte' && e.levelId === 'lv_1')).toBe(true);
    for (const e of novos) expect(e.levelId, `${e.id} (${e.familyId})`).toBe('lv_1');
  });
});
