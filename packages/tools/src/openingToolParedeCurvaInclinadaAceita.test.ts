import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening } from '@hestia/model';
import { createTool, type PointerInfo, type ToolEnv, type ToolOptions } from './index.ts';

/** 0.3.0: a ferramenta Janela/Porta aceita a parede curva e inclinada (antes: cursor "não permitido"). */
function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w_ci', typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, sag: 0.5, tilt: 10 }) });
  const options = { doorTypeId: 'ot_p80', windowTypeId: 'ot_j120' } as ToolOptions;
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => [],
    setSelection: () => {},
    exec: (c) => store.exec(c),
    transaction: (l, fn) => store.transaction(l, fn),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: () => {},
    done: () => {},
    options: () => options,
    setOptions: () => {},
  };
  return { env, store };
}
const P = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
const doTipo = (store: ProjectStore, kind: 'door' | 'window'): Opening[] => Object.values(store.project.elements).filter((e): e is Opening => e.kind === kind);

describe('ferramentas Janela e Porta na parede curva e inclinada', () => {
  for (const [tool, kind] of [['window', 'window'], ['door', 'door']] as const) {
    it(`${tool}: sem cursor bloqueado e o clique cria a esquadria na parede`, () => {
      const { env, store } = ambiente();
      const t = createTool(tool, env);
      t.start();
      t.move(P(3, 0.5));
      expect(t.blocked?.() ?? false).toBe(false);
      t.click(P(3, 0.5));
      expect(doTipo(store, kind).map((o) => o.hostId)).toEqual(['w_ci']);
    });
  }
});
