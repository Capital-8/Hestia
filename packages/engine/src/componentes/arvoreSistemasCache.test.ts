import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  beamsOnLevel,
  columnsOnLevel,
  createEmptyProject,
  familiaDaBiblioteca,
  footingsOnLevel,
  makeSlab,
  roofsOnLevel,
  slabsOnLevel,
  stairsOnLevel,
  type Component,
  type Project,
} from '@hestia/model';
import { montarArvoreSistemas } from './arvoreSistemas.ts';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { definirComprimentoBarra } from './tiposTubulacao.ts';

function projetoComTubo(): { store: ProjectStore; tuboId: string } {
  const store = new ProjectStore(createEmptyProject('cache-m03'));
  const fid = 'fam_pvc_esgoto_tubo_corte';
  const fam = familiaDaBiblioteca(fid);
  if (!fam) throw new Error('Familia ausente');
  store.exec({ type: 'upsertFamily', family: fam });
  const c: Omit<Component, 'order'> = {
    id: 'tb_1',
    kind: 'component',
    familyId: fid,
    typeId: null,
    levelId: 'lv_0',
    x: 1,
    y: 1,
    z: 0.5,
    rotation: 0,
    mirrored: false,
    mark: '',
    values: { L: 2000, DN: 100 },
  };
  store.exec({ type: 'addComponent', component: c });
  return { store, tuboId: c.id };
}

describe('caches de desempenho M03 — invalidação ao editar o projeto', () => {
  it('montarArvoreSistemas reutiliza referência no mesmo projeto e invalida em projeto novo ou edição de tipo', () => {
    const { store } = projetoComTubo();
    const p1 = store.project;
    const a1 = montarArvoreSistemas(p1);
    expect(montarArvoreSistemas(p1)).toBe(a1);

    // Edição de tipo em memória invalida
    const antes = definirComprimentoBarra('fam_pvc_esgoto_tubo_corte', 3000);
    expect(antes).toBe(true);
    const a2 = montarArvoreSistemas(p1);
    expect(a2).not.toBe(a1);

    // Novo snapshot de projeto recalcula com os novos elementos
    store.exec({
      type: 'addComponent',
      component: {
        id: 'tb_2',
        kind: 'component',
        familyId: 'fam_pvc_esgoto_tubo_corte',
        typeId: null,
        levelId: 'lv_0',
        x: 4,
        y: 1,
        z: 0.5,
        rotation: 0,
        mirrored: false,
        mark: '',
        values: { L: 1500, DN: 100 },
      },
    });
    const a3 = montarArvoreSistemas(store.project);
    expect(a3).not.toBe(a2);
    expect(a3.elementos).toBe(2);
  });

  it('diagnosticarRede invalida cache de ligações no mundo quando a instância se move ou desconecta', () => {
    const store = new ProjectStore(createEmptyProject('cache-conn'));
    const fid = 'fam_pvc_esgoto_tubo_corte';
    const fam = familiaDaBiblioteca(fid);
    if (!fam) throw new Error('Familia ausente');
    store.exec({ type: 'upsertFamily', family: fam });
    const base = { kind: 'component' as const, familyId: fid, typeId: null, levelId: 'lv_0', z: 0.5, rotation: 0, mirrored: false, mark: '', values: { L: 1000, DN: 100 } };
    store.exec({ type: 'addComponent', component: { ...base, id: 't1', x: 0, y: 0, inclinacao: [Math.PI / 2, 0] } });
    store.exec({ type: 'addComponent', component: { ...base, id: 't2', x: 1, y: 0, inclinacao: [Math.PI / 2, 0] } });
    const [ligA, ligB] = (fam.ligacoes ?? []).map((l) => l.id);
    if (!ligA || !ligB) throw new Error('Ligações ausentes');
    store.exec({ type: 'connectComponents', a: 't1', ligacaoA: ligB, b: 't2', ligacaoB: ligA, sistemaId: 'sis_1' });

    const dAntes = diagnosticarRede(store.project);
    expect(dAntes.some((d) => d.codigo === 'conexao_afastada')).toBe(false);
    expect(store.project.sistemasMep?.['sis_1']).toBeDefined();

    // Mover t2 afasta a conexão -> diagnóstico precisa enxergar o novo posicionamento
    store.exec({ type: 'updateComponent', id: 't2', patch: { x: 2 } });
    const dDepois = diagnosticarRede(store.project);
    expect(dDepois.some((d) => d.codigo === 'conexao_afastada')).toBe(true);

    // Desconectar única conexão do sistema limpa sis_1
    store.exec({ type: 'disconnectComponents', a: 't1', ligacaoA: ligB });
    expect(store.project.sistemasMep?.['sis_1']).toBeUndefined();
  });

  it('caches por nível devolvem cópias e invalidam ao inserir laje', () => {
    const store = new ProjectStore(createEmptyProject('cache-nivel'));
    const p0: Project = store.project;
    const s0 = slabsOnLevel(p0, 'lv_0');
    expect(s0).toEqual([]);
    expect(roofsOnLevel(p0, 'lv_0')).toEqual([]);
    expect(columnsOnLevel(p0, 'lv_0')).toEqual([]);
    expect(beamsOnLevel(p0, 'lv_0')).toEqual([]);
    expect(footingsOnLevel(p0, 'lv_0')).toEqual([]);
    expect(stairsOnLevel(p0, 'lv_0')).toEqual([]);

    store.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'sl_1',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
      }),
    });
    const s1 = slabsOnLevel(store.project, 'lv_0');
    expect(s1).toHaveLength(1);
    // Alterar o array devolvido não corrompe chamadas seguintes no mesmo projeto
    s1.pop();
    expect(slabsOnLevel(store.project, 'lv_0')).toHaveLength(1);
  });
});
