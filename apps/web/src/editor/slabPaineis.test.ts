import { beforeEach, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, isSlab, makeBeam, makeLevel, type Beam, type Slab } from '@hestia/model';
import { PerimeterTool, addSegs, newDraft, type NewSeg } from '@hestia/tools';
import { editor } from './controller.ts';
import { perimeterActions } from './perimeter.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

const reto = (id: string, ax: number, ay: number, bx: number, by: number, levelId = 'lv_0'): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId, a: { x: ax, y: ay }, b: { x: bx, y: by } });

const rectSegs = (x0: number, y0: number, x1: number, y1: number): NewSeg[] => [
  { a: { x: x0, y: y0 }, b: { x: x1, y: y0 } },
  { a: { x: x1, y: y0 }, b: { x: x1, y: y1 } },
  { a: { x: x1, y: y1 }, b: { x: x0, y: y1 } },
  { a: { x: x0, y: y1 }, b: { x: x0, y: y0 } },
];

const clique = (x: number, y: number) => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
const slabs = (): Slab[] => Object.values(editor.project.elements).filter(isSlab);

function cenario(vigas: Array<Omit<Beam, 'order'>>): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
  for (const b of vigas) s.exec({ type: 'addBeam', beam: b });
  return s;
}

function abrirLaje(s: ProjectStore): PerimeterTool {
  editor.load(s.project, 'laje-paineis.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], options: DEFAULT_OPTIONS });
  editor.setTool('slab');
  const t = editor.activeTool;
  if (!(t instanceof PerimeterTool)) throw new Error('esperava o perímetro da laje');
  return t;
}

describe('ferramenta Laje na planta: dividir pelas vigas e clicar no vão', () => {
  beforeEach(() => {
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [], options: DEFAULT_OPTIONS });
  });

  it('1, 2 e 6: prévia da divisão no modo perímetro, avisos e Concluir cria os painéis (um desfazer)', () => {
    const s = cenario([
      reto('v_meio', 3, 0, 3, 4),
      reto('v_solta', 1, 1, 1, 2),
      reto('v_outro', 2, 0, 2, 4, 'lv_1'),
    ]);
    const t = abrirLaje(s);
    const rect = rectSegs(0, 0, 6, 4);
    t.loadDraft(addSegs(newDraft('slab'), rect));
    const vista = editor.perimetro.view();
    expect(vista.slabHasBeams).toBe(true);
    expect(vista.slabPanels?.map((p) => p.marca)).toEqual(['L1', 'L2']);
    expect(vista.slabWarnings?.length).toBe(2);
    expect(vista.slabWarnings?.join(' ')).toContain('v_solta');
    expect(vista.slabWarnings?.join(' ')).toContain('v_outro');
    perimeterActions.finish();
    expect(slabs()).toHaveLength(2);
    for (const p of slabs()) {
      expect(p.grupoLancamento).toBeTruthy();
      expect(p.apoiosBorda).toHaveLength(p.boundary.length);
    }
    expect(new Set(slabs().map((p) => p.grupoLancamento)).size).toBe(1);
    editor.store.undo();
    expect(slabs()).toHaveLength(0);
  });

  it('1 e 7: desligar a opção e desenhar sem vigas mantêm a laje única (sem campos novos)', () => {
    for (const caso of [{ vigas: [reto('v', 3, 0, 3, 4)], opcao: false }, { vigas: [], opcao: undefined }] as const) {
      const s = cenario([...caso.vigas]);
      const t = abrirLaje(s);
      if (caso.opcao !== undefined) perimeterActions.setOptions({ dividirPelasVigas: caso.opcao });
      t.loadDraft(addSegs(newDraft('slab'), rectSegs(0, 0, 6, 4)));
      expect(editor.perimetro.view().slabPanels).toHaveLength(0);
      perimeterActions.finish();
      const criadas = slabs();
      expect(criadas).toHaveLength(1);
      expect(criadas[0]!.apoiosBorda).toBeUndefined();
      expect(criadas[0]!.grupoLancamento).toBeUndefined();
    }
  });

  it('3: modo "Clicar no vão" cria só o painel do vão sob o cursor', () => {
    const s = cenario([
      reto('b0', 0, 0, 4, 0), reto('b1', 4, 0, 4, 4), reto('b2', 4, 4, 0, 4), reto('b3', 0, 4, 0, 0),
      reto('meio', 2, 0, 2, 4),
    ]);
    const t = abrirLaje(s);
    perimeterActions.setOptions({ clicarNoVao: true });
    expect(useUi.getState().options.slabClickSpan).toBe(true);
    editor.pointer('move', clique(1, 2));
    expect(t.preview().filter((i) => i.kind === 'polygon')).toHaveLength(1);
    editor.pointer('click', clique(1, 2));
    expect(slabs()).toHaveLength(1);
    expect(slabs()[0]!.apoiosBorda?.length).toBe(slabs()[0]!.boundary.length);
    editor.pointer('click', clique(1, 2));
    expect(slabs()).toHaveLength(2);
  });
});
