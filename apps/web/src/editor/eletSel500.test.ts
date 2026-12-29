import { describe, expect, it } from 'vitest';
import {
  createEmptyProject, familiaDaBiblioteca, makeLevel,
  type Component, type Familia, type Id, type Project,
} from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';

/*
 * Ctrl+A e filtro de família/nível no controlador, em projeto com 500 pontos elétricos em 3 níveis.
 * A seleção por janela está coberta em packages/tools/src/eletSel500.test.ts (mesma ferramenta Selecionar).
 */

const FAMS = ['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luz_plafon'] as const;

function projeto(n = 500, distribuir = true): Project {
  const p = createEmptyProject('editor-sel500');
  const families: Record<string, Familia> = {};
  for (const id of FAMS) families[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = families;
  p.levels = [
    { ...makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), discipline: 'eletrico' },
    { ...makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }), discipline: 'eletrico' },
    { ...makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6 }), discipline: 'eletrico' },
  ];
  for (let i = 0; i < n; i++) {
    const id = `t${i}`;
    const fam = FAMS[i % 3]!;
    const famDef = families[fam]!;
    const k = Math.floor(i / 3);
    p.elements[id] = {
      id: `t${i}`, kind: 'component', familyId: fam, typeId: famDef.tipoPadrao ?? famDef.tipos[0]?.id ?? null,
      levelId: distribuir ? `lv_${i % 3}` : 'lv_0', order: i + 1,
      x: 1 + (k % 25) * 0.6, y: 1 + Math.floor(k / 25) * 0.6 + (i % 3) * 0.2,
      z: 0, rotation: 0, mirrored: false, mark: id,
    };
  }
  return p;
}

const tecla = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {}): KeyboardEvent =>
  ({ key, ctrlKey: mods.ctrlKey ?? false, metaKey: mods.metaKey ?? false, shiftKey: mods.shiftKey ?? false, altKey: false }) as unknown as KeyboardEvent;

const idsDoNivel = (p: Project, levelId: Id): Id[] =>
  Object.values(p.elements).filter((e): e is Component => e.kind === 'component' && e.levelId === levelId).map((e) => e.id);

describe('Ctrl+A e filtro de família/nível com 500 pontos elétricos em 3 níveis', () => {
  it('Ctrl+A na planta seleciona os 500 do nível ativo, sem teto; na 3D continua sem efeito', () => {
    const p = projeto(500, false);
    editor.load(p, 'sel500.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], tool: 'select', dialog: null, dialogArg: null, liberarEdicao: true, typed: '' });

    const t0 = performance.now();
    expect(editor.key(tecla('a', { ctrlKey: true }))).toBe(true);
    const msPlan = performance.now() - t0;
    expect(useUi.getState().selection).toEqual(idsDoNivel(editor.project, 'lv_0'));
    expect(useUi.getState().selection).toHaveLength(500);

    // Regra existente preservada: Ctrl+A na 3D não muda a seleção.
    useUi.setState({ view: '3d', view3dViewId: null, selection: ['t0'] });
    expect(editor.key(tecla('a', { ctrlKey: true }))).toBe(false);
    expect(useUi.getState().selection).toEqual(['t0']);
    expect(msPlan).toBeLessThan(500);
    console.log(`[fluidez] Ctrl+A na planta: ${msPlan.toFixed(1)} ms (500)`);
  });

  it('o filtro de família/nível seleciona os 500 de todos os níveis e o filtro de um nível só os dele', () => {
    const p = projeto(500, true);
    editor.load(p, 'sel500.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], tool: 'select', dialog: null, dialogArg: null, liberarEdicao: true, typed: '' });

    const t0 = performance.now();
    expect(editor.selectByFilter({ families: [...FAMS], levels: ['lv_0', 'lv_1', 'lv_2'] })).toBe(500);
    const ms = performance.now() - t0;
    expect(useUi.getState().selection).toHaveLength(500);
    expect(ms).toBeLessThan(300);

    expect(editor.selectByFilter({ families: ['fam_luz_plafon'], levels: ['lv_1'] })).toBe(idsDoNivel(editor.project, 'lv_1').filter((id) => (editor.project.elements[id] as Component).familyId === 'fam_luz_plafon').length);
    expect(useUi.getState().selection.every((id) => (editor.project.elements[id] as Component).levelId === 'lv_1')).toBe(true);

    // "Mesmo tipo" (menu da aba Modificar): seleciona a família do componente no nível do elemento.
    useUi.setState({ selection: ['t0'] });
    const esperado = idsDoNivel(editor.project, 'lv_0').filter((id) => (editor.project.elements[id] as Component).familyId === 'fam_tomada_2p_t');
    expect(esperado.length).toBeGreaterThan(0);
    expect(editor.selectAllOfSelectedType()).toBe(true);
    expect(useUi.getState().selection).toEqual(esperado);
  });

  it('regressão: seleção de 50 itens pelo Ctrl+A e pelo filtro continua igual', () => {
    const p = projeto(50, false);
    editor.load(p, 'sel50.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], tool: 'select', dialog: null, dialogArg: null, liberarEdicao: true, typed: '' });
    expect(editor.key(tecla('a', { ctrlKey: true }))).toBe(true);
    expect(useUi.getState().selection).toEqual(idsDoNivel(editor.project, 'lv_0'));
    expect(useUi.getState().selection).toHaveLength(50);
    expect(editor.selectByFilter({ families: [...FAMS], levels: ['lv_0'] })).toBe(50);
    expect(useUi.getState().selection).toEqual(idsDoNivel(editor.project, 'lv_0'));
  });
});
