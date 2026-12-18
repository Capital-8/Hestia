import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  makeLevel,
  makeRamp,
  makeRoom,
  makeStair,
  makeWall,
  type Ramp,
  type Room,
  type Stair,
  type StairCurve,
  type StairRun,
  type Wall,
} from '@hestia/model';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { selectedMovables } from './edit.ts';
import { alignFeaturesAt } from './alignFeatures.ts';
import { solveAlign } from './alignSolve.ts';
import { applyAlignMany } from './alignApply.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const v = (x: number, y: number): Vec2 => ({ x, y });
const ln = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: v(ax, ay), b: v(bx, by), sag: 0 });
const straight = (id = 'r1'): StairRun => ({
  id,
  kind: 'run',
  boundaryLeft: [ln(-0.5, 0.5, 5, 0.5)],
  boundaryRight: [ln(-0.5, -0.5, 5, -0.5)],
  risers: [ln(0, -1, 0, 1), ln(1, -1, 1, 1), ln(2, -1, 2, 1)],
  path: [],
});

function cena() {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }) });
  const sala = { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: v(10, 10) }), pisoAntiderrapante: 'Classe 2' };
  const esc = { ...makeStair({ id: 'esc', typeId: 'stt_monolitica', levelId: 'lv_0', components: [straight('sr')] }), pisoAntiderrapante: 'Classe 3' };
  const ram = { ...makeRamp({ id: 'ram', typeId: 'rmt_concreto_padrao', levelId: 'lv_0', components: [straight('rr')] }), pisoAntiderrapante: 'Classe 1' };
  ctx.store.exec({ type: 'addRoom', room: sala });
  ctx.store.exec({ type: 'addStair', stair: esc });
  ctx.store.exec({ type: 'addRamp', ramp: ram });
  const anel = [v(8, 8), v(12, 8), v(12, 12), v(8, 12)];
  anel.forEach((a, i) => ctx.store.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % anel.length]! }) }));
  return ctx;
}

const elOf = (ctx: ReturnType<typeof makeEnv>, id: string) => ctx.store.project.elements[id] as Room | Ramp | Stair;
const ids = ['sala', 'esc', 'ram'] as const;

describe('menu Modificar nos elementos com piso antiderrapante', () => {
  it('mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar preservam a marcação', () => {
    const ctx = cena();
    expect(selectedMovables(ctx.store.project, [...ids])).toEqual(expect.arrayContaining([...ids]));

    // Mover
    const antes = ctx.store.project;
    ctx.env.setSelection([...ids]);
    const mover = tool('move', ctx.env);
    clickAt(mover, 20, 20);
    clickAt(mover, 21, 21);
    expect((elOf(ctx, 'sala') as Room).point).toEqual(v(11, 11));
    expect((elOf(ctx, 'esc') as Stair).pisoAntiderrapante).toBe('Classe 3');
    expect((elOf(ctx, 'ram') as Ramp).pisoAntiderrapante).toBe('Classe 1');
    ctx.store.undo();
    expect(ctx.store.project).toEqual(antes);

    // Girar
    ctx.env.setSelection([...ids]);
    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    expect(girar.type('90')).toBe(true);
    expect((elOf(ctx, 'sala') as Room).pisoAntiderrapante).toBe('Classe 2');
    expect((elOf(ctx, 'esc') as Stair).pisoAntiderrapante).toBe('Classe 3');
    expect((elOf(ctx, 'ram') as Ramp).pisoAntiderrapante).toBe('Classe 1');
    ctx.store.undo();

    // Espelhar
    ctx.env.setSelection([...ids]);
    const espelhar = tool('mirror', ctx.env);
    clickAt(espelhar, 0, -1);
    clickAt(espelhar, 0, 1);
    expect((elOf(ctx, 'sala') as Room).pisoAntiderrapante).toBe('Classe 2');
    expect((elOf(ctx, 'esc') as Stair).pisoAntiderrapante).toBe('Classe 3');
    expect((elOf(ctx, 'ram') as Ramp).pisoAntiderrapante).toBe('Classe 1');
    ctx.store.undo();

    // Matriz
    ctx.options.arrayCount = 3;
    ctx.env.setSelection([...ids]);
    const matriz = tool('array', ctx.env);
    clickAt(matriz, 0, 0);
    clickAt(matriz, 4, 0);
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'room')).toHaveLength(3);
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'stair')).toHaveLength(3);
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'ramp')).toHaveLength(3);
    for (const e of Object.values(ctx.store.project.elements)) {
      if (e.kind === 'room' || e.kind === 'stair' || e.kind === 'ramp') expect(e.pisoAntiderrapante).toBeTruthy();
    }
    ctx.store.undo();
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'room')).toHaveLength(1);

    // Copiar / colar no mesmo nível
    const clip = clipboardFrom(ctx.store.project, [...ids])!;
    expect(copyableIds(ctx.store.project, [...ids])).toEqual(expect.arrayContaining([...ids]));
    expect(clip.rooms).toHaveLength(1);
    expect(clip.stairs).toHaveLength(1);
    expect(clip.ramps).toHaveLength(1);
    const colado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
    ctx.store.exec(colado.command);
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'room')).toHaveLength(2);
    for (const e of Object.values(ctx.store.project.elements)) {
      if (e.kind === 'room' || e.kind === 'stair' || e.kind === 'ramp') expect(e.pisoAntiderrapante).toBeTruthy();
    }
    ctx.store.undo();

    setPasteClip(clip);
    const paste = tool('paste', ctx.env);
    paste.move(P(20, 20));
    expect(paste.preview().length).toBeGreaterThan(0);
    paste.click(P(20, 20));
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'room')).toHaveLength(2);
    ctx.store.undo();

    // Colar em outro nível
    const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
    ctx.store.exec(multi.command);
    for (const e of Object.values(ctx.store.project.elements)) {
      if (e.kind === 'room' || e.kind === 'stair' || e.kind === 'ramp') expect(e.pisoAntiderrapante).toBeTruthy();
    }
    expect(Object.values(ctx.store.project.elements).filter((e) => e.kind === 'room' && e.levelId === 'lv_1')).toHaveLength(1);
    ctx.store.undo();

    // Alinhar a aresta da escada: só ela translada e mantém a marcação
    const feat = alignFeaturesAt({ project: ctx.store.project, levelId: 'lv_0', at: v(2, 0.5), metersPerPixel: 0.01 }).find((f) => f.kind === 'arestaEscada' && f.ownerId === 'esc')!;
    const sol = solveAlign({ p: v(0, 2), d: v(1, 0) }, feat, ctx.store.project);
    expect(applyAlignMany(ctx.env, [sol], 'Alinhar').applied).toBe(1);
    expect((elOf(ctx, 'esc') as Stair).pisoAntiderrapante).toBe('Classe 3');
    ctx.store.undo();

    // Apagar e desfazer
    ctx.store.exec({ type: 'deleteElements', ids: [...ids] });
    expect(ctx.store.project.elements.sala).toBeUndefined();
    ctx.store.undo();
    expect((elOf(ctx, 'sala') as Room).pisoAntiderrapante).toBe('Classe 2');
  });

  it('cenário grande (150 ambientes marcados): mover um não altera os outros e o teto de tempo é folgado', () => {
    const p = createEmptyProject('grade');
    const cols = 16;
    const largura = cols * 10;
    const altura = 100;
    const anel = [v(0, 0), v(largura, 0), v(largura, altura), v(0, altura)];
    anel.forEach((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i } as Wall;
    });
    p.levels[0]!.roomSeparators = [
      ...Array.from({ length: cols - 1 }, (_, i) => ({ id: `sv${i}`, a: v((i + 1) * 10, 0), b: v((i + 1) * 10, altura) })),
      ...Array.from({ length: 9 }, (_, i) => ({ id: `sh${i}`, a: v(0, (i + 1) * 10), b: v(largura, (i + 1) * 10) })),
    ];
    for (let i = 0; i < 150; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      p.elements[`r${i}`] = {
        ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: v(col * 10 + 5, row * 10 + 5) }),
        order: 100 + i,
        pisoAntiderrapante: 'Classe 2',
      } as Room;
    }
    const ctx = makeEnv(new ProjectStore(p));
    const antes = Array.from({ length: 150 }, (_, i) => structuredClone(ctx.store.project.elements[`r${i}`]));
    ctx.env.setSelection(['r0']);
    const inicio = performance.now();
    const m = tool('move', ctx.env);
    clickAt(m, 5, 5);
    for (let k = 1; k <= 30; k++) {
      m.move?.(P(5 + k * 0.01, 5));
      m.preview();
    }
    clickAt(m, 5.4, 5);
    expect(performance.now() - inicio).toBeLessThan(5000);
    expect((ctx.store.project.elements.r0 as Room).point.x).toBeCloseTo(5.4, 6);
    for (let i = 1; i < 150; i++) expect(ctx.store.project.elements[`r${i}`]).toEqual(antes[i]);
    ctx.store.undo();
    for (let i = 0; i < 150; i++) expect(ctx.store.project.elements[`r${i}`]).toEqual(antes[i]);
  }, 60_000);
});
