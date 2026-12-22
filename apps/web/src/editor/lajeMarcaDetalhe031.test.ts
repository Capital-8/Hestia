import { beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, isSlab, makeLevel, makeSlab } from '@hestia/model';
import { editor } from './controller.ts';
import { listarDetalhamentos, marcaDoElementoDetalhavel } from './detalhamentoEstrutural.ts';
import { tabOf } from './viewTabActions.ts';
import { useUi } from './state.ts';

function cenario(): ProjectStore {
  const p = createEmptyProject();
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  const s = new ProjectStore(p);
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l_2bdfb1fa4', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }) });
  editor.load(s.project, 'laje-marca.hestia.json');
  useUi.setState({ view: 'plan', levelId: 'lv_0', detalheElementId: null, selection: [], openViews: [] });
  return s;
}

describe('laje sem marca no navegador e na aba de detalhamento', () => {
  beforeEach(() => { cenario(); });

  it('lista e aba usam a marca automática L1, nunca o id interno', () => {
    const s = editor.store;
    const p = s.project;
    const item = listarDetalhamentos(p).find((i) => i.id === 'l_2bdfb1fa4');
    const slab = p.elements.l_2bdfb1fa4;
    expect(item?.marca).toBe('L1');
    expect(isSlab(slab)).toBe(true);
    if (!isSlab(slab)) return;
    expect(marcaDoElementoDetalhavel(slab, p)).toBe('L1');
    expect(tabOf(p, { kind: 'detalhe', elementId: 'l_2bdfb1fa4' })).toEqual({ icon: 'detail', label: 'Detalhamento · L1' });
  });
});
