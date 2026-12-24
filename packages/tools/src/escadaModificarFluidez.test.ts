import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  defaultStairTypeId,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  isStair,
  limparEstatisticasCacheArmadura,
  makeLevel,
  makeStair,
  makeWall,
  type Element,
  type Project,
  type Stair,
  type StairCurve,
  type StairRun,
} from '@hestia/model';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const v = (x: number, y: number) => ({ x, y });
const ln = (a: { x: number; y: number }, b: { x: number; y: number }): StairCurve => ({ a, b, sag: 0 });

/** Escada reta de 4,00 x 1,20 m com 12 degraus, centrada em (x, y). */
function escadaEm(id: string, x: number, y: number): StairRun {
  const y0 = y + 0.6;
  const y1 = y - 0.6;
  return {
    id: `${id}-r`,
    kind: 'run',
    boundaryLeft: [ln(v(x, y0), v(x + 4, y0))],
    boundaryRight: [ln(v(x, y1), v(x + 4, y1))],
    risers: Array.from({ length: 12 }, (_, i) => ln(v(x + (4 * i) / 11, y0), v(x + (4 * i) / 11, y1))),
    path: [],
  };
}

/** 200 escadas com armadura (malha inferior x e y), mais uma parede de referência para o Alinhar. */
function cenarioGrande(n = 200): { store: ProjectStore; ids: string[] } {
  const p = createEmptyProject('fluidez-escada-200');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 })];
  p.stairTypes[defaultStairTypeId] = {
    ...p.stairTypes[defaultStairTypeId]!,
    structuralDepth: 0.2,
    landingThickness: 0.2,
  } as never;
  const els: Record<string, Element> = {};
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `s${i}`;
    ids.push(id);
    const x = (i % 10) * 20;
    const y = Math.floor(i / 10) * 20;
    els[id] = {
      ...makeStair({ id, typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [escadaEm(id, x, y)], mark: `ES${i + 1}` }),
      order: i + 1,
    } as Element;
  }
  els.wAlt = { ...makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: v(-1, 5), b: v(400, 5) }), order: n + 1 };
  p.elements = els;
  return { store: new ProjectStore(p), ids };
}

const escadas = (p: Project): Stair[] => Object.values(p.elements).filter(isStair);
function lerTodas(p: Project): Map<string, unknown> {
  return new Map(escadas(p).map((s) => [s.id, gerarArmaduraEstrutural(p, s)]));
}

describe('fluidez do Modificar escada em cenário grande (200 escadas)', () => {
  it('selecionar, passar o mouse, ativar/desativar ferramentas e inserir não recalcula armadura; cada ferramenta do Modificar recalcula só o alvo', () => {
    const { store, ids } = cenarioGrande();
    const ctx = makeEnv(store);
    const tWarm = performance.now();
    const iniciais = lerTodas(store.project);
    const msWarm = performance.now() - tWarm;
    expect(iniciais.size).toBe(200);

    // Selecionar / hover / ativar e desativar cada ferramenta não recalcula nenhuma armadura.
    const select = tool('select', ctx.env);
    select.move(P(2, 0));
    select.move(P(3, 0.2));
    limparEstatisticasCacheArmadura();
    const tSel = performance.now();
    for (let k = 0; k < 15; k++) select.move(P(2 + (k % 5) * 0.01, 0));
    select.move(P(2, 0));
    select.down?.(P(2, 0));
    select.up?.(P(2, 0));
    expect(ctx.sel()).toContain('s0');
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    const msSel = performance.now() - tSel;
    const statsSel = estatisticasCacheArmadura();
    expect(statsSel.calculos).toBe(0);
    expect(msSel).toBeLessThan(4000);

    const tempos: Array<[string, number]> = [];
    const calculos: Array<[string, number, number]> = [];
    const idsAntes = Object.keys(store.project.elements).filter((id) => id !== 's0');
    const medir = (nome: string, f: () => void): { novos: string[]; s0Mudou: boolean; recalculados: number } => {
      const antes = store.project;
      const elementosAntes = antes.elements;
      const armazemAntes = lerTodas(antes);
      limparEstatisticasCacheArmadura();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = store.project;
      const armazemDepois = lerTodas(depois);
      const stats = estatisticasCacheArmadura();
      const outrosRecalculados = [...armazemDepois.entries()].filter(
        ([id, valor]) => id !== 's0' && armazemAntes.has(id) && armazemAntes.get(id) !== valor,
      ).length;
      calculos.push([nome, stats.calculos, outrosRecalculados]);
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(elementosAntes[id]);
      for (const [id, valor] of armazemAntes) {
        if (id === 's0') continue;
        expect(armazemDepois.get(id), `${nome}: armadura de ${id}`).toBe(valor);
      }
      const novos = Object.keys(depois.elements).filter((id) => !(id in elementosAntes));
      return { novos, s0Mudou: depois.elements.s0 !== elementosAntes.s0, recalculados: outrosRecalculados };
    };

    // Mover.
    ctx.env.setSelection(['s0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 2, 0);
      clickAt(t, 3, 1);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(r.recalculados).toBe(0);
    const aposMover = store.project.elements.s0;
    store.undo();
    expect(store.project.elements.s0).not.toBe(aposMover);

    // Copiar.
    ctx.env.setSelection(['s0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 2, 0);
      clickAt(t, 10, 0);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect(isStair(store.project.elements[r.novos[0]!])).toBe(true);
    store.undo();

    // Girar 90°.
    ctx.env.setSelection(['s0']);
    r = medir('girar', () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    store.undo();

    // Espelhar.
    ctx.env.setSelection(['s0']);
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    store.undo();

    // Matriz linear de 3.
    ctx.env.setSelection(['s0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => {
      const t = tool('array', ctx.env);
      clickAt(t, 2, 0);
      clickAt(t, 9, 0);
    });
    expect(r.novos).toHaveLength(2);
    expect(r.recalculados).toBe(0);
    for (const id of r.novos) expect(isStair(store.project.elements[id])).toBe(true);
    store.undo();

    // Alinhar à parede horizontal de referência (y = 5).
    ctx.env.setSelection(['s0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 5);
      clickAt(t, 1, 0.6);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements.s0 as Stair).components[0]!.kind).toBe('run');
    store.undo();

    // Copiar/colar, colar alinhado e colar em níveis.
    const clip = clipboardFrom(store.project, ['s0'])!;
    expect(clip.stairs).toHaveLength(1);
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(8, 8));
      t.click(P(8, 8));
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect(isStair(store.project.elements[r.novos[0]!])).toBe(true);
    store.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(store.project, clip, 'lv_0')!;
      expect(alinhado.stairIds).toHaveLength(1);
      store.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect(isStair(store.project.elements[r.novos[0]!])).toBe(true);
    store.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      expect(multi.byLevel.lv_1?.stairs).toHaveLength(1);
      store.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect(isStair(store.project.elements[r.novos[0]!])).toBe(true);
    store.undo();

    // Apagar não recalcula nenhuma armadura; desfazer restaura.
    r = medir('apagar', () => store.exec({ type: 'deleteElements', ids: ['s0'] }));
    expect(r.novos).toEqual([]);
    expect(store.project.elements.s0).toBeUndefined();
    store.undo();
    expect(isStair(store.project.elements.s0)).toBe(true);

    // Inserir uma escada nova não recalcula as antigas.
    const antesInserir = lerTodas(store.project);
    limparEstatisticasCacheArmadura();
    const tIns = performance.now();
    store.exec({
      type: 'addStair',
      stair: makeStair({ id: 's_novo', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [escadaEm('s_novo', 8, 8)], mark: 'ESN' }),
    });
    const depoisInserir = lerTodas(store.project);
    const msIns = performance.now() - tIns;
    for (const [id, valor] of antesInserir) expect(depoisInserir.get(id), `inserir: ${id}`).toBe(valor);
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    expect(msIns).toBeLessThan(4000);
    store.undo();

    // Desfazer/refazer do movimento não recalcula os outros.
    ctx.env.setSelection(['s0']);
    const tMove = tool('move', ctx.env);
    clickAt(tMove, 2, 0);
    clickAt(tMove, 3, 1);
    limparEstatisticasCacheArmadura();
    store.undo();
    store.redo();
    lerTodas(store.project);
    const statsUndo = estatisticasCacheArmadura();
    expect(statsUndo.calculos).toBeLessThanOrEqual(1);
    store.undo();

    expect(ids).toHaveLength(200);
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    for (const [nome, n, outros] of calculos) {
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
      expect(n, `${nome}: cálculos demais`).toBeLessThanOrEqual(3);
    }
    // units-ok: medidas de diagnóstico da fluidez (ms)
    console.log(`[fluidez] escada 200: geração inicial ${msWarm.toFixed(1)} ms; seleção/ferramentas ${msSel.toFixed(1)} ms; inserir ${msIns.toFixed(1)} ms; desfazer/refazer ${statsUndo.calculos} cálculo(s)`);
    console.log(`[fluidez] escada 200 por ferramenta (ms | cálculos | outros): ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)}ms/${calculos.find((c) => c[0] === n)![1]}/${calculos.find((c) => c[0] === n)![2]}`).join(', ')}`);
  }, 120_000);
});
