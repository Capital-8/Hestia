import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  atribuicoesDeMarcasEstruturais,
  createEmptyProject,
  isPile,
  makeLevel,
  makePile,
  type Pile,
} from '@hestia/model';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { makeEnv, P, clickAt, tool } from './testEnv.ts';
import { pileFeatures } from './alignFeatures.ts';
import { solveAlign } from './alignSolve.ts';
import { applyAlign } from './alignApply.ts';
import { gripHoldAt, ringHandlePreview } from './selectGrips.ts';
import { selectedMovables } from './edit.ts';
import { pickPileAt, pileIdsInBox } from './structuralPick.ts';
import { comandosMoverNoCorte, moveisDoCorte } from './sectionMoverElementos.ts';

const pilha = (p: ReturnType<typeof createEmptyProject>, id = 'pe1', x = 1, y = 2): ProjectStore => {
  const s = new ProjectStore(p);
  s.exec({ type: 'addPile', pile: makePile({ id, typeId: 'pt_conc_30', levelId: 'lv_0', at: { x, y }, length: 4, marca: 'E1' }) });
  return s;
};

describe('item 6: ferramenta Estaca e elemento estaca isolada', () => {
  it('a ferramenta insere a estaca no clique com o tipo e comprimento certos', () => {
    const ctx = makeEnv();
    ctx.options.pileTypeId = 'pt_conc_30';
    ctx.options.pileLengthM = 5;
    const t = tool('pile', ctx.env);
    t.move(P(2, 3));
    expect(t.preview().length).toBeGreaterThan(0);
    clickAt(t, 2, 3);
    const piles = Object.values(ctx.store.project.elements).filter(isPile) as Pile[];
    expect(piles).toHaveLength(1);
    expect(piles[0]).toMatchObject({ kind: 'pile', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 2, y: 3 }, length: 5 });
    ctx.store.undo();
    expect(Object.values(ctx.store.project.elements).filter(isPile)).toHaveLength(0);
  });

  it('numera a marca estrutural da estaca como E1/E2 e aceita armadura própria', () => {
    const s = pilha(createEmptyProject());
    s.exec({ type: 'addPile', pile: makePile({ id: 'pe2', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 3, y: 2 } }) });
    const attr = atribuicoesDeMarcasEstruturais(s.project, { tipos: ['pile'] });
    expect(attr).toEqual([{ id: 'pe2', marca: 'E2' }]);
    s.exec({ type: 'setMarcasEstruturais', assignments: attr });
    expect((s.project.elements.pe2 as Pile).marca).toBe('E2');
  });

  it('seleciona por clique e janela, mostra alças e entra no Mover/Copiar/Alinhar', () => {
    const ctx = makeEnv(pilha(createEmptyProject()));
    const s = ctx.store;
    expect(pickPileAt(s.project, 'lv_0', { x: 1, y: 2 }, 0.01)).toBe('pe1');
    expect(pileIdsInBox(s.project, 'lv_0', { x: 0, y: 1 }, { x: 2, y: 3 })).toEqual(['pe1']);
    expect(selectedMovables(s.project, ['pe1'])).toEqual(['pe1']);
    expect(moveisDoCorte(s.project, ['pe1'])).toEqual(['pe1']);
    expect(ringHandlePreview(s.project, ['pe1'], null).some((it) => it.kind === 'point')).toBe(true);

    ctx.env.setSelection(['pe1']);
    const hold = gripHoldAt(ctx.env, { x: 1, y: 2 });
    expect(hold).not.toBeNull();
    hold!.drag(P(1.5, 2.5), () => ({ x: 1.5, y: 2.5 }));
    hold!.release(P(1.5, 2.5), () => {});
    expect((s.project.elements.pe1 as Pile).at).toEqual({ x: 1.5, y: 2.5 });
  });

  it('mover, copiar, girar, espelhar, matriz, alinhar, excluir, colar e colar em níveis funcionam na estaca', () => {
    const ctx = makeEnv(pilha(createEmptyProject()));
    const s = ctx.store;
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
    ctx.env.setSelection(['pe1']);

    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 2);
    clickAt(mover, 2, 3);
    expect((s.project.elements.pe1 as Pile).at).toEqual({ x: 2, y: 3 });
    s.undo();
    expect((s.project.elements.pe1 as Pile).at).toEqual({ x: 1, y: 2 });

    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    clickAt(girar, 1, 0);
    expect(girar.type?.('90')).toBe(true);
    expect((s.project.elements.pe1 as Pile).rotation).toBeCloseTo(Math.PI / 2, 6);
    s.undo();
    expect((s.project.elements.pe1 as Pile).rotation).toBeCloseTo(0, 6);

    const espelhar = tool('mirror', ctx.env);
    clickAt(espelhar, 0, 0);
    clickAt(espelhar, 0, 1);
    expect((s.project.elements.pe1 as Pile).at.x).toBeCloseTo(-1, 6);
    expect((s.project.elements.pe1 as Pile).at.y).toBeCloseTo(2, 6);
    s.undo();
    expect((s.project.elements.pe1 as Pile).at).toEqual({ x: 1, y: 2 });

    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    const matriz = tool('array', ctx.env);
    clickAt(matriz, 1, 2);
    clickAt(matriz, 3, 2);
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(3);
    s.undo();
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(1);

    const copiar = tool('copy', ctx.env);
    clickAt(copiar, 1, 2);
    clickAt(copiar, 4, 2);
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(2);
    s.undo();
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(1);

    const clip = clipboardFrom(s.project, ['pe1'])!;
    expect(copyableIds(s.project, ['pe1'])).toEqual(['pe1']);
    expect(clip.piles).toHaveLength(1);
    setPasteClip(clip);
    const colar = tool('paste', ctx.env);
    colar.move(P(5, 6));
    colar.click(P(5, 6));
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(2);
    s.undo();
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(1);

    const alinhado = pasteAlignedCommand(s.project, clip, 'lv_0')!;
    expect(alinhado.pileIds).toHaveLength(1);
    s.exec(alinhado.command);
    expect(Object.values(s.project.elements).filter(isPile)).toHaveLength(2);
    s.undo();
    const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
    s.exec(multi.command);
    expect(Object.values(s.project.elements).filter((e) => isPile(e) && e.levelId === 'lv_1')).toHaveLength(1);
    s.undo();

    // Alinhar: feição de eixo da estaca contra reta y=4.
    const feat = pileFeatures(s.project, 'lv_0', { x: 1, y: 2 }, 0.01).find((f) => f.key === 'pe1:eixo:1')!;
    expect(feat).toBeDefined();
    const sol = solveAlign({ p: { x: 0, y: 4 }, d: { x: 1, y: 0 } }, feat, s.project);
    expect(sol.kind).toBe('transladar');
    if (sol.kind === 'transladar') {
      expect(sol.target).toBe('estaca');
      expect(applyAlign(ctx.env, sol)).toBe(true);
      expect((s.project.elements.pe1 as Pile).at.y).toBeCloseTo(4, 6);
    }
    s.undo();
    expect((s.project.elements.pe1 as Pile).at.y).toBeCloseTo(2, 6);

    // Mover no corte altera X e topOffset.
    const cmds = comandosMoverNoCorte(s.project, ['pe1'], { x: 1, y: 0 }, 1.5, 0.25);
    for (const c of cmds.commands) s.exec(c);
    expect((s.project.elements.pe1 as Pile).at.x).toBeCloseTo(2.5, 6);
    expect((s.project.elements.pe1 as Pile).topOffset).toBeCloseTo(0.25, 6);

    s.exec({ type: 'deleteElements', ids: ['pe1'] });
    expect(s.project.elements.pe1).toBeUndefined();
    s.undo();
    expect(isPile(s.project.elements.pe1)).toBe(true);
  });

  it('a estaca também é selecionada e movida pelo SelectTool com arrasto', () => {
    const ctx = makeEnv(pilha(createEmptyProject()));
    const select = tool('select', ctx.env);
    const at = P(1, 2);
    select.move(at);
    select.down?.(at);
    select.up?.(at);
    expect(ctx.sel()).toContain('pe1');
    const from = P(1, 2);
    const to = P(2, 2);
    select.move(from);
    select.down?.(from);
    select.drag?.(to);
    select.up?.(to);
    expect((ctx.store.project.elements.pe1 as Pile).at).toEqual({ x: 2, y: 2 });
  });
});
