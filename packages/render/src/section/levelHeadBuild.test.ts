import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { createEmptyProject } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from './build.ts';
import { pickSectionLevel, pickSectionLevelHeadHandle, sectionLevelHeadBox, sectionLevelHeadGrip, sectionLevelHeadLayout, sectionLevelBreakButton, sectionLevelHighlightOps, sectionLevelTip } from './levelSelection.ts';

const project = createEmptyProject('t');
const section = computeSection(project, { a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, depth: 4 });
const viewport = { cx: 3, cy: 1, zoom: 100, width: 800, height: 600 };
const lista = (levelHeads?: Record<string, { dx: number; dy: number }>) => buildSectionDrawList({ project, section, viewport, theme: LIGHT, dark: false, showGrid: false, ...(levelHeads ? { levelHeads } : {}) });
const tracejadas = (d: ReturnType<typeof lista>) => d.strokes.filter((s) => s.dash?.join() === '10,5' && s.color === LIGHT.inkSoft);

describe('cabeça do nível: desenho único (build, prancha e realce)', () => {
  it('sem cabeça, o desenho é o de sempre: reta de ponta a ponta, triângulo e serpentina na ponta direita', () => {
    const d = lista();
    const linha = tracejadas(d)[0]!;
    const z = section.levels[0]!.z;
    expect(linha.pts).toEqual([{ x: -0.5, y: z }, { x: 6.5, y: z }]);
    const i = d.strokes.indexOf(linha);
    const rotulo = d.labels.find((l) => l.text.startsWith(section.levels[0]!.name))!;
    const m = rotulo.papel!.escala / 1000;
    const tip = { x: 6.5, y: z };
    const triH = 3.2 * m;
    const triW = 2.4 * m;
    expect(d.strokes[i + 1]!.pts).toEqual([tip, { x: tip.x - triW, y: tip.y + triH }, { x: tip.x + triW, y: tip.y + triH }, tip]);
    const em = (f: number, fx: number) => ({ x: tip.x - triW * fx, y: tip.y + triH * f });
    expect(d.strokes[i + 2]!.pts).toEqual([tip, em(0.25, 0), em(0.25, 0.25), em(0.5, 0.5), em(0.5, 0), em(0.75, 0), em(0.75, 0.75), em(0.75, 0), { x: tip.x, y: tip.y + triH }]);
    expect(rotulo.at).toEqual(tip);
  });

  it('cabeça vazia ou de outro nível não muda nada', () => {
    const base = JSON.stringify(lista().strokes);
    expect(JSON.stringify(lista({}).strokes)).toBe(base);
    expect(JSON.stringify(lista({ lv_x: { dx: 1, dy: 1 } }).strokes)).toBe(base);
    expect(JSON.stringify(lista({ [section.levels[0]!.levelId]: { dx: 0, dy: 0 } }).strokes)).toBe(base);
  });

  it('com quebra, a linha dobra até a cabeça e a cabeça e o texto sobem; abaixo da linha, descem', () => {
    const l = section.levels[0]!;
    for (const dy of [0.5, -0.5]) {
      const d = lista({ [l.levelId]: { dx: 0.4, dy } });
      const linha = tracejadas(d)[0]!;
      const tip = { x: 6.9, y: l.z + dy };
      expect(linha.pts[0]).toEqual({ x: -0.5, y: l.z });
      expect(linha.pts[1]).toEqual({ x: 6.5, y: l.z });
      expect(linha.pts.at(-1)).toEqual(tip);
      expect(linha.pts.length).toBe(4);
      expect(d.labels.find((x) => x.text.startsWith(l.name))!.at).toEqual(tip);
      expect(d.strokes[d.strokes.indexOf(linha) + 1]!.pts[0]).toEqual(tip);
    }
  });
});

describe('layout da cabeça', () => {
  it('só dx>0 prolonga a linha; dx<0 sem dy deixa a cabeça sobre a linha; a diagonal sem folga em x vai direto à cabeça', () => {
    expect(sectionLevelHeadLayout(0, 5, 2, { dx: 1, dy: 0 })).toEqual({ line: [{ x: 0, y: 2 }, { x: 5, y: 2 }, { x: 6, y: 2 }], tip: { x: 6, y: 2 } });
    expect(sectionLevelHeadLayout(0, 5, 2, { dx: -1, dy: 0 }).line).toHaveLength(2);
    expect(sectionLevelHeadLayout(0, 5, 2, { dx: 0.1, dy: 1 })).toEqual({ line: [{ x: 0, y: 2 }, { x: 5, y: 2 }, { x: 5.1, y: 3 }], tip: { x: 5.1, y: 3 } });
    expect(sectionLevelHeadLayout(0, 5, 2, { dx: 1, dy: 1 }).line).toHaveLength(4);
  });
});

describe('pick e alças da cabeça', () => {
  const lv = { length: 6, levels: [{ levelId: 'a', name: 'A', z: 0 }, { levelId: 'b', name: 'B', z: 3 }] };
  const heads = { a: { dx: 0.4, dy: 0.5 } };

  it('pega a diagonal e a cabeça deslocada, não mais a ponta antiga da cabeça', () => {
    expect(pickSectionLevel(lv, undefined, { x: 6.5 + 0.1, y: 0.25 }, 0.05, 100, undefined, heads)).toBe('a');
    const h = sectionLevelHeadBox(6.9, 0.5, 100);
    expect(pickSectionLevel(lv, undefined, { x: 6.9, y: h.maxY - 0.01 }, 0.001, 100, undefined, heads)).toBe('a');
    const velha = sectionLevelHeadBox(6.5, 0, 100);
    expect(pickSectionLevel(lv, undefined, { x: 6.5, y: velha.maxY - 0.01 }, 0.001, 100, undefined, heads)).toBeNull();
  });

  it('acha a bolinha e o botão de quebra junto da ponta da cabeça', () => {
    const tip = sectionLevelTip(6, undefined, heads, 'a', 0);
    expect(tip).toEqual({ x: 6.9, y: 0.5 });
    const g = sectionLevelHeadGrip(tip, 100);
    const b = sectionLevelBreakButton(tip, 100);
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'a', g, 0.02, 100)).toBe('grip');
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'a', b, 0.02, 100)).toBe('break');
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'a', { x: 0, y: 0 }, 0.02, 100)).toBeNull();
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'zz', g, 0.02, 100)).toBeNull();
  });

  it('o realce acompanha a prévia da cabeça (acima ou abaixo da linha)', () => {
    const acima = sectionLevelHighlightOps(lv, undefined, 'a', 100, '#00f', { headOverride: { dx: 0.2, dy: 0.6 } });
    const abaixo = sectionLevelHighlightOps(lv, undefined, 'a', 100, '#00f', { headOverride: { dx: 0.2, dy: -0.6 } });
    expect(acima[0]!.pts.at(-1)!.y).toBeCloseTo(0.6);
    expect(abaixo[0]!.pts.at(-1)!.y).toBeCloseTo(-0.6);
    expect(sectionLevelHighlightOps(lv, undefined, 'a', 100, '#00f', { heads, headOverride: null })[0]!.pts).toHaveLength(2);
    expect(sectionLevelHighlightOps(lv, undefined, 'a', 100, '#00f', { heads })[0]!.pts).toHaveLength(4);
  });
});
