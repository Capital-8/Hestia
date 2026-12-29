import { describe, expect, it } from 'vitest';
import { posicionarConexao, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component } from '@hestia/model';
import { buildContextMenu, type ContextMenuCtx } from '../editor/contextMenu.ts';
import { comComponente, executarComandoDeComponente, ID_PECA, ID_PECA_FILHO, ID_REAPLICAR_TIPO } from './componenteMenu.ts';

const TUBO = 'fam_pvc_esgoto_tubo_corte';
const JOELHO = 'fam_pvc_esgoto_joelho90';
const CURVA = 'fam_pvc_esgoto_curva90_longa';

const ctxCom: ContextMenuCtx = {
  view: 'plan',
  tool: 'select',
  hasSelection: true,
  selectionKinds: ['component'],
  singleType: true,
  recent: [],
  last: null,
  canSelectPrevious: false,
  propsOpen: true,
  browserOpen: false,
  canCopy: true,
  lang: 'pt',
  reveal: false,
  singleCategory: null,
  hasHidden: false,
  hasClip: false,
};

describe('componenteMenu — Trocar por e Reaplicar tipo (M11)', () => {
  it('inclui submenu "Trocar por" quando há projeto e peça compatível e executa em 1 transação', () => {
    const store = new ProjectStore(createEmptyProject('menu-m11'));
    const lv = store.project.levels[0]!.id;
    const fTubo = familiaDaBiblioteca(TUBO)!;
    const fJoelho = familiaDaBiblioteca(JOELHO)!;
    const fCurva = familiaDaBiblioteca(CURVA)!;
    for (const f of [fTubo, fJoelho, fCurva]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });

    store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 100, { id: 't1', levelId: lv })! });
    store.exec({ type: 'addComponent', component: trechoDeTubo([2, 0, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't2', levelId: lv })! });
    const pos = posicionarConexao(fJoelho, [2, 0, 0.5], { tipo: 'curva90', familiaId: JOELHO, direcoes: [[-1, 0, 0], [0, 1, 0]], diametros: [100, 100] })!;
    store.exec({ type: 'addComponent', component: { id: 'j1', kind: 'component', familyId: JOELHO, typeId: pos.typeId ?? null, levelId: lv, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: 'J1' } });
    const idA = fTubo.ligacoes![0]!.id;
    const idB = fTubo.ligacoes![1]!.id;
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[0]!, b: 't1', ligacaoB: idB });
    store.exec({ type: 'connectComponents', a: 'j1', ligacaoA: pos.ligacoes[1]!, b: 't2', ligacaoB: idA });

    const j = store.project.elements['j1'] as Component;
    const menu = comComponente(buildContextMenu(ctxCom), ctxCom, 'pt', [j], store.project.componentFamilies, store.project);
    const sub = menu.find((e) => e.id === ID_PECA);
    expect(sub?.children?.some((c) => c.id === `${ID_PECA_FILHO}${CURVA}`)).toBe(true);
    expect(menu.some((e) => e.id === ID_REAPLICAR_TIPO)).toBe(true);

    const snapAntes = JSON.stringify(store.project);
    const env = {
      project: () => store.project,
      exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
      transaction: (l: string, fn: () => void) => store.transaction(l, fn),
      say: () => {},
      done: () => {},
      levelId: () => lv,
      selection: () => ['j1'],
      setSelection: () => {},
      gridStep: () => 0.1,
      metersPerPixel: () => 0.01,
      options: () => ({} as never),
    };
    executarComandoDeComponente(`${ID_PECA_FILHO}${CURVA}`, env as never);
    expect((store.project.elements['j1'] as Component).familyId).toBe(CURVA);
    store.undo();
    expect(JSON.stringify(store.project)).toBe(snapAntes);
  });
});
