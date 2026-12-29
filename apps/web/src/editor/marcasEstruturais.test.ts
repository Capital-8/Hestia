import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  type Column,
} from '@hestia/model';
import { editor } from './controller.ts';
import {
  editarMarcaEstrutural,
  renumerarMarcasEstruturais,
  trocarMarcasEstruturais,
  validarMarcaEstrutural,
} from './marcasEstruturais.ts';
import { useUi } from './state.ts';
import { ACTIONS } from '../ui/ribbon/actions.ts';
import { buildContextMenu, type ContextMenuCtx } from './contextMenu.ts';

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('marcas-editor'));
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P2' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 2, y: 1 } }) });
  editor.load(s.project, 'marcas-editor.hestia.json');
  return s;
}

beforeEach(() => {
  useUi.setState({ dialog: null, dialogArg: null, selection: [] });
  cenario();
});

describe('ações de marca estrutural', () => {
  it('renumerar aplica num único passo de desfazer e mantém a marca fixa', () => {
    editor.store.exec({ type: 'setMarcaEstrutural', id: 'c2', marca: 'P1', marcaFixa: true });
    const n = renumerarMarcasEstruturais({ escopo: 'todaEstrutura', formato: 'por-pavimento' });
    expect(n).toBe(2);
    expect((editor.project.elements.c1 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).marca).toBe('P1');
    expect((editor.project.elements.c2 as Column).marcaFixa).toBe(true);
    expect((editor.project.elements.v1 as { marca?: string }).marca).toBe('V101');
    expect(editor.store.undoLabel).toBe('Renumerar marcas');
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).marca).toBe('P1');
    expect((editor.project.elements.v1 as { marca?: string }).marca).toBeUndefined();
    expect((editor.project.elements.c2 as Column).marca).toBe('P1');
  });

  it('edição manual recusa duplicidade com conflito e próxima livre, e trava marcaFixa ao aceitar', () => {
    const r = validarMarcaEstrutural(editor.project, 'c2', 'P1');
    expect(r.ok).toBe(false);
    expect(r.conflito?.id).toBe('c1');
    expect(r.sugestao).toBe('P3');
    const recusada = editarMarcaEstrutural('c2', 'P1');
    expect(recusada.ok).toBe(false);
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).marcaFixa).not.toBe(true);

    const aceita = editarMarcaEstrutural('c2', 'P3');
    expect(aceita.ok).toBe(true);
    expect((editor.project.elements.c2 as Column).marca).toBe('P3');
    expect((editor.project.elements.c2 as Column).marcaFixa).toBe(true);
    editor.store.undo();
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).marcaFixa).not.toBe(true);
  });

  it('trocar marcas entre dois elementos do mesmo tipo é um passo de desfazer', () => {
    expect(trocarMarcasEstruturais('c1', 'c2')).toBe(true);
    expect((editor.project.elements.c1 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).marca).toBe('P1');
    expect((editor.project.elements.c1 as Column).marcaFixa).toBe(true);
    expect((editor.project.elements.c2 as Column).marcaFixa).toBe(true);
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).marca).toBe('P1');
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
  });

  it('ação da faixa abre o diálogo e o menu de contexto oferece Renumerar marcas ao lado de Numerar marcas', () => {
    ACTIONS.renumerarMarcasEstruturais.run();
    expect(useUi.getState().dialog).toBe('renumerarMarcas');
    const base: ContextMenuCtx = {
      view: 'plan', tool: 'select', selectionKinds: ['column'], hasSelection: true, singleType: true, recent: [], last: null,
      canSelectPrevious: false, propsOpen: true, browserOpen: false, lang: 'pt', reveal: false, singleCategory: null,
      hasHidden: false, hasClip: false, canCopy: false, structuralSelection: true,
    };
    const itens = buildContextMenu(base);
    expect(itens.some((e) => e.id === 'numerarMarcasEstruturais')).toBe(true);
    const renumerar = itens.find((e) => e.id === 'renumerarMarcasEstruturais');
    expect(renumerar?.label).toBe('Renumerar marcas…');
    expect(buildContextMenu({ ...base, structuralSelection: false }).some((e) => e.id === 'renumerarMarcasEstruturais')).toBe(false);
  });
});
