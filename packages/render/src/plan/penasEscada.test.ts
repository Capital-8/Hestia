import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ProjectStore, buildTemplate, type Project } from '@hestia/model';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { LIGHT, type StrokeOp } from './types.ts';

/** Escada, marca de corte: espelhos em vista, só a linha de corte grossa; bolha da marca é anotação. */
function projeto(): { p: Project; levelId: string } {
  const base = buildTemplate('house-premium');
  const stair = Object.values(base.elements).find((e) => e.kind === 'stair');
  const levelId = stair && 'levelId' in stair ? (stair.levelId as string) : base.levels[0]!.id;
  const s = new ProjectStore(base);
  s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'fixed', rows: { 'stair.cut': { mm: 0.77 }, 'stair.view': { mm: 0.21 }, dim: { mm: 0.19 }, 'cutMark.ends': { mm: 0.61 } } } } as never });
  return { p: s.project, levelId };
}

describe('escada na planta com a tabela de penas', () => {
  it('os espelhos saem em vista; a pena de cortado fica para a linha de corte', () => {
    const { p, levelId } = projeto();
    const input: PlanInput = { project: p, levelId, resolved: resolveLevel(p, levelId, new Map()), below: null, viewport: { cx: 5, cy: 5, zoom: 100, width: 1200, height: 900 }, theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false };
    const l = buildPlanDrawList(input);
    const doMm = (mm: number): StrokeOp[] => l.strokes.filter((s) => s.papel && Math.abs(s.papel.mm - mm) < 1e-9);
    const vistos = doMm(0.21).filter((s) => !s.closed && s.pts.length === 2);
    expect(vistos.length).toBeGreaterThan(2);
    // antes todo espelho saía grosso: agora há bem menos traços grossos de 2 pontos que espelhos finos
    expect(doMm(0.77).filter((s) => !s.closed && s.pts.length === 2).length).toBeLessThan(vistos.length);
  });
});
