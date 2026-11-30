import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { createEmptyProject } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { resolverRotulos } from '../plan/zoomOps.ts';
import { buildSectionDrawList } from './build.ts';
import { LEVEL_HEAD_RADIUS_MM, LEVEL_TEXT_GAP_MM, pickSectionLevel, pickSectionLevelHeadHandle, sectionLevelHeadBox, sectionLevelHeadGrip, sectionLevelHeadLayout, sectionLevelBreakButton, sectionLevelHighlightOps, sectionLevelTip } from './levelSelection.ts';

const project = createEmptyProject('t');
const section = computeSection(project, { a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, depth: 4 });
const viewport = { cx: 3, cy: 1, zoom: 100, width: 800, height: 600 };
const lista = (levelHeads?: Record<string, { dx: number; dy: number }>) => buildSectionDrawList({ project, section, viewport, theme: LIGHT, dark: false, showGrid: false, ...(levelHeads ? { levelHeads } : {}) });
const tracejadas = (d: ReturnType<typeof lista>) => d.strokes.filter((s) => s.dash?.join() === '10,5' && s.color === LIGHT.inkSoft);

describe('cabeça do nível: desenho único (build, prancha e realce)', () => {
  it('sem cabeça: reta de ponta a ponta e, na ponta direita, círculo com dois quadrantes opostos cheios centrado na linha', () => {
    const d = lista();
    const linha = tracejadas(d)[0]!;
    const z = section.levels[0]!.z;
    expect(linha.pts).toEqual([{ x: -0.5, y: z }, { x: 6.5, y: z }]);
    const i = d.strokes.indexOf(linha);
    const rotulo = d.labels.find((l) => l.text.startsWith(section.levels[0]!.name))!;
    const m = rotulo.papel!.escala / 1000;
    const tip = { x: 6.5, y: z };
    const r = LEVEL_HEAD_RADIUS_MM * m;
    // Círculo fechado de raio r com o centro na ponta da linha (não acima nem abaixo dela).
    const circulo = d.strokes[i + 1]!;
    expect(circulo.closed).toBe(false);
    expect(circulo.pts[0]).toEqual(circulo.pts.at(-1));
    for (const p of circulo.pts) expect(Math.hypot(p.x - tip.x, p.y - tip.y)).toBeCloseTo(r, 9);
    const pts = circulo.pts.slice(1);
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    expect(cx).toBeCloseTo(tip.x, 9);
    expect(cy).toBeCloseTo(tip.y, 9);
    // Dois quadrantes opostos (superior direito e inferior esquerdo), cheios, centrados na ponta.
    const cheios = d.fills.filter((f) => f.color === LIGHT.inkSoft && f.polygons[0]![0]![0]!.x === tip.x && f.polygons[0]![0]![0]!.y === tip.y);
    expect(cheios).toHaveLength(2);
    const [q1, q2] = cheios.map((f) => f.polygons[0]![0]!);
    expect(q1!.slice(1).every((p) => p.x >= tip.x - 1e-9 && p.y >= tip.y - 1e-9)).toBe(true);
    expect(q2!.slice(1).every((p) => p.x <= tip.x + 1e-9 && p.y <= tip.y + 1e-9)).toBe(true);
    // A cruz (horizontal e vertical) passa pelo centro.
    const cruz = d.strokes[i + 2]!.pts;
    expect(cruz.filter((p) => p.y === tip.y).length).toBeGreaterThanOrEqual(3);
    expect(cruz.filter((p) => p.x === tip.x).length).toBeGreaterThanOrEqual(3);
    expect(cruz).toContainEqual(tip);
    expect(rotulo.at).toEqual(tip);
  });

  it('o texto (nome + cota) fica do lado de fora do símbolo, à direita da ponta e na altura da linha, alinhado à esquerda', () => {
    const rotulo = lista().labels.find((l) => l.text.startsWith(section.levels[0]!.name))!;
    expect(rotulo.align).toBe('left');
    expect(rotulo.papel!.desvio).toEqual({ mm: LEVEL_HEAD_RADIUS_MM + LEVEL_TEXT_GAP_MM, ux: 1, uy: 0 });
    // Depois do desvio de papel (zoom 100) o texto começa à direita do círculo: dx > raio do símbolo em px, dy = 0.
    const [r] = resolverRotulos([rotulo], 100);
    const raioPx = (LEVEL_HEAD_RADIUS_MM / 1000) * rotulo.papel!.escala * 100;
    expect(r!.dx!).toBeGreaterThan(raioPx);
    expect(r!.dy).toBe(0);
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
      const circulo = d.strokes[d.strokes.indexOf(linha) + 1]!;
      expect(Math.max(...circulo.pts.map((p) => p.x)) + Math.min(...circulo.pts.map((p) => p.x))).toBeCloseTo(2 * tip.x, 9);
      expect(Math.max(...circulo.pts.map((p) => p.y)) + Math.min(...circulo.pts.map((p) => p.y))).toBeCloseTo(2 * tip.y, 9);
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
    // O símbolo é um círculo centrado na ponta: o centro e a borda de cima/baixo do círculo pegam.
    expect(pickSectionLevel(lv, undefined, { x: 6.9, y: 0.5 }, 0.001, 100, undefined, heads)).toBe('a');
    expect(pickSectionLevel(lv, undefined, { x: 6.9, y: h.maxY - 0.01 }, 0.001, 100, undefined, heads)).toBe('a');
    expect(pickSectionLevel(lv, undefined, { x: 6.9, y: h.minY + 0.01 }, 0.001, 100, undefined, heads)).toBe('a');
    const velha = sectionLevelHeadBox(6.5, 0, 100);
    expect(pickSectionLevel(lv, undefined, { x: 6.5, y: velha.maxY + 0.2 }, 0.001, 100, undefined, heads)).toBeNull();
  });

  it('acha a bolinha e o botão de quebra junto da ponta da cabeça', () => {
    const tip = sectionLevelTip(6, undefined, heads, 'a', 0);
    expect(tip).toEqual({ x: 6.9, y: 0.5 });
    const g = sectionLevelHeadGrip(tip, 100);
    const b = sectionLevelBreakButton(tip, 100);
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'a', g, 0.02, 100)).toBe('grip');
    expect(pickSectionLevelHeadHandle(lv, undefined, heads, 'a', b, 0.02, 100)).toBe('break');
    // As alças ficam acima do símbolo (o texto ocupa a direita, na altura da linha).
    expect(g).toEqual({ x: tip.x, y: tip.y + 0.5 });
    expect(b.y).toBeCloseTo(tip.y + 0.5);
    expect(b.x).toBeGreaterThan(tip.x);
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
