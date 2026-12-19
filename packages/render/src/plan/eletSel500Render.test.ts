import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import { computeSection, resolveLevel, type SectionResult } from '@hestia/engine';
import {
  ProjectStore, createEmptyProject, familiaDaBiblioteca, makeLevel, makeWall,
  type Familia, type Id, type Project,
} from '@hestia/model';
import { buildSectionDrawList, type SectionInput } from '../section/build.ts';
import { highlightOps } from '../section/highlight.ts';
import { PlanFrame, planFrameUpdateOf, type PlanViewState, type PlanFrameUpdate } from './planFrame.ts';
import { LIGHT } from './types.ts';

/*
 * Seleção de 500 pontos elétricos em 3 níveis no desenho:
 * - a planta desenha os 500 destacados; mudar a seleção refaz só a sobreposição (a geometria do nível fica em cache);
 * - corte e elevação com 500 selecionados têm realce O(itens + selecionados), sem laço O(itens × selecionados).
 */

const FAMS = ['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luz_plafon'] as const;
const VIEWPORT = { cx: 8, cy: 5, zoom: 60, width: 800, height: 600 };
const NULL_SINK = { setSlot: (): void => {}, setBackground: (): void => {} };

function cenario(n = 500): { project: Project; ids: Id[] } {
  const p = createEmptyProject('render-sel500');
  const families: Record<string, Familia> = {};
  for (const id of FAMS) families[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = families;
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }),
    makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6 }),
  ];
  const ids: Id[] = [];
  for (let i = 0; i < n; i++) {
    const id = `t${i}`;
    const fam = FAMS[i % 3]!;
    const famDef = families[fam]!;
    const k = Math.floor(i / 3);
    p.elements[id] = {
      id, kind: 'component', familyId: fam, typeId: famDef.tipoPadrao ?? famDef.tipos[0]?.id ?? null,
      levelId: `lv_${i % 3}`, order: i + 1,
      x: 1 + (k % 25) * 0.6, y: 1 + Math.floor(k / 25) * 0.6 + (i % 3) * 0.2,
      z: 0, rotation: 0, mirrored: false, mark: id,
    };
    ids.push(id);
  }
  return { project: new ProjectStore(p).project, ids };
}

const estadoDaPlanta = (project: Project, selection: Id[]): PlanViewState => ({
  project,
  version: 1,
  levelId: 'lv_0',
  v: VIEWPORT,
  theme: LIGHT,
  dark: false,
  gpu: false,
  showGrid: false,
  showUnderlay: false,
  showRoofProjection: false,
  thinLines: false,
  selection,
  hover: null,
  preview: [],
  inference: null,
  resolve: (id) => resolveLevel(project, id, new Map()),
});

describe('desenho com 500 pontos elétricos selecionados (planta, corte e elevação)', () => {
  it('planta: a seleção refaz só a sobreposição, não a geometria do nível; o destaque dos 500 sai no orçamento', () => {
    const { project, ids } = cenario();
    const base = planFrameUpdateOf(estadoDaPlanta(project, []));
    const comSelecao = planFrameUpdateOf(estadoDaPlanta(project, ids));
    expect(comSelecao.geometryKey).toBe(base.geometryKey);
    expect(comSelecao.overlayKey).not.toBe(base.overlayKey);

    let geometrias = 0;
    let sobreposicoes = 0;
    const contar = (u: PlanFrameUpdate): PlanFrameUpdate => ({
      ...u,
      geometry: () => { geometrias++; return u.geometry(); },
      overlay: () => { sobreposicoes++; return u.overlay(); },
    });
    const frame = new PlanFrame(NULL_SINK);
    const t0 = performance.now();
    frame.update(contar(base));
    frame.update(contar(comSelecao));
    const ms = performance.now() - t0;
    expect(geometrias).toBe(1);
    expect(sobreposicoes).toBe(2);
    expect(ms, 'planta trocando a seleção para 500').toBeLessThan(1500);

    const t1 = performance.now();
    const ops = comSelecao.overlay();
    const msOverlay = performance.now() - t1;
    expect(ops.strokes.filter((s) => s.widthPx === 2 && s.color === LIGHT.select).length).toBeGreaterThanOrEqual(500);
    expect(msOverlay, 'sobreposição de 500 pontos').toBeLessThan(1000);
    console.log(`[fluidez] planta: 500 selecionados overlay ${msOverlay.toFixed(1)} ms (quadro ${ms.toFixed(1)} ms)`);
  });

  it('corte e elevação: realce de 500 selecionados sem O(n²)', () => {
    const ids = Array.from({ length: 500 }, (_, i) => `c${i}`);
    const rect = (i: number): MultiPolygon => [[[
      { x: i * 0.5, y: 0 }, { x: i * 0.5 + 0.2, y: 0 },
      { x: i * 0.5 + 0.2, y: 0.2 }, { x: i * 0.5, y: 0.2 },
    ]]];
    const secao = {
      cut: ids.map((componentId, i) => ({ materialId: 'mat', polygons: rect(i), sources: [{ componentId }] })),
      openings: [],
      beyond: [],
      silhouette: [],
      membranes: [],
      levels: [],
    } as unknown as SectionResult;
    const fills: Parameters<typeof highlightOps>[3] = [];
    const strokes: Parameters<typeof highlightOps>[4] = [];
    const t0 = performance.now();
    highlightOps(secao, { selection: ids, hover: null }, LIGHT, fills, strokes);
    const ms = performance.now() - t0;
    expect(fills).toHaveLength(500);
    expect(strokes).toHaveLength(500);
    expect(ms, 'realce de 500 itens no corte/elevação').toBeLessThan(500);
    console.log(`[fluidez] corte/elevação: realce de 500 itens ${ms.toFixed(1)} ms`);
  });

  it('o desenho completo em corte e elevação com 500 selecionados fica no orçamento', () => {
    const { project, ids } = cenario();
    const s = new ProjectStore(project);
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 6 }, b: { x: 20, y: 6 }, height: 3 }) });
    const p = s.project;
    const corte = computeSection(p, { a: { x: 0, y: 1 }, b: { x: 20, y: 1 }, depth: 10 });
    const elevacao = computeSection(p, { a: { x: 0, y: -2 }, b: { x: 20, y: -2 }, depth: 10 });
    const input = (section: SectionResult): SectionInput => ({
      project: p, section, viewport: VIEWPORT, theme: LIGHT, dark: false, showGrid: false,
      highlight: { selection: ids, hover: null },
    });
    const t0 = performance.now();
    const dc = buildSectionDrawList(input(corte));
    const de = buildSectionDrawList(input(elevacao));
    const ms = performance.now() - t0;
    expect(dc.fills.length).toBeGreaterThan(0);
    expect(de.fills.length).toBeGreaterThan(0);
    expect(ms, 'corte + elevação com 500 selecionados').toBeLessThan(1500);
    console.log(`[fluidez] corte + elevação com 500 selecionados: ${ms.toFixed(1)} ms`);
  });
});
