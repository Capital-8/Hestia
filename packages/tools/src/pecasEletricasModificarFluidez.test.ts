import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0, caixasLocais: 0, caixas: 0, resolucoes: 0, malhas: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => {
      espiao.corposDoNivel++;
      return m.corposDoNivel(...a);
    },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => {
      espiao.caixasLocais++;
      return m.caixaLocalDoComponente(...a);
    },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

const NOVAS: ReadonlyArray<readonly [string, string, string | null]> = [
  ['interruptor + tomada', 'fam_interruptor_tomada', null],
  ['tomada de piso', 'fam_tomada_piso', null],
  ['caixa de passagem de piso', 'fam_caixa_passagem_piso', null],
  ['botão de campainha de parede', 'fam_botao_campainha_parede', null],
  ['botão de campainha de piso', 'fam_botao_campainha_piso', null],
  ['campainha', 'fam_campainha', null],
  ['cigarra', 'fam_cigarra', null],
  ['quadro geral', 'fam_quadro_geral', null],
  ['caixa de telefone', 'fam_caixa_telefone', null],
  ['medidor', 'fam_medidor', null],
  ['ponto de luz de emergência', 'fam_ponto_luz_emergencia', null],
  ['refletor', 'fam_refletor', null],
  ['lâmpada de sinalização', 'fam_lampada_sinalizacao', null],
  ['minuteria', 'fam_minuteria', null],
  ['saída de som de teto', 'fam_saida_som_teto', null],
  ['saída de som de parede', 'fam_saida_som_parede', null],
  ['relógio de teto', 'fam_relogio_teto', null],
  ['relógio de parede', 'fam_relogio_parede', null],
  ['interruptor 2 teclas', 'fam_interruptor_simples', 'duplo'],
  ['interruptor 3 teclas', 'fam_interruptor_simples', 'triplo'],
  ['interruptor intermediário', 'fam_interruptor_paralelo', 'intermediario'],
];

const MISTOS: ReadonlyArray<readonly [string, string | null]> = [
  ['fam_interruptor_simples', 'simples'],
  ['fam_interruptor_simples', 'duplo'],
  ['fam_interruptor_simples', 'triplo'],
  ['fam_interruptor_paralelo', 'paralelo'],
  ['fam_interruptor_paralelo', 'intermediario'],
  ...NOVAS.slice(0, 18).map(([, id]) => [id, null] as const),
];

type Ctx = ReturnType<typeof makeEnv>;

function garanteFamilia(ctx: Ctx, familiaId: string): Familia {
  const existente = ctx.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function novo(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, levelId = 'lv_0'): void {
  garanteFamilia(ctx, familiaId);
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId,
      x, y, z: 0, rotation: 0, mirrored: false, mark: id,
    },
  });
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

function zera(): void {
  espiao.corposDoNivel = 0;
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.resolucoes = 0;
  espiao.malhas = 0;
  espiao.resolvidos = [];
}

describe('peças elétricas novas nas ferramentas do Modificar', () => {
  for (const [nome, familiaId, tipoId] of NOVAS) {
    it(`${nome}: mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar`, () => {
      const ctx = makeEnv();
      ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
      novo(ctx, 'c0', familiaId, tipoId, 1, 2);
      ctx.env.setSelection(['c0']);

      // Mover
      const mover = tool('move', ctx.env);
      clickAt(mover, 1, 2);
      clickAt(mover, 2, 3);
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 2, y: 3 });
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 2 });

      // Girar
      const girar = tool('rotate', ctx.env);
      clickAt(girar, 0, 0);
      clickAt(girar, 1, 0);
      expect(girar.type?.('90')).toBe(true);
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(0, 6);

      // Espelhar
      const espelhar = tool('mirror', ctx.env);
      clickAt(espelhar, 0, 0);
      clickAt(espelhar, 0, 1);
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(true);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(false);

      // Matriz linear (3 cópias num só passo)
      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      const antesMatriz = componentes(ctx.store.project).length;
      const matriz = tool('array', ctx.env);
      clickAt(matriz, 1, 2);
      clickAt(matriz, 3, 2);
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz);

      // Copiar pela ferramenta Copiar (uma cópia; desfazer devolve)
      const copiar = tool('copy', ctx.env);
      clickAt(copiar, 1, 2);
      clickAt(copiar, 4, 2);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      // Copiar (buffer) e colar no mesmo nível
      const clip = clipboardFrom(ctx.store.project, ['c0'])!;
      expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
      expect(clip.components).toHaveLength(1);
      setPasteClip(clip);
      const colar = tool('paste', ctx.env);
      colar.move(P(5, 6));
      expect(colar.preview().length).toBeGreaterThan(0);
      colar.click(P(5, 6));
      expect(componentes(ctx.store.project)).toHaveLength(2);
      const colado = componentes(ctx.store.project).find((c) => c.id !== 'c0')!;
      expect(colado.familyId).toBe(familiaId);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      // Copiar pelo comando alinhado
      const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
      ctx.store.exec(alinhado.command);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();

      // Colar em outro nível
      const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
      ctx.store.exec(multi.command);
      expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
      ctx.store.undo();

      // Alinhar: eixo do componente encosta no eixo da parede (y = 3)
      ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
      ctx.env.options().alignPrefer = 'eixos';
      const alinhar = tool('align', ctx.env);
      clickAt(alinhar, 2, 3);
      clickAt(alinhar, 1, 2);
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
      expect(comp(ctx.store.project, 'c0').x).toBeCloseTo(1, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(2, 6);

      // Apagar e desfazer
      ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
    });
  }
});

function cenarioGrande(): Ctx {
  const p = createEmptyProject('pecas-eletricas-grande');
  const familias: Record<string, Familia> = {};
  for (const [id] of MISTOS) {
    if (!familias[id]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  }
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 500; i++) {
    const [familiaId, tipoId] = MISTOS[i % MISTOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez das peças elétricas novas em projeto grande (500 pontos misturados)', () => {
  it('selecionar, ativar/desativar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: 500 }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(performance.now() - tSel).toBeLessThan(2000);

    // Ativar e desativar as ferramentas do Modificar não recalculam a geometria dos componentes.
    ctx.env.setSelection(['c0']);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    // Selecionar pelo clique e pela janela usa o índice espacial, sem refazer pegada.
    ctx.env.setSelection([]);
    zera();
    select.move(P(1.04, 1.02));
    select.down?.(P(1.04, 1.02));
    select.up?.(P(1.04, 1.02));
    expect(ctx.sel()).toContain('c0');
    select.move(P(0.5, 0.5));
    select.down?.(P(0.5, 0.5));
    select.drag?.(P(4.5, 2.5));
    select.up?.(P(4.5, 2.5));
    expect(ctx.sel()).toContain('c0');
    expect(ctx.sel()).toContain('c1');
    expect(espiao.pegadas).toBe(0);

    // Mover c0: só ele muda; a resolução dos outros 499 continua a mesma e o arrasto lê o entorno uma vez.
    ctx.env.setSelection(['c0']);
    const outrosAntes = ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    for (let k = 1; k <= 40; k++) {
      mover.move?.(P(1 + k * 0.005, 1 + k * 0.0025));
      mover.preview();
    }
    clickAt(mover, 1.2, 1.1);
    const msMove = performance.now() - tMove;
    const depoisDoMove = structuredClone(comp(ctx.store.project, 'c0'));
    expect(espiao.corposDoNivel).toBe(1);
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(5000);

    // Selecionar outro depois de mover usa a pegada em cache: só o movido tem caixa nova; o segundo gesto não recalcula nada.
    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    // Inserir um componente novo: só ele é preparado; os 500 anteriores não são recalculados.
    zera();
    novo(ctx, 'cNovo', 'fam_interruptor_simples', 'simples', 50, 50);
    select.move(P(3, 1));
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });

    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });

    // Desfazer/refazer não refazem a resolução dos outros componentes.
    ctx.store.undo();
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] peças elétricas 500 pontos: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar no cenário grande altera só o alvo e não toca nos outros 499', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const referencias = new Map(Array.from({ length: 500 }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number, number]> = [];

    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      contagens.push([nome, espiao.resolucoes, espiao.corposDoNivel]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, c0Mudou: depois.elements.c0 !== antes.elements.c0 };
    };

    // Mover
    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 1.5, 1.5);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    // Copiar (ferramenta)
    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    // Rotacionar
    ctx.env.setSelection(['c0']);
    r = medir('rotacionar', () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    // Espelhar
    ctx.env.setSelection(['c0']);
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    // Matriz (3 cópias num passo)
    ctx.env.setSelection(['c0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => {
      const t = tool('array', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    });
    expect(r.novos).toHaveLength(2);
    s.undo();

    // Alinhar à parede (eixo y = 3)
    ctx.env.setSelection(['c0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 3);
      clickAt(t, 1, 1);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, 'c0').y).toBeCloseTo(3, 6);
    s.undo();

    // Colar no mesmo nível
    const clip = clipboardFrom(s.project, ['c0'])!;
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(8, 8));
      t.click(P(8, 8));
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    // Colar em níveis
    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    // Excluir
    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: ['c0'] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements.c0).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements.c0)).toBe(true);

    for (let i = 1; i < 500; i++) expect(resolverComponente(s.project, comp(s.project, `c${i}`))).toBe(referencias.get(`c${i}`));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar 500 peças elétricas: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/corpos por ferramenta: ${contagens.map(([n, r, c]) => `${n} ${r}/${c}`).join(', ')}`);
  }, 60_000);
});
