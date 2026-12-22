import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  DEFAULT_LINE_WEIGHTS,
  ProjectStore,
  createEmptyProject,
  graphicsOf,
  makePlanta,
  type Project,
} from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { raioDoSimbolo, simboloPlanta } from '../plan/vegetacaoSimbolo.ts';
import { vegetacaoOps } from '../plan/vegetacao.ts';
import { planStyleOf } from '../plan/style.ts';
import { obterEspecieVegetacao } from '../vegetacao/catalogo.ts';
import { buildSectionDrawList } from './build.ts';

function comPlanta(): Project {
  const s = new ProjectStore(createEmptyProject('Teste'));
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 2, y: 1 }, altura: 8, copa: 6 }) });
  return s.project;
}

function comTabelaDePenas(p: Project, mm100: number): Project {
  const lineWeights = DEFAULT_LINE_WEIGHTS.map((r, i) => (i === 0 ? ([0.18, mm100, mm100] as const) : r));
  return { ...p, graphics: { ...graphicsOf(p), lineWeights } };
}

describe('símbolo da planta em planta, corte e elevação', () => {
  it('o símbolo de planta tem o diâmetro real da copa em todos os tipos e marca do tronco', () => {
    const simbolos = ['copa_irregular', 'palmeira', 'arbusto', 'forracao', 'vaso', 'araucaria', 'conifera', 'coluna', 'pendente'] as const;
    for (const simbolo of simbolos) {
      for (const semente of [1, 17, 999]) {
        const g = simboloPlanta(simbolo, { x: 3, y: -2 }, 6, 0.7, semente);
        expect(raioDoSimbolo(g, { x: 3, y: -2 }), `${simbolo}#${semente}`).toBeCloseTo(3, 8);
        expect(g.tracos.length, `${simbolo}#${semente}`).toBeGreaterThan(0);
      }
    }
  });

  it('a planta na planta desenha a copa com o diâmetro real e a espessura de papel da categoria', () => {
    const p = comPlanta();
    const paint = planStyleOf(p, 'lv_0', 100).paint.vegetacao;
    const ops = vegetacaoOps(p, 'lv_0', undefined, LIGHT, false, paint, 100);
    const anel = ops.strokes.find((s) => s.closed && s.pts.length > 20);
    expect(anel).toBeDefined();
    const raio = Math.max(...anel!.pts.map((q) => Math.hypot(q.x - 2, q.y - 1)));
    expect(raio).toBeCloseTo(3, 6);
    expect(anel!.papel?.mm).toBeCloseTo(0.1, 9);
    expect(anel!.papel?.escala).toBe(100);
  });

  it('a espessura vem da tabela de penas do projeto quando ela muda', () => {
    const p = comTabelaDePenas(comPlanta(), 0.55);
    const paint = planStyleOf(p, 'lv_0', 100).paint.vegetacao;
    const ops = vegetacaoOps(p, 'lv_0', undefined, LIGHT, false, paint, 100);
    const anel = ops.strokes.find((s) => s.closed && s.pts.length > 20);
    expect(anel!.papel?.mm).toBeCloseTo(0.55, 9);
  });

  it('no corte e na elevação a silhueta tem a altura real e a copa real, na espessura da categoria', () => {
    const p = comPlanta();
    for (const line of [
      { a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 10 },
      { a: { x: 0, y: -2 }, b: { x: 5, y: -2 }, depth: 10 },
    ]) {
      const section = computeSection(p, line);
      const draw = buildSectionDrawList({
        project: p,
        section,
        viewport: { cx: 2, cy: 4, zoom: 60, width: 800, height: 600 },
        theme: LIGHT,
        dark: false,
        showGrid: false,
      });
      const cor = obterEspecieVegetacao('ipe_amarelo').corSimbolo2d;
      const veg = draw.strokes.filter((s) => s.color === cor && s.papel);
      expect(veg.length).toBeGreaterThanOrEqual(2);
      const pts = veg.flatMap((s) => s.pts);
      const ys = pts.map((q) => q.y);
      const xs = pts.map((q) => q.x);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(8, 6);
      expect(Math.min(...ys)).toBeCloseTo(0, 6);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6, 6);
      expect(veg[0]!.papel?.mm).toBeCloseTo(0.1, 9);
      expect(veg[0]!.papel?.escala).toBe(100);
    }
  });

  it('a silhueta do corte usa a tabela de penas do projeto', () => {
    const p = comTabelaDePenas(comPlanta(), 0.55);
    const section = computeSection(p, { a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 10 });
    const draw = buildSectionDrawList({
      project: p,
      section,
      viewport: { cx: 2, cy: 4, zoom: 60, width: 800, height: 600 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
    });
    const cor = obterEspecieVegetacao('ipe_amarelo').corSimbolo2d;
    const veg = draw.strokes.filter((s) => s.color === cor && s.papel);
    expect(veg.length).toBeGreaterThan(0);
    expect(veg[0]!.papel?.mm).toBeCloseTo(0.55, 9);
  });
});
