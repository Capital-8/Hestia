import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeWall, ProjectStore, type Component, type Id, type Project } from '@hestia/model';
import type { ToolEnv } from '@hestia/tools';
import { buildContextMenu, type ContextMenuCtx, type MenuEntry } from '../editor/contextMenu.ts';
import { DEFAULT_OPTIONS } from '../editor/state.ts';
import { comComponente, executarComandoDeComponente, ID_TROCAR_FACE } from './componenteMenu.ts';

/*
 * "Trocar de face" (0.2.9): entrada do menu de contexto da peça hospedada em parede/laje/forro. Só aparece quando a peça
 * tem vínculo; executar move a tomada para o outro lado da parede, no mesmo ponto ao longo do eixo.
 */

const ctxCom = (kinds: string[], lang: 'pt' | 'en' = 'pt'): ContextMenuCtx => ({
  view: 'plan', tool: 'select', selectionKinds: kinds, hasSelection: kinds.length > 0, singleType: true,
  recent: [], last: null, canSelectPrevious: false, propsOpen: true, browserOpen: false, lang,
  reveal: false, singleCategory: null, hasHidden: false, hasClip: false, canCopy: true,
});

function projetoComPeca(hospedada: boolean): { store: ProjectStore; id: Id } {
  const store = new ProjectStore(createEmptyProject('hospedada'));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!) });
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
  const componente: Component = {
    id: 'c1',
    kind: 'component',
    familyId: 'fam_tomada_2p_t',
    typeId: null,
    levelId: 'lv_0',
    order: 1,
    x: 1.04,
    y: 0.092,
    z: 0,
    rotation: Math.PI,
    mirrored: false,
    mark: '',
    values: { L: 80 },
    ...(hospedada ? { hospedeiro: { tipo: 'parede' as const, id: 'w1', lado: 'esquerda' as const, aoLongo: 1, profundidadeMm: 0 } } : {}),
  };
  store.exec({ type: 'addComponent', component: componente });
  return { store, id: 'c1' };
}

function menu(store: ProjectStore, id: Id, lang: 'pt' | 'en' = 'pt'): MenuEntry[] {
  const c = store.project.elements[id] as Component;
  const ctx = ctxCom(['component'], lang);
  return comComponente(buildContextMenu(ctx), ctx, lang, [c], store.project.componentFamilies, store.project);
}

function envDe(store: ProjectStore, selecionados: readonly Id[]): ToolEnv {
  let selection: Id[] = [...selecionados];
  return {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => selection,
    setSelection: (ids) => { selection = [...ids]; },
    exec: (c) => store.exec(c),
    transaction: (label, fn) => store.transaction(label, fn),
    metersPerPixel: () => 1,
    gridStep: () => 0.1,
    say: () => {},
    done: () => {},
    options: () => DEFAULT_OPTIONS,
  };
}

const el = (p: Project, id: Id): Component => p.elements[id] as Component;

describe('menu da peça hospedada', () => {
  it('mostra "Trocar de face" só para a peça com vínculo, nos dois idiomas', () => {
    const com = projetoComPeca(true);
    const sem = projetoComPeca(false);
    expect(menu(com.store, com.id).find((e) => e.id === ID_TROCAR_FACE)?.label).toBe('Trocar de face');
    expect(menu(com.store, com.id, 'en').find((e) => e.id === ID_TROCAR_FACE)?.label).toBe('Switch face');
    expect(menu(sem.store, sem.id).some((e) => e.id === ID_TROCAR_FACE)).toBe(false);
  });

  it('executar troca a face e o Ctrl+Z devolve a original', () => {
    const { store, id } = projetoComPeca(true);
    const env = envDe(store, [id]);
    executarComandoDeComponente(ID_TROCAR_FACE, env);
    let c = el(store.project, id);
    expect(c.hospedeiro).toMatchObject({ lado: 'direita', aoLongo: 1 });
    expect(c.x).toBeCloseTo(0.96, 6);
    expect(c.y).toBeCloseTo(-0.092, 6);
    store.undo();
    c = el(store.project, id);
    expect(c.hospedeiro).toMatchObject({ lado: 'esquerda' });
    expect(c.y).toBeCloseTo(0.092, 6);
  });

  it('trocar a face do dispositivo leva a caixa e os vizinhos dela no mesmo passo', () => {
    const store = new ProjectStore(createEmptyProject('hospedada'));
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!) });
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_caixa_4x2')!) });
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }) });
    const host = { tipo: 'parede' as const, id: 'w1', lado: 'esquerda' as const, aoLongo: 1, profundidadeMm: 0 };
    const caixa: Component = { id: 'cx', kind: 'component', familyId: 'fam_caixa_4x2', typeId: null, levelId: 'lv_0', order: 1, x: 1.05, y: 0.092, z: 0, rotation: Math.PI, mirrored: false, mark: '', values: { L: 100 }, hospedeiro: host };
    const tomada: Component = { id: 't1', kind: 'component', familyId: 'fam_tomada_2p_t', typeId: null, levelId: 'lv_0', order: 2, x: 1.04, y: 0.092, z: 0, rotation: Math.PI, mirrored: false, mark: '', values: { L: 80 }, caixaId: 'cx', hospedeiro: host };
    store.exec({ type: 'addComponent', component: caixa });
    store.exec({ type: 'addComponent', component: tomada });
    executarComandoDeComponente(ID_TROCAR_FACE, envDe(store, ['t1']));
    expect(el(store.project, 'cx').hospedeiro).toMatchObject({ lado: 'direita' });
    expect(el(store.project, 't1').hospedeiro).toMatchObject({ lado: 'direita' });
    expect(el(store.project, 'cx').y).toBeCloseTo(-0.092, 6);
  });
});
