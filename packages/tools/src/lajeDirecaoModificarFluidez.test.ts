import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeLevel,
  makeSlab,
  makeWall,
  type Element,
  type Project,
  type Slab,
} from '@hestia/model';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

const RECT = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }];

function cenarioGrande(n = 400): ProjectStore {
  const base = createEmptyProject('laje-direcao-fluidez');
  base.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 })];
  base.slabTypes.ls_mac12 = {
    ...base.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
    ],
  };
  const elements: Record<string, Element> = {};
  for (let i = 0; i < n; i++) {
    const x = (i % 20) * 4;
    const y = Math.floor(i / 20) * 3;
    const boundary = RECT.map((q) => ({ x: q.x + x, y: q.y + y }));
    elements[`s${i}`] = {
      ...makeSlab({
        id: `s${i}`,
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary,
        marca: `L${i + 1}`,
        ...(i === 0 ? { direcaoArmadura: { modo: 'borda' as const, borda: 0 } } : {}),
      }),
      order: i + 1,
    } as Slab;
  }
  elements.wAlt = { ...makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 5 }, b: { x: 90, y: 5 } }), order: 401 };
  return new ProjectStore({ ...base, elements } as Project);
}

function slabs(p: Project): Slab[] {
  return Object.values(p.elements).filter(isSlab);
}

function lerTodas(p: Project): Map<string, unknown> {
  return new Map(slabs(p).map((s) => [s.id, gerarArmaduraEstrutural(p, s)]));
}

describe('fluidez da direção da armadura da laje em projeto grande (400 lajes)', () => {
  it('selecionar, ativar/desativar e mover o cursor não recalculam armadura; mover, inserir e cada ferramenta do Modificar recalcula só o alvo', () => {
    const store = cenarioGrande();
    const ctx = makeEnv(store);
    // Aquece a geração de todas as armaduras (400) fora da medição.
    const armadurasIniciais = lerTodas(store.project);
    expect(armadurasIniciais.size).toBe(400);

    const select = tool('select', ctx.env);
    select.move(P(1, 0));
    select.move(P(15, 1));
    limparEstatisticasCacheArmadura();
    const tSel = performance.now();
    for (let k = 0; k < 12; k++) select.move(P(1.5 + (k % 3) * 0.01, 1));
    select.move(P(1, 0));
    select.down?.(P(1, 0));
    select.up?.(P(1, 0));
    expect(ctx.sel()).toContain('s0');
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = createTool(id, ctx.env);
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
      const outrosRecalculados = [...armazemDepois.entries()].filter(([id, v]) => id !== 's0' && armazemAntes.has(id) && armazemAntes.get(id) !== v).length;
      calculos.push([nome, stats.calculos, outrosRecalculados]);
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(elementosAntes[id]);
      for (const [id, v] of armazemAntes) {
        if (id === 's0') continue;
        expect(armazemDepois.get(id), `${nome}: armadura de ${id}`).toBe(v);
      }
      const novos = Object.keys(depois.elements).filter((id) => !(id in elementosAntes));
      return { novos, s0Mudou: depois.elements.s0 !== elementosAntes.s0, recalculados: outrosRecalculados };
    };

    // Mover: desloca a laje alvo e recalcula só a armadura dela.
    ctx.env.setSelection(['s0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1.5, 1);
      clickAt(t, 2.5, 1.5);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(r.recalculados).toBe(0);
    const aposMover = store.project.elements.s0;
    store.undo();
    expect(store.project.elements.s0).not.toBe(aposMover);

    // Copiar: cria uma cópia com a direção preservada e só ela é calculada.
    ctx.env.setSelection(['s0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1.5, 1);
      clickAt(t, 6.5, 1);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements[r.novos[0]!] as Slab).direcaoArmadura).toMatchObject({ modo: 'borda', borda: 0 });
    store.undo();

    // Girar 90°: a borda acompanha a rotação (direção resultante 90°) e só o alvo recalcula.
    ctx.env.setSelection(['s0']);
    r = medir('girar', () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements.s0 as Slab).direcaoArmadura?.modo).toBe('borda');
    store.undo();

    // Espelhar: mantém o vínculo de borda (reindexada) e recalcula só o alvo.
    ctx.env.setSelection(['s0']);
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements.s0 as Slab).direcaoArmadura?.modo).toBe('borda');
    store.undo();

    // Matriz linear de 3: duas cópias novas, com direção, e só elas recalculam.
    ctx.env.setSelection(['s0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => {
      const t = tool('array', ctx.env);
      clickAt(t, 1.5, 1);
      clickAt(t, 5.5, 1);
    });
    expect(r.novos).toHaveLength(2);
    expect(r.recalculados).toBe(0);
    for (const id of r.novos) expect((store.project.elements[id] as Slab).direcaoArmadura).toBeDefined();
    store.undo();

    // Alinhar ao eixo da parede: move só o alvo e sua direção continua no alvo.
    ctx.env.setSelection(['s0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 5);
      clickAt(t, 1, 0);
    });
    expect(r.s0Mudou).toBe(true);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements.s0 as Slab).boundary[0]!.y).toBeCloseTo(5, 6);
    store.undo();

    // Copiar/colar, colar alinhado e colar em níveis preservam a direção e calculam só as cópias.
    const clip = clipboardFrom(store.project, ['s0'])!;
    expect(clip.slabs).toHaveLength(1);
    expect(clip.slabs[0]!.direcaoArmadura).toEqual({ modo: 'borda', borda: 0 });
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(8, 8));
      t.click(P(8, 8));
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements[r.novos[0]!] as Slab).direcaoArmadura).toMatchObject({ modo: 'borda', borda: 0 });
    store.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(store.project, clip, 'lv_0')!;
      expect(alinhado.slabIds).toHaveLength(1);
      store.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements[r.novos[0]!] as Slab).direcaoArmadura).toMatchObject({ modo: 'borda', borda: 0 });
    store.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      expect(multi.byLevel.lv_1?.slabs).toHaveLength(1);
      store.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(r.recalculados).toBe(0);
    expect((store.project.elements[r.novos[0]!] as Slab).direcaoArmadura).toMatchObject({ modo: 'borda', borda: 0 });
    store.undo();

    // Apagar: nenhuma armadura precisa ser recalculada e as outras 399 continuam idênticas.
    r = medir('apagar', () => store.exec({ type: 'deleteElements', ids: ['s0'] }));
    expect(r.novos).toEqual([]);
    expect(store.project.elements.s0).toBeUndefined();
    store.undo();
    expect(isSlab(store.project.elements.s0)).toBe(true);

    // Desfazer/refazer do movimento não recalcula os outros.
    ctx.env.setSelection(['s0']);
    const tMove = tool('move', ctx.env);
    clickAt(tMove, 1.5, 1);
    clickAt(tMove, 3.5, 2);
    limparEstatisticasCacheArmadura();
    store.undo();
    store.redo();
    lerTodas(store.project);
    const statsUndo = estatisticasCacheArmadura();
    expect(statsUndo.calculos).toBeLessThanOrEqual(1);
    store.undo();

    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    for (const [nome, n, outros] of calculos) {
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
      expect(n, `${nome}: cálculos demais`).toBeLessThanOrEqual(3);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] laje-direcao 400 lajes: seleção/ferramentas ${msSel.toFixed(1)} ms, cálculos ${statsSel.calculos}`);
    console.log(`[fluidez] laje-direcao por ferramenta (ms | cálculos | outros): ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)}ms/${calculos.find((c) => c[0] === n)![1]}/${calculos.find((c) => c[0] === n)![2]}`).join(', ')}`);
    console.log(`[fluidez] laje-direcao desfazer/refazer: cálculos ${statsUndo.calculos}`);
  }, 60_000);
});
