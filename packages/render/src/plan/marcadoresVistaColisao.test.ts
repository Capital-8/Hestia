import { describe, expect, it } from 'vitest';
import { createEmptyProject, emptyTitleBlock, type Project, type SectionView, type Sheet } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { buildPlanGeometry, buildPlanDrawListPapel, type PlanInput } from './build.ts';
import { LIGHT } from './types.ts';
import { buildSheetDrawList } from '../sheet/build.ts';

const VIEW: PlanInput = {
  project: createEmptyProject(),
  levelId: 'lv_0',
  resolved: resolveLevel(createEmptyProject(), 'lv_0', new Map()),
  below: null,
  viewport: { cx: 4, cy: 4, zoom: 100, width: 800, height: 600 },
  theme: LIGHT,
  dark: false,
  selection: [],
  hover: null,
  preview: [],
  inference: null,
  showGrid: false,
};

function projeto(colisao: boolean): Project {
  const p = createEmptyProject('Marcadores');
  const side = 8;
  const views: SectionView[] = [
    {
      id: 'sec_b', name: 'Corte BB', kind: 'section',
      a: colisao ? { x: side / 2, y: -2 } : { x: 100, y: -2 },
      b: colisao ? { x: side / 2, y: side + 2 } : { x: 100, y: side + 2 },
      depth: side,
    },
    { id: 'el_s', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: -2 }, b: { x: side + 1, y: -2 }, depth: side + 4 },
    { id: 'el_n', name: 'Elevação Norte', kind: 'elevation', a: { x: side + 1, y: side + 2 }, b: { x: -1, y: side + 2 }, depth: side + 4 },
  ];
  p.views = views;
  return p;
}

const entrada = (p: Project): PlanInput => ({ ...VIEW, project: p, resolved: resolveLevel(p, 'lv_0', new Map()) });

/** Centro da bolha de um rótulo: média das duas linhas (nome/prancha) que a marca desenha. */
function centroDaLabels(ops: { labels: Array<{ at: { x: number; y: number }; text: string }> }, texto: string): { x: number; y: number } | null {
  const i = ops.labels.findIndex((l) => l.text === texto);
  if (i < 0) return null;
  const a = ops.labels[i]!;
  const b = ops.labels[i === 0 ? 1 : i - 1]!;
  return { x: (a.at.x + b.at.x) / 2, y: (a.at.y + b.at.y) / 2 };
}

describe('marcador de elevação não fica sobre o corte na mesma planta', () => {
  it('com colisão: desliza ao longo da linha de elevação, sem mover o corte e sem gravar no projeto', () => {
    const p = projeto(true);
    const antes = JSON.stringify(p);
    const ops = buildPlanGeometry(entrada(p));
    const sul = centroDaLabels(ops, 'Elevação Sul')!;
    const norte = centroDaLabels(ops, 'Elevação Norte')!;
    const corte = centroDaLabels(ops, 'Corte BB')!;
    expect(sul).not.toBeNull();
    expect(norte).not.toBeNull();
    // O corte fica no meio da linha (ponto original); a elevação sai dele, mas continua sobre a própria linha y = -2 / y = 10.
    expect(corte.x).toBeCloseTo(4, 9);
    expect(corte.y).toBeCloseTo(-2, 9);
    expect(sul.y).toBeCloseTo(-2, 9);
    expect(norte.y).toBeCloseTo(10, 9);
    expect(Math.abs(sul.x - 4)).toBeGreaterThan(1);
    expect(Math.abs(norte.x - 4)).toBeGreaterThan(1);
    // Os dois sentidos são determinísticos e ficam sobre a linha, sem obrigar o mesmo lado.
    expect(Number.isFinite(norte.x)).toBe(true);
    // Determinístico e sem efeito colateral no projeto.
    expect(buildPlanGeometry(entrada(p)).labels).toEqual(ops.labels);
    expect(JSON.stringify(p)).toBe(antes);
  });

  it('quando só a linha de corte cruza o marcador (sem bolha no ponto), ele também sai de cima da linha', () => {
    const p = createEmptyProject('Linha');
    p.views = [
      { id: 'sec', name: 'Corte A', kind: 'section', a: { x: 4, y: -5 }, b: { x: 4, y: 15 }, depth: 8 },
      { id: 'el', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: -2 }, b: { x: 9, y: -2 }, depth: 8 },
    ];
    const ops = buildPlanGeometry(entrada(p));
    const elev = centroDaLabels(ops, 'Elevação Sul')!;
    expect(elev.y).toBeCloseTo(-2, 9);
    expect(Math.abs(elev.x - 4)).toBeGreaterThan(0.5);
  });

  it('sem colisão: o marcador permanece no meio da linha, como sempre', () => {
    const p = projeto(false);
    const ops = buildPlanGeometry(entrada(p));
    const sul = centroDaLabels(ops, 'Elevação Sul')!;
    const norte = centroDaLabels(ops, 'Elevação Norte')!;
    expect(sul.x).toBeCloseTo(4, 9);
    expect(sul.y).toBeCloseTo(-2, 9);
    expect(norte.x).toBeCloseTo(4, 9);
    expect(norte.y).toBeCloseTo(10, 9);
  });

  it('a prancha/PDF usam o mesmo afastamento da tela (mesma posição em papel)', () => {
    const p = projeto(true);
    const papel = buildPlanDrawListPapel(entrada(p));
    const telas = buildPlanGeometry(entrada(p));
    const sulPapel = centroDaLabels(papel, 'Elevação Sul')!;
    const sulTela = centroDaLabels(telas, 'Elevação Sul')!;
    expect(sulPapel.x).toBeCloseTo(sulTela.x, 12);
    expect(sulPapel.y).toBeCloseTo(sulTela.y, 12);
    const sheet: Sheet = {
      id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
      titleBlock: { ...emptyTitleBlock(), project: 'Teste' },
      viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 }],
    };
    const comPrancha: Project = { ...p, sheets: [sheet] };
    const g = buildSheetDrawList(comPrancha, 'sh1', 'pt')!.groups[0]!;
    const txt = (s: string) => g.texts.find((t) => t.text === s)!;
    const elev = txt('Elevação Sul');
    const corte = g.texts.filter((t) => t.text === 'Corte BB')[0]!;
    expect(Math.hypot(elev.at.x - corte.at.x, elev.at.y - corte.at.y)).toBeGreaterThan(1);
  });
});
