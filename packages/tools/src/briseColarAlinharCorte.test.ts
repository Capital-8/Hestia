import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import {
  DEFAULT_TIPO_BRISE_ID,
  ProjectStore,
  createEmptyProject,
  isBrise,
  makeBrise,
  makeWall,
  type Brise,
  type Id,
  type Project,
} from '@hestia/model';
import { alignFeaturesAt } from './alignFeatures.ts';
import { solveAlign } from './alignSolve.ts';
import { applyAlign } from './alignApply.ts';
import { clipboardFrom, copyableIds } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { PasteTool, setPasteClip } from './pasteTool.ts';
import { pickSectionHeightGrip, sectionHeightCommand, sectionHeightGrips } from './sectionHeightGrips.ts';
import type { InferContext } from './infer.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import type { SectionToolContext } from './types.ts';

const brisesOf = (p: Pick<Project, 'elements'>): Brise[] => Object.values(p.elements).filter(isBrise);

describe('Brise: colar, alinhar e editar por alças em corte/elevação', () => {
  it('copiar e colar (no mesmo nível via PasteTool e entre níveis via pasteAlignedToLevelsCommand)', () => {
    const ctx = makeEnv();
    ctx.store.exec({
      type: 'addBrise',
      brise: makeBrise({
        id: 'br1',
        levelId: 'lv_0',
        typeId: DEFAULT_TIPO_BRISE_ID,
        a: { x: 0, y: 0 },
        b: { x: 4, y: 0 },
        cotaBase: 0.2,
        altura: 2.4,
      }),
    });
    expect(copyableIds(ctx.store.project, ['br1'])).toEqual(['br1']);
    const clip = clipboardFrom(ctx.store.project, ['br1']);
    expect(clip).not.toBeNull();
    expect(clip!.brises).toHaveLength(1);

    setPasteClip(clip);
    const paste = tool('paste', ctx.env) as PasteTool;
    paste.move(P(2, 5));
    expect(paste.preview().length).toBeGreaterThan(0);
    paste.click(P(2, 5));
    const colados = brisesOf(ctx.store.project).filter((b) => b.id !== 'br1');
    expect(colados).toHaveLength(1);
    expect(colados[0]!.levelId).toBe('lv_0');
    expect(colados[0]!.a.x).toBeCloseTo(0, 5);
    expect(colados[0]!.b.x).toBeCloseTo(4, 5);
    expect(colados[0]!.a.y).toBeCloseTo(colados[0]!.b.y, 6);
    expect(colados[0]!.a.y).toBeGreaterThan(4.5);
    expect(colados[0]!.cotaBase).toBeCloseTo(0.2, 6);
    expect(colados[0]!.altura).toBeCloseTo(2.4, 6);

    ctx.store.undo();
    expect(brisesOf(ctx.store.project)).toHaveLength(1);

    const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip!, ['lv_1']);
    expect(multi).not.toBeNull();
    expect(multi!.byLevel.lv_1!.brises).toHaveLength(1);
    ctx.store.exec(multi!.command);
    const noLv1 = brisesOf(ctx.store.project).filter((b) => b.levelId === 'lv_1');
    expect(noLv1).toHaveLength(1);
    expect(noLv1[0]!.a).toEqual({ x: 0, y: 0 });
    expect(noLv1[0]!.b).toEqual({ x: 4, y: 0 });
  });

  it('alinhar em planta translada o brise até a linha de referência em um passo de desfazer', () => {
    const ctx = makeEnv();
    ctx.store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 6, y: 3 }, locationLine: 'wallCenter' }),
    });
    ctx.store.exec({
      type: 'addBrise',
      brise: makeBrise({
        id: 'br1',
        levelId: 'lv_0',
        typeId: DEFAULT_TIPO_BRISE_ID,
        a: { x: 0, y: 0 },
        b: { x: 4, y: 0 },
      }),
    });

    const refCandidates = alignFeaturesAt({ project: ctx.store.project, levelId: 'lv_0', at: P(2, 3).raw, metersPerPixel: 0.01, prefer: 'eixos' });
    const wallCenter = refCandidates.find((f) => f.ownerId === 'w1' && f.kind === 'eixoParede');
    expect(wallCenter).toBeDefined();

    const briseCandidates = alignFeaturesAt({ project: ctx.store.project, levelId: 'lv_0', at: P(2, 0).raw, metersPerPixel: 0.01 });
    const briseAxis = briseCandidates.find((f) => f.ownerId === 'br1' && f.kind === 'caminhoBrise');
    expect(briseAxis).toBeDefined();

    const sol = solveAlign(wallCenter!.line, briseAxis!, ctx.store.project);
    expect(sol.kind).toBe('transladar');
    if (sol.kind !== 'transladar') throw new Error('solução inesperada');
    expect(sol.target).toBe('brise');
    expect(sol.d.y).toBeCloseTo(3, 6);

    ctx.store.transaction('Alinhar brise', () => {
      expect(applyAlign(ctx.env, sol)).toBe(true);
    });
    const moved = ctx.store.project.elements.br1 as Brise;
    expect(moved.a.y).toBeCloseTo(3, 6);
    expect(moved.b.y).toBeCloseTo(3, 6);

    ctx.store.undo();
    expect((ctx.store.project.elements.br1 as Brise).a.y).toBeCloseTo(0, 6);
  });

  it('editar por alças no corte/elevação altera topo e base (altura e cotaBase) e alinha no corte', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({
      type: 'addWall',
      wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 6, y: 0 }, b: { x: 8, y: 0 }, height: 3 }),
    });
    store.exec({
      type: 'addBrise',
      brise: makeBrise({
        id: 'br1',
        levelId: 'lv_0',
        typeId: DEFAULT_TIPO_BRISE_ID,
        a: { x: 0, y: 0 },
        b: { x: 4, y: 0 },
        cotaBase: 0.3,
        altura: 2.2,
        afastamento: 0,
      }),
    });
    const view = { id: 'sec1', name: 'Elevação', kind: 'section' as const, a: { x: -1, y: 0 }, b: { x: 9, y: 0 }, depth: 2 };
    store.exec({ type: 'addView', view });
    const secResult = computeSection(store.project, view);

    // 1. Alças de altura do brise (topo = 2.5 m, base = 0.3 m)
    const grips = sectionHeightGrips(store.project, secResult, ['br1']);
    expect(grips.map((g) => g.kind)).toEqual(['base', 'top']);
    const baseGrip = grips.find((g) => g.kind === 'base')!;
    const topGrip = grips.find((g) => g.kind === 'top')!;
    expect(baseGrip.z).toBeCloseTo(0.3, 6);
    expect(topGrip.z).toBeCloseTo(2.5, 6);
    expect(pickSectionHeightGrip(grips, topGrip.at, 0.1)?.kind).toBe('top');

    const resTop = sectionHeightCommand(store.project, topGrip, 3.0);
    expect(resTop.reason).toBe('ok');
    expect(resTop.command).not.toBeNull();
    store.exec(resTop.command!);
    expect((store.project.elements.br1 as Brise).altura).toBeCloseTo(2.7, 6);

    const resBase = sectionHeightCommand(store.project, baseGrip, 0.6);
    expect(resBase.reason).toBe('ok');
    expect(resBase.command).not.toBeNull();
    store.exec(resBase.command!);
    const afterBase = store.project.elements.br1 as Brise;
    expect(afterBase.cotaBase).toBeCloseTo(0.6, 6);
    expect(afterBase.altura).toBeCloseTo(2.4, 6);

    // 2. Alinhar no corte move o brise horizontalmente até a parede w1
    const updatedResult = computeSection(store.project, view);
    const ctx = makeEnv(store);
    const sectionCtx = {
      id: 'sec1' as Id,
      result: () => updatedResult,
      annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] }),
      setAnnotations: () => {},
      inferContext: (extra: Partial<InferContext> = {}) => ({
        project: ctx.store.project,
        levelId: 'lv_0',
        mpp: ctx.env.metersPerPixel(),
        gridStep: ctx.env.gridStep(),
        section: true,
        noGrid: true,
        extraPoints: [],
        extraSegments: [],
        ...extra,
      }),
    } as unknown as SectionToolContext;
    ctx.env.section = () => sectionCtx;
    ctx.env.metersPerPixel = () => 0.01;
    const align = tool('align', ctx.env);

    // Clique 1: borda esquerda da parede w1 (t = 7 no referencial de `view`, pois a.x = -1 -> w1.a.x = 6 está em t = 7)
    clickAt(align, 7, 1.5);
    // A última ripa de `br1` (L = 4 m, ripa 5 cm + folga 5 cm -> margem 2,5 cm) termina em x = 3,975 (t = 4,975).
    clickAt(align, 4.975, 1.5);

    const aligned = ctx.store.project.elements.br1 as Brise;
    expect(aligned.a.x).toBeCloseTo(2.025, 5);
    expect(aligned.b.x).toBeCloseTo(6.025, 5);
  });
});
