import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, emptyTitleBlock, makeFloor, makePlanta, makeWall, type Project } from '@hestia/model';
import { computeSection, resolveLevel } from '@hestia/engine';
import { buildPlanDrawListPapel } from './build.ts';
import { PlanFrame, planFrameUpdateOf } from './planFrame.ts';
import { SectionFrame } from '../section/frame.ts';
import { buildSheetDrawList } from '../sheet/build.ts';
import { LIGHT, type PlanDrawList } from './types.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { cobre, oclusor } from '../vegetacao/desenho2d/recorte.ts';

// "Ocultar o que está atrás" desmarcado: a planta é só linhas, na planta, no corte e na elevação.

const planta = (s: ProjectStore, id: string, x: number, y: number, altura = 6, copa = 4): void =>
  s.exec({ type: 'addPlanta', planta: makePlanta({ id, levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x, y }, altura, copa }) });
const caixa = (x0: number, x1: number, y0: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Ocultar'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 6 }, b: { x: 10, y: 6 }, height: 3 }) });
  s.exec({ type: 'addOpening', opening: { id: 'j', kind: 'window', typeId: 'ot_j150', hostId: 'w', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  const piso = Object.keys(s.project.floorTypes)[0]!;
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'piso', typeId: piso, levelId: 'lv_0', boundary: caixa(0, 10, -4, 4) }) });
  planta(s, 'p', 3, 0);
  return s;
}
const marcar = (s: ProjectStore, id: string, v: boolean): void => s.exec({ type: 'updatePlanta', id, patch: { ocultaAtras: v } });

const desenhoDaPlanta = (p: Project): PlanDrawList => buildPlanDrawListPapel({
  project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0'), below: null, preview: [], inference: null,
  viewport: { cx: 5, cy: 0, zoom: 100, width: 1600, height: 1200 }, theme: LIGHT, dark: false, showGrid: false, selection: [], hover: null, modelOnly: true,
});
const desenhoDaVista = (p: Project, kind: 'section' | 'elevation'): PlanDrawList => {
  const view = { id: 'v', name: 'V', kind, a: { x: -2, y: -5 }, b: { x: 12, y: -5 }, depth: 20 };
  const section = computeSection(p, { a: view.a, b: view.b, depth: view.depth });
  return buildSectionDrawList({ project: p, view, section, viewport: { cx: 7, cy: 3, zoom: 100, width: 1600, height: 1200 }, theme: LIGHT, dark: false, showGrid: false });
};
const copas = (dl: PlanDrawList) => dl.fills.filter((f) => f.doPapel);
/** Comprimento de traço dentro da caixa. */
function traco(dl: PlanDrawList, x0: number, x1: number, y0: number, y1: number): number {
  const o = oclusor([caixa(x0, x1, y0, y1)]);
  let soma = 0;
  for (const s of dl.strokes) {
    const pts = s.closed ? [...s.pts, s.pts[0]!] : s.pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.02));
      for (let k = 0; k < n; k++) if (cobre(o, a.x + ((b.x - a.x) * (k + 0.5)) / n, a.y + ((b.y - a.y) * (k + 0.5)) / n)) soma += Math.hypot(b.x - a.x, b.y - a.y) / n;
    }
  }
  return soma;
}

describe('ocultar o que está atrás', () => {
  it('marcada ou ausente: desenho idêntico em planta, corte e elevação', () => {
    const s = cena();
    const todos = (p: Project): string => JSON.stringify([desenhoDaPlanta(p), desenhoDaVista(p, 'section'), desenhoDaVista(p, 'elevation')]);
    const ausente = todos(s.project);
    expect(todos({ ...s.project, elements: { ...s.project.elements, p: { ...s.project.elements.p!, ocultaAtras: true } as never } })).toBe(ausente);
    marcar(s, 'p', false);
    expect(todos(s.project)).not.toBe(ausente);
    marcar(s, 'p', true);
    expect(todos(s.project)).toBe(ausente);
  });

  it('desmarcada em planta: sem fundo, e o piso sob a copa volta a aparecer', () => {
    const s = cena();
    const sem = { ...s.project, elements: Object.fromEntries(Object.entries(s.project.elements).filter(([id]) => id !== 'p')) };
    const hachura = (p: Project) => JSON.stringify(desenhoDaPlanta(p).fills.filter((f) => f.hatch).map((f) => f.polygons));
    expect(copas(desenhoDaPlanta(s.project)).length).toBeGreaterThan(0);
    expect(hachura(s.project)).not.toBe(hachura(sem));
    marcar(s, 'p', false);
    expect(copas(desenhoDaPlanta(s.project))).toEqual([]);
    expect(hachura(s.project)).toBe(hachura(sem));
  });

  for (const vista of ['section', 'elevation'] as const) {
    it(`desmarcada em ${vista === 'section' ? 'corte' : 'elevação'}: a parede e a janela atrás aparecem inteiras, e a árvore continua desenhada`, () => {
      const s = cena();
      const sem = { ...s.project, elements: Object.fromEntries(Object.entries(s.project.elements).filter(([id]) => id !== 'p')) };
      const limpa = desenhoDaVista(sem, vista);
      const marcada = desenhoDaVista(s.project, vista);
      marcar(s, 'p', false);
      const solta = desenhoDaVista(s.project, vista);
      expect(copas(solta)).toEqual([]);
      expect(copas(marcada).length).toBeGreaterThan(0);
      // todo traço da casa sem a árvore continua lá
      const chaves = new Set(solta.strokes.map((t) => JSON.stringify(t.pts)));
      expect(limpa.strokes.filter((t) => !chaves.has(JSON.stringify(t.pts)))).toEqual([]);
      expect(solta.strokes.length).toBeGreaterThan(limpa.strokes.length + 50);
    });
  }

  it('duas copas sobrepostas, uma de cada jeito: cada uma segue a própria opção', () => {
    const s = cena();
    planta(s, 'alta', 4, 0, 8, 4);
    const faixa = (p: Project) => traco(desenhoDaPlanta(p), 2.5, 4.5, -1, 1);
    const ambas = faixa(s.project);
    marcar(s, 'alta', false);
    const altaSolta = faixa(s.project);
    expect(altaSolta).toBeGreaterThan(ambas); // a de baixo aparece através da alta
    expect(copas(desenhoDaPlanta(s.project)).length).toBeGreaterThan(0); // a baixa segue com fundo
    marcar(s, 'alta', true);
    marcar(s, 'p', false);
    expect(faixa(s.project)).toBeCloseTo(ambas, 6); // a alta continua tapando a baixa
  });

  it('desmarcada continua tapada pelo que está na frente (parede)', () => {
    const s = cena();
    planta(s, 'fora', 8, 6);
    marcar(s, 'fora', false);
    const soAsArvores = { ...s.project, elements: Object.fromEntries(Object.entries(s.project.elements).filter(([id]) => id !== 'w' && id !== 'j')) };
    const dentro = (p: Project) => traco(desenhoDaPlanta(p), 7, 9, 5.94, 6.06);
    expect(dentro(soAsArvores)).toBeGreaterThan(0.3);
    expect(dentro(s.project)).toBeLessThan(0.3 * dentro(soAsArvores));
  });

  for (const kind of ['section', 'elevation'] as const) {
    it(`mudar a caixa redesenha na hora, com os caches cheios: planta, ${kind === 'section' ? 'corte' : 'fachada'} e cada um na prancha`, () => {
      const s = cena();
      s.exec({ type: 'addView', view: { id: 'vista', name: 'Vista', kind, a: { x: -2, y: -5 }, b: { x: 12, y: -5 }, depth: 20 } });
      const folha = (id: string, numero: string, view: { kind: 'plan'; levelId: string } | { kind: 'section'; sectionId: string }): void => s.exec({
        type: 'addSheet', sheet: { id, number: numero, name: id, size: 'A3', orientation: 'landscape', margin: 10, titleBlock: emptyTitleBlock(), viewports: [
          { id: `${id}-v`, view, at: { x: 15, y: 40 }, size: { w: 190, h: 200 }, scale: 100 },
        ] },
      });
      folha('sp', 'A-101', { kind: 'plan', levelId: 'lv_0' });
      folha('sv', 'A-102', { kind: 'section', sectionId: 'vista' });
      const quadro = new PlanFrame({ setSlot: () => {}, setBackground: () => {} });
      const corte = new SectionFrame();
      const vp = { cx: 7, cy: 3, zoom: 100, width: 1600, height: 1200 };
      const ler = (version: number) => {
        const p = s.project;
        quadro.update(planFrameUpdateOf({
          project: p, version, levelId: 'lv_0', v: vp, theme: LIGHT, dark: false, gpu: false, showGrid: false, showUnderlay: false,
          showRoofProjection: false, thinLines: false, selection: [], hover: null, preview: [], inference: null, resolve: (id) => resolveLevel(p, id, new Map()),
        }));
        return {
          planta: copas(quadro.drawList(LIGHT)).length,
          vista: copas(corte.drawList({ project: p, version, sectionId: 'vista', section: computeSection(p, { a: { x: -2, y: -5 }, b: { x: 12, y: -5 }, depth: 20 }), theme: LIGHT, dark: false, showGrid: false }, vp, false)).length,
          pranchaPlanta: JSON.stringify(buildSheetDrawList(p, 'sp')),
          pranchaVista: JSON.stringify(buildSheetDrawList(p, 'sv')),
        };
      };
      const antes = ler(1);
      expect(antes.planta).toBeGreaterThan(0);
      expect(antes.vista).toBeGreaterThan(0);
      marcar(s, 'p', false);
      const depois = ler(2);
      expect(depois.planta).toBe(0);
      expect(depois.vista).toBe(0);
      expect(depois.pranchaPlanta).not.toBe(antes.pranchaPlanta);
      expect(depois.pranchaVista).not.toBe(antes.pranchaVista);
      marcar(s, 'p', true);
      expect(ler(3)).toEqual(antes);
    });
  }
});
