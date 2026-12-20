import { describe, expect, it } from 'vitest';
import { createEmptyProject, emptyTitleBlock, familiaDaBiblioteca, makeWall, type Component, type Project, type Sheet, type SheetViewport, type Wall } from '@hestia/model';
import { hachuraDePrancha, medidasDaHachura } from '../plan/hatch.ts';
import { LIGHT, type PlanDrawList } from '../plan/types.ts';
import { buildSheetDrawList } from './build.ts';
import { partsOf } from './convert.ts';
import { HATCH_MIN_PX, coberturaMediaHachura, hachuraSimplificada, periodoHachuraPx } from './hatch.ts';
import { sectionPartsOf } from './viewports.ts';

const quadrado = (x0: number, y0: number, x1: number, y1: number) => [
  [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
];
const PX_POR_MM_100 = 96 / 25.4;
const PX_POR_MM_25 = PX_POR_MM_100 * 0.25;

describe('hachura da prancha na tela: período em pixels e cor média', () => {
  it('o período em px por escala nunca é desenhado abaixo de 3 px: no zoom de 25 % a folha cai para a cor média', () => {
    for (const escala of [25, 50, 100, 200]) {
      const papel = hachuraDePrancha(escala);
      // Passo no papel 1,5 a 3 mm: a folha em 25 % dá 0,945 px/mm.
      expect(papel.pitchMm).toBeGreaterThanOrEqual(1.5);
      expect(papel.pitchMm).toBeLessThanOrEqual(3);
      // Zoom da vista da folha em px/m na tela a 25 %: 1 m do modelo = (1000/escala) mm de papel.
      const zoomTela = (1000 / escala) * PX_POR_MM_25;
      const periodoMundoPx = medidasDaHachura(papel, zoomTela).espaco * zoomTela;
      expect(periodoMundoPx).toBeCloseTo(periodoHachuraPx(papel.pitchMm, PX_POR_MM_25), 9);
      expect(periodoHachuraPx(papel.pitchMm, PX_POR_MM_25)).toBeLessThan(HATCH_MIN_PX);
      expect(hachuraSimplificada(papel.pitchMm, PX_POR_MM_25)).toBe(true);
      // Em tamanho real (100 %) o período passa do mínimo e as linhas vetoriais valem.
      expect(hachuraSimplificada(papel.pitchMm, PX_POR_MM_100)).toBe(false);
      expect(periodoHachuraPx(papel.pitchMm, PX_POR_MM_100)).toBeGreaterThanOrEqual(HATCH_MIN_PX);
    }
    // Limite exato: 1,5 mm × 2 px/mm = 3 px desenha linhas; logo abaixo cai para a cor média.
    expect(periodoHachuraPx(1.5, 2)).toBe(3);
    expect(hachuraSimplificada(1.5, 2)).toBe(false);
    expect(hachuraSimplificada(1.5, 1.99)).toBe(true);
  });

  it('partsOf guarda a hachura em mm de papel com metadados de tela; a cor média é leve e os traços vêm antes das linhas do desenho', () => {
    const polys = [quadrado(0, 0, 10, 10)];
    const list: PlanDrawList = {
      background: '#ffffff',
      fills: [{ polygons: polys, color: '#ffffff', alpha: 1, hatch: { kind: 'cross', color: '#454649', papel: hachuraDePrancha(100) } }],
      strokes: [{ pts: [{ x: 0, y: 5 }, { x: 10, y: 5 }], closed: false, widthPx: 1000, color: '#000000', alpha: 1 }],
      labels: [],
    };
    const parts = partsOf(list, (q) => q, LIGHT);
    expect(parts.hachuras).toHaveLength(1);
    const h = parts.hachuras![0]!;
    expect(h.pitchMm).toBe(1.5);
    expect(h.pathStart).toBe(0);
    expect(h.pathCount).toBe(parts.paths.length - 1);
    expect(h.fillStart).toBe(1);
    expect(h.fillCount).toBe(0);
    expect(h.afterFill).toBe(0);
    expect(h.cobertura).toBeGreaterThan(0);
    expect(h.cobertura).toBeLessThanOrEqual(0.18);
    expect(parts.paths[parts.paths.length - 1]!.color).toBe('#000000');
    // O PDF/DXF recebe a geometria vetorial sem os metadados de tela.
    const p = createEmptyProject();
    const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
    p.elements[w.id] = { ...w, order: 1 } as Wall;
    p.nextOrder = 2;
    p.sheets = [{
      id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
      titleBlock: { ...emptyTitleBlock(), project: 'Casa' },
      viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 }],
    } satisfies Sheet];
    const grupo = buildSheetDrawList(p, 'sh1')!.groups[0]!;
    expect(grupo).not.toHaveProperty('hachuras');
    expect(grupo.paths.length).toBeGreaterThan(0);
  });

  it('a cobertura média existe e fica leve nos padrões novos e antigos', () => {
    const papel = hachuraDePrancha(100);
    for (const kind of ['diagonal', 'cross', 'dots', 'brick', 'concrete', 'timber', 'insulation', 'earth', 'gypsum', 'steel', 'grass'] as const) {
      const c = coberturaMediaHachura(kind, papel);
      expect(c, kind).toBeGreaterThan(0);
      expect(c, kind).toBeLessThanOrEqual(0.18);
    }
    expect(coberturaMediaHachura('solid', papel)).toBe(0);
    expect(coberturaMediaHachura('none', papel)).toBe(0);
  });
});

describe('elevação na prancha mostra o desenho de linhas, não massas', () => {
  function cena(): Project {
    const p = createEmptyProject('placas');
    const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
    p.elements[w.id] = { ...w, order: 1 } as Wall;
    p.nextOrder = 2;
    const fam = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
    p.componentFamilies = { [fam.id]: fam };
    const pl: Component = {
      id: 'p1', kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0', order: 3,
      x: 2, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'p1', values: { conteudo: 'saida_direita' },
    };
    p.elements[pl.id] = pl;
    p.views = [{ id: 'eS', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: 0 }, b: { x: 5, y: 0 }, depth: 4 }];
    p.sheets = [{
      id: 'sh3', number: 'A-301', name: 'Elevações', size: 'A1', orientation: 'landscape', margin: 20,
      titleBlock: { ...emptyTitleBlock(), project: 'Casa' },
      viewports: [{ id: 'vp', view: { kind: 'section', sectionId: 'eS' }, at: { x: 20, y: 20 }, size: { w: 250, h: 250 }, scale: 100 }],
    } satisfies Sheet];
    return p;
  }

  it('os traços da placa e da parede saem com espessura de papel (sem borda de 26 mm) e a vista tem linhas além dos preenchimentos', () => {
    const p = cena();
    const vp = p.sheets![0]!.viewports[0]! as SheetViewport;
    const parts = sectionPartsOf(p, 'eS', vp);
    expect(parts.fills.length).toBeGreaterThan(0);
    expect(parts.paths.length).toBeGreaterThan(parts.fills.length);
    const maxW = Math.max(...parts.paths.map((s) => s.widthMm));
    expect(maxW).toBeLessThanOrEqual(2);
    expect(Math.min(...parts.paths.map((s) => s.widthMm))).toBeGreaterThanOrEqual(0.09);
    const list = buildSheetDrawList(p, 'sh3')!;
    const g = list.groups[0]!;
    expect(g.fills.length).toBeGreaterThan(0);
    expect(g.paths.length).toBeGreaterThan(g.fills.length);
    expect(Math.max(...g.paths.map((s) => s.widthMm))).toBeLessThanOrEqual(2);
  });
});
