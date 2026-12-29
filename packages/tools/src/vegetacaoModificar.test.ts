import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject, makeEspalhamento, makeLevel, makePlanta, makeTrepadeira, makeWall, ProjectStore,
  type Espalhamento, type Planta, type Project, type Trepadeira, type Wall,
} from '@hestia/model';
import { estatisticasVegetacao, plantasDoProjeto, zerarEstatisticasVegetacao } from '@hestia/engine';
import { alignFeaturesAt } from './alignFeatures.ts';
import { applyAlignMany } from './alignApply.ts';
import { solveAlign } from './alignSolve.ts';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { selectedMovables } from './edit.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { pickVegetacaoAt, vegetacaoIdsInBox } from './vegetacaoPick.ts';
import { PincelTool } from './vegetacaoTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const mistura = [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }];
const espalhamento = (id = 'e1'): Espalhamento => makeEspalhamento({
  id, levelId: 'lv_0', forma: 'regiao',
  tracado: [{ x: 5, y: 5 }, { x: 8, y: 5 }, { x: 8, y: 8 }, { x: 5, y: 8 }],
  mistura, densidade: 0.2, distanciaMinima: 0.5, semente: 3,
}) as Espalhamento;

function cena(): { store: ProjectStore; env: ReturnType<typeof makeEnv>['env']; options: ReturnType<typeof makeEnv>['options'] } {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  ctx.store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'clusia', at: { x: 2, y: 4 }, altura: 2, copa: 2 }) });
  ctx.store.exec({ type: 'addEspalhamento', espalhamento: espalhamento() });
  ctx.store.exec({ type: 'addTrepadeira', trepadeira: makeTrepadeira({ id: 't1', levelId: 'lv_0', hostId: 'w1', especieId: 'clusia', face: 'a' }) });
  return ctx;
}

const plantas = (p: Project): Planta[] => Object.values(p.elements).filter((e): e is Planta => e.kind === 'planta');
const trepadeiras = (p: Project): Trepadeira[] => Object.values(p.elements).filter((e): e is Trepadeira => e.kind === 'trepadeira');
const paredes = (p: Project): Wall[] => Object.values(p.elements).filter((e): e is Wall => e.kind === 'wall');

afterEach(() => setPasteClip(null));
beforeEach(() => zerarEstatisticasVegetacao());

describe('menu Modificar: planta, espalhamento e trepadeira', () => {
  it('seleção: selectedMovables leva os três; trepadeira leva a parede hospedeira', () => {
    const { store } = cena();
    const ids = selectedMovables(store.project, ['p1', 'e1', 't1']);
    expect(ids).toContain('p1');
    expect(ids).toContain('e1');
    expect(ids).toContain('t1');
    expect(ids).toContain('w1');
    expect(ids.filter((id) => id === 'w1')).toHaveLength(1);
  });

  it('Mover: planta, espalhamento e trepadeira (com a parede) andam e um Ctrl+Z desfaz', () => {
    const { store, env } = cena();
    const antes = store.project;
    env.setSelection(['p1', 'e1', 't1']);
    const m = tool('move', env);
    clickAt(m, 20, 20);
    clickAt(m, 23, 21);
    const pl = plantas(store.project).find((x) => x.id === 'p1')!;
    expect(pl.at.x).toBeCloseTo(5, 6);
    expect(pl.at.y).toBeCloseTo(5, 6);
    const esp = store.project.elements.e1 as Espalhamento;
    expect(esp.tracado[0]).toEqual({ x: 8, y: 6 });
    expect((store.project.elements.w1 as Wall).a).toEqual({ x: 3, y: 1 });
    expect(store.project.elements.t1).toBeDefined();
    store.undo();
    expect(store.project).toEqual(antes);
  });

  it('Copiar/Colar no mesmo nível: planta, espalhamento e trepadeira (com parede remapeada) e um desfazer', () => {
    const { store, env } = cena();
    const clip = clipboardFrom(store.project, ['p1', 'e1', 't1'])!;
    expect(clip.plantas).toHaveLength(1);
    expect(clip.espalhamentos).toHaveLength(1);
    expect(clip.trepadeiras).toHaveLength(1);
    expect(clip.walls).toHaveLength(1);
    expect(copyableIds(store.project, ['p1', 'e1', 't1'])).toEqual(['p1', 'e1', 't1', 'w1']);

    const r = pasteAlignedCommand(store.project, clip, 'lv_0')!;
    expect(r.plantaIds).toHaveLength(1);
    expect(r.espalhamentoIds).toHaveLength(1);
    expect(r.trepadeiraIds).toHaveLength(1);
    store.exec(r.command);
    expect(plantas(store.project)).toHaveLength(2);
    expect(trepadeiras(store.project)).toHaveLength(2);
    const novaTrep = trepadeiras(store.project).find((t) => t.id !== 't1')!;
    const novaParede = paredes(store.project).find((w) => w.id !== 'w1')!;
    expect(novaTrep.hostId).toBe(novaParede.id);
    expect(novaTrep.id).not.toBe('t1');
    store.undo();

    // Pelo PasteTool com prévia e deslocamento do cursor.
    setPasteClip(clip);
    const paste = tool('paste', env);
    const move = P(20, 20);
    paste.move(move);
    expect(paste.preview().length).toBeGreaterThan(0);
    paste.click(move);
    expect(plantas(store.project)).toHaveLength(2);
    store.undo();
    expect(plantas(store.project)).toHaveLength(1);
  });

  it('Girar: planta gira a posição e o giro; espalhamento gira o traçado; trepadeira gira com a parede', () => {
    const { store, env } = cena();
    env.setSelection(['p1']);
    const r = tool('rotate', env);
    clickAt(r, 0, 0);
    expect(r.type('90')).toBe(true);
    const pl = plantas(store.project).find((x) => x.id === 'p1')!;
    expect(pl.at.x).toBeCloseTo(-4, 6);
    expect(pl.at.y).toBeCloseTo(2, 6);
    expect(pl.giro).toBeCloseTo(Math.PI / 2, 6);
    store.undo();

    env.setSelection(['e1']);
    const r2 = tool('rotate', env);
    clickAt(r2, 5, 5);
    expect(r2.type('90')).toBe(true);
    const esp = store.project.elements.e1 as Espalhamento;
    expect(esp.tracado[0]!.x).toBeCloseTo(5, 6);
    expect(esp.tracado[0]!.y).toBeCloseTo(5, 6);
    expect(esp.tracado[1]!.x).toBeCloseTo(5, 6);
    expect(esp.tracado[1]!.y).toBeCloseTo(8, 6);
    store.undo();

    env.setSelection(['t1']);
    const r3 = tool('rotate', env);
    clickAt(r3, 0, 0);
    expect(r3.type('90')).toBe(true);
    const w = store.project.elements.w1 as Wall;
    expect(w.b.x).toBeCloseTo(0, 6);
    expect(w.b.y).toBeCloseTo(6, 6);
    expect(store.project.elements.t1).toBeDefined();
    store.undo();
  });

  it('Espelhar: planta espelha a posição; espalhamento espelha o traçado; trepadeira troca de face com a parede', () => {
    const { store, env } = cena();
    env.setSelection(['p1']);
    const m = tool('mirror', env);
    clickAt(m, 0, -1);
    clickAt(m, 0, 1);
    const pl = plantas(store.project).find((x) => x.id === 'p1')!;
    expect(pl.at.x).toBeCloseTo(-2, 6);
    expect(pl.at.y).toBeCloseTo(4, 6);
    store.undo();

    env.setSelection(['e1']);
    const m2 = tool('mirror', env);
    clickAt(m2, 0, -5);
    clickAt(m2, 0, 5);
    const esp = store.project.elements.e1 as Espalhamento;
    expect(esp.tracado.map((q) => q.x).sort((a, b) => a - b)).toEqual([-8, -8, -5, -5]);
    store.undo();

    env.setSelection(['t1']);
    const m3 = tool('mirror', env);
    clickAt(m3, 0, -5);
    clickAt(m3, 0, 5);
    expect((store.project.elements.t1 as Trepadeira).face).toBe('b');
    const w = store.project.elements.w1 as Wall;
    expect(w.b.x).toBeCloseTo(-6, 6);
    store.undo();
  });

  it('Matriz linear: planta e espalhamento ganham cópias com ids novos; um desfazer remove todas', () => {
    const { store, env, options } = cena();
    options.arrayCount = 3;
    env.setSelection(['p1', 'e1']);
    const a = tool('array', env);
    clickAt(a, 20, 20);
    clickAt(a, 25, 20);
    expect(plantas(store.project)).toHaveLength(3);
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'espalhamento')).toHaveLength(3);
    expect(new Set(plantas(store.project).map((x) => x.id)).size).toBe(3);
    store.undo();
    expect(plantas(store.project)).toHaveLength(1);
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'espalhamento')).toHaveLength(1);
  });

  it('Alinhar: centro da planta encosta na reta; borda do espalhamento e eixo da trepadeira transladam', () => {
    const { store, env } = cena();
    const refPlanta = { p: { x: 7, y: 0 }, d: { x: 0, y: 1 } };
    const fPlanta = alignFeaturesAt({ project: store.project, levelId: 'lv_0', at: { x: 2, y: 4 }, metersPerPixel: 0.01 }).find((f) => f.kind === 'centroPlanta')!;
    const solP = solveAlign(refPlanta, fPlanta, store.project);
    expect(solP).toMatchObject({ kind: 'transladar', target: 'planta', id: 'p1' });
    expect(applyAlignMany(env, [solP], 'Alinhar').applied).toBe(1);
    expect((store.project.elements.p1 as Planta).at.x).toBeCloseTo(7, 6);
    store.undo();

    // Borda da região (y = 5) alinhada a y = 1: translada o espalhamento -4 em y.
    const refEsp = { p: { x: 0, y: 1 }, d: { x: 1, y: 0 } };
    const fEsp = alignFeaturesAt({ project: store.project, levelId: 'lv_0', at: { x: 6.5, y: 5 }, metersPerPixel: 0.01 }).find((f) => f.kind === 'bordaEspalhamento')!;
    const solE = solveAlign(refEsp, fEsp, store.project);
    expect(solE).toMatchObject({ kind: 'transladar', target: 'espalhamento', id: 'e1' });
    expect(applyAlignMany(env, [solE], 'Alinhar').applied).toBe(1);
    expect((store.project.elements.e1 as Espalhamento).tracado[0]!.y).toBeCloseTo(1, 6);
    store.undo();

    // Eixo da trepadeira (parede y = 0) alinhado a y = 3: leva a parede hospedeira.
    const refTrep = { p: { x: 0, y: 3 }, d: { x: 1, y: 0 } };
    const fTrep = alignFeaturesAt({ project: store.project, levelId: 'lv_0', at: { x: 3, y: 0 }, metersPerPixel: 0.01 }).find((f) => f.kind === 'eixoVegetacao')!;
    const solT = solveAlign(refTrep, fTrep, store.project);
    expect(solT).toMatchObject({ kind: 'transladar', target: 'trepadeira', id: 't1' });
    expect(applyAlignMany(env, [solT], 'Alinhar').applied).toBe(1);
    expect((store.project.elements.w1 as Wall).a.y).toBeCloseTo(3, 6);
    expect(store.project.elements.t1).toBeDefined();
    store.undo();
  });

  it('Apagar e Colar em níveis: some tudo num passo; colar em lv_1 remapeia nível e hospedeiro', () => {
    const { store } = cena();
    const clip = clipboardFrom(store.project, ['p1', 'e1', 't1'])!;
    const r = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
    store.exec(r.command);
    const by = r.byLevel.lv_1!;
    expect(by.plantas).toHaveLength(1);
    expect(by.espalhamentos).toHaveLength(1);
    expect(by.trepadeiras).toHaveLength(1);
    expect((store.project.elements[by.plantas[0]!] as Planta).levelId).toBe('lv_1');
    const paredeNova = store.project.elements[by.walls[0]!] as Wall;
    expect(paredeNova.levelId).toBe('lv_1');
    expect((store.project.elements[by.trepadeiras[0]!] as Trepadeira).hostId).toBe(paredeNova.id);
    expect((store.project.elements[by.trepadeiras[0]!] as Trepadeira).levelId).toBe('lv_1');
    store.undo();
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'trepadeira')).toHaveLength(1);

    store.exec({ type: 'deleteElements', ids: ['p1', 'e1', 't1'] });
    expect(plantas(store.project)).toHaveLength(0);
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'espalhamento')).toHaveLength(0);
    expect(trepadeiras(store.project)).toHaveLength(0);
    store.undo();
    expect(plantas(store.project)).toHaveLength(1);
    // Apagar a parede leva a trepadeira junto.
    store.exec({ type: 'deleteElements', ids: ['w1'] });
    expect(trepadeiras(store.project)).toHaveLength(0);
  });
});

describe('pincel, captura espacial e janela em cenário grande', () => {
  function grande(): ReturnType<typeof makeEnv> {
    const ctx = makeEnv(new ProjectStore(createEmptyProject('Grande')));
    ctx.store.exec({
      type: 'addEspalhamento',
      espalhamento: makeEspalhamento({
        id: 'e1', levelId: 'lv_0', forma: 'regiao',
        tracado: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }],
        mistura, densidade: 2, distanciaMinima: 0.3, semente: 5,
      }),
    });
    ctx.store.exec({
      type: 'addEspalhamento',
      espalhamento: makeEspalhamento({
        id: 'e2', levelId: 'lv_0', forma: 'pincelada', tracado: [{ x: 50, y: 0 }, { x: 50, y: 4 }],
        mistura, densidade: 0.6, distanciaMinima: 0.3, raio: 1.2, semente: 9,
      }),
    });
    return ctx;
  }

  it('capturar e selecionar por janela é espacial e não regenera plantas; inserir/mover não recalcula os outros', () => {
    const ctx = grande();
    const p = ctx.store.project;
    const pls = plantasDoProjeto(p, 'lv_0');
    expect(pls.length).toBeGreaterThan(2000);
    const alvo = pls[10]!;
    expect(pickVegetacaoAt(p, 'lv_0', alvo.at, 0.01)).toBe('e1');
    expect(pickVegetacaoAt(p, 'lv_0', alvo.at, 0.01, new Set(['e1']))).toBe(null);
    expect(vegetacaoIdsInBox(p, 'lv_0', { x: 5, y: 5 }, { x: 7, y: 7 })).toContain('e1');

    zerarEstatisticasVegetacao();
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      const q = pls[(i * 37) % pls.length]!;
      expect(pickVegetacaoAt(p, 'lv_0', q.at, 0.01)).toBeTruthy();
      vegetacaoIdsInBox(p, 'lv_0', q.at, { x: q.at.x + 3, y: q.at.y + 3 });
    }
    const ms = performance.now() - t0;
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    console.log(`100 capturas+janelas (${pls.length} plantas): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(2500);

    zerarEstatisticasVegetacao();
    ctx.store.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'clusia', at: { x: 2, y: 2 }, altura: 2, copa: 1.5 }) });
    ctx.store.exec({ type: 'transform', ids: ['px'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    pickVegetacaoAt(ctx.store.project, 'lv_0', { x: 3, y: 2 }, 0.01);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('pincel: prévia ao vivo não gera plantas; soltar grava um passo; borracha só regenera o espalhamento tocado', () => {
    const ctx = grande();
    const p = ctx.store.project;
    plantasDoProjeto(p, 'lv_0');
    ctx.options.pincelModo = 'pintar';
    ctx.options.pincelRaio = 1;
    ctx.options.pincelDensidade = 0.5;
    ctx.options.pincelDistanciaMinima = 0.4;
    ctx.options.pincelVariacaoEscala = 0;
    ctx.options.pincelVariacaoGiro = 0;
    ctx.options.plantaEspecieId = 'clusia';
    ctx.options.plantaAltura = 2;
    ctx.options.plantaCopa = 1.5;
    zerarEstatisticasVegetacao();
    const pincel = tool('pincel', ctx.env) as PincelTool;
    pincel.down(P(45, 5));
    pincel.move(P(45, 6));
    pincel.drag(P(45, 6));
    pincel.drag(P(45, 8));
    expect(pincel.preview().length).toBeGreaterThan(0);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    pincel.up(P(45, 8));
    const novo = Object.values(ctx.store.project.elements).find((e) => e.kind === 'espalhamento' && e.id !== 'e1' && e.id !== 'e2') as Espalhamento;
    expect(novo).toBeDefined();
    zerarEstatisticasVegetacao();
    plantasDoProjeto(ctx.store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);
    ctx.store.undo();
    expect(ctx.store.project.elements[novo.id]).toBeUndefined();

    // Borracha sobre e1: só e1 regenera; e2 continua do cache.
    plantasDoProjeto(ctx.store.project, 'lv_0');
    ctx.options.pincelModo = 'borracha';
    zerarEstatisticasVegetacao();
    const borracha = tool('pincel', ctx.env) as PincelTool;
    borracha.down(P(10, 10));
    borracha.drag(P(11, 10));
    borracha.up(P(11, 10));
    expect((ctx.store.project.elements.e1 as Espalhamento).borrachas.length).toBeGreaterThan(0);
    zerarEstatisticasVegetacao();
    plantasDoProjeto(ctx.store.project, 'lv_0');
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);
  });
});
