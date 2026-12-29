import { beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeSlab, type Slab } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';

const RET = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
const clique = (x: number, y: number, extra: Record<string, unknown> = {}) => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra });

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 1, y: 1 }, b: { x: 5, y: 2 }, marca: 'V1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'L1' }) });
  editor.load(s.project, 'laje-direcao.hestia.json');
  useUi.setState({ view: 'plan', levelId: 'lv_0', selection: ['s'], hover: null, direcaoPick: null });
  editor.setTool('select');
  return s;
}

const laje = (): Slab => editor.project.elements.s as Slab;

describe('escolher borda ou viga da direção da armadura pelo desenho', () => {
  beforeEach(() => { cenario(); });

  it('clique na borda grava uma direção alinhada àquela borda, sem trocar a seleção', () => {
    useUi.setState({ direcaoPick: 's' });
    editor.pointer('click', clique(3, 0));
    expect(laje().direcaoArmadura).toMatchObject({ modo: 'borda', borda: 0 });
    expect(useUi.getState().direcaoPick).toBeNull();
    expect(useUi.getState().selection).toEqual(['s']);
  });

  it('clique numa viga grava a direção paralela à viga', () => {
    useUi.setState({ direcaoPick: 's' });
    editor.pointer('click', clique(3, 1.5));
    expect(laje().direcaoArmadura).toMatchObject({ modo: 'viga', vigaId: 'v' });
    expect(useUi.getState().direcaoPick).toBeNull();
  });

  it('Esc ao alinhar devolve a direção anterior (ângulo 30°) sem gravar', () => {
    editor.store.exec({ type: 'updateElements', ids: ['s'], patch: { direcaoArmadura: { modo: 'angulo', graus: 30 } } });
    useUi.setState({ direcaoPick: 's' });
    expect(editor.key({ key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false } as KeyboardEvent)).toBe(true);
    expect(useUi.getState().direcaoPick).toBeNull();
    expect((laje().direcaoArmadura as { modo: string; graus: number }).modo).toBe('angulo');
    expect((laje().direcaoArmadura as { modo: string; graus: number }).graus).toBe(30);
  });

  it('no 3D o clique num elemento atingido que é viga usa a viga como referência', () => {
    useUi.setState({ view: '3d', direcaoPick: 's' });
    editor.pointer('click', clique(2, 1, { hit3d: 'v' }));
    expect(laje().direcaoArmadura).toMatchObject({ modo: 'viga', vigaId: 'v' });
  });

  it('Esc cancela a escolha sem alterar a laje', () => {
    useUi.setState({ direcaoPick: 's' });
    expect(editor.key({ key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false } as KeyboardEvent)).toBe(true);
    expect(useUi.getState().direcaoPick).toBeNull();
    expect(laje().direcaoArmadura).toBeUndefined();
  });

  it('clique longe da borda e da viga mantém a espera e não grava direção', () => {
    useUi.setState({ direcaoPick: 's' });
    editor.pointer('click', clique(0.2, 3.8));
    // (0,2; 3,8) está a ~0,28 m da borda esquerda e do topo? testa o fundo perto do canto oposto com tolerância de 12 px
    // num mpp de 1 cm/px = 12 cm; se acertou, usa o clique fora no centro para o caso sem alvo.
    const antes = laje().direcaoArmadura;
    if (antes) editor.store.undo();
    useUi.setState({ direcaoPick: 's' });
    editor.pointer('click', clique(3, 3));
    expect(laje().direcaoArmadura).toBeUndefined();
    expect(useUi.getState().direcaoPick).toBe('s');
  });
});
