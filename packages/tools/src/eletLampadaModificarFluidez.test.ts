import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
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

const FAMILIA = 'fam_lampada';
const TIPOS = ['a60_led', 'gu10', 't8_1200', 'globo_g95_e27', 'par20_e27', 'fita_led_12v'] as const;
const TOTAL = 300;

type Ctx = ReturnType<typeof makeEnv>;

function novo(ctx: Ctx, id: string, tipoId: string, x: number, y: number, levelId = 'lv_0'): void {
  if (!ctx.store.project.componentFamilies?.[FAMILIA]) {
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FAMILIA)!) });
  }
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: FAMILIA, typeId: tipoId, levelId,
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

function cenarioGrande(): Ctx {
  const p = createEmptyProject('elet-lampada-grande');
  p.componentFamilies = { [FAMILIA]: structuredClone(familiaDaBiblioteca(FAMILIA)!) };
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < TOTAL; i++) {
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: FAMILIA, typeId: TIPOS[i % TIPOS.length]!, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('lâmpada avulsa nas ferramentas do Modificar', () => {
  it('inserir pelo Componente: encaixa no soquete próximo e fica solta longe dele', () => {
    const ctx = makeEnv();
    const alvo = structuredClone(familiaDaBiblioteca('fam_luminaria_plafon_redondo')!);
    alvo.id = 'fam_soquete_teste';
    alvo.ligacoes = [
      ...(alvo.ligacoes ?? []).filter((l) => l.id !== 'soquete'),
      {
        id: 'soquete', nome: 'Soquete', dominio: 'eletrica_forca', secao: 'redonda',
        posicao: ['L / 2', 'P / 2', 'hInst + A / 2'], direcao: ['0', '0', '-1'], diametro: '20', fluxo: 'ambos',
      },
    ];
    ctx.store.exec({ type: 'upsertFamily', family: alvo });
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FAMILIA)!) });
    ctx.store.exec({
      type: 'addComponent',
      component: { id: 'soqueteLum', kind: 'component', familyId: 'fam_soquete_teste', typeId: 'dn20', levelId: 'lv_0', x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: '' },
    });
    ctx.options.componentFamilyId = FAMILIA;
    ctx.options.componentTypeId = 'a60_led';
    const compTool = tool('component', ctx.env);
    clickAt(compTool, 2.15, 2.15);
    const encaixada = componentes(ctx.store.project).find((c) => c.familyId === FAMILIA && c.id !== 'soqueteLum')!;
    expect(encaixada.x).toBeCloseTo(2.15, 6);
    expect(encaixada.y).toBeCloseTo(2.15, 6);
    expect(encaixada.z).toBeCloseTo(2.55, 6);
    clickAt(compTool, 10, 10);
    const solta = componentes(ctx.store.project).filter((c) => c.familyId === FAMILIA).find((c) => c.x === 10)!;
    expect(solta).toBeDefined();
    expect(solta.y).toBeCloseTo(10, 6);
    expect(solta.z).toBe(2.2);
  });

  it('selecionar, ativar/desativar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: TOTAL }, (_, i) => `c${i}`);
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

    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    zera();
    novo(ctx, 'cNovo', 'a60_led', 50, 50);
    select.move(P(3, 1));
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));

    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });

    ctx.store.undo();
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] lâmpada avulsa 300 itens: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar no cenário grande altera só o alvo e não toca nos outros 299', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const referencias = new Map(Array.from({ length: TOTAL }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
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

    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 1.5, 1.5);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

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

    ctx.env.setSelection(['c0']);
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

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

    const clip = clipboardFrom(s.project, ['c0'])!;
    expect(copyableIds(s.project, ['c0'])).toEqual(['c0']);
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(8, 8));
      t.click(P(8, 8));
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: ['c0'] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements.c0).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements.c0)).toBe(true);

    for (let i = 1; i < TOTAL; i++) expect(resolverComponente(s.project, comp(s.project, `c${i}`))).toBe(referencias.get(`c${i}`));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    for (const [nome, resolucoes, corpos] of contagens) {
      expect(resolucoes, `${nome}: resoluções`).toBeLessThanOrEqual(4);
      expect(corpos, `${nome}: corpos do nível`).toBeLessThanOrEqual(1);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar 300 lâmpadas: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/corpos por ferramenta: ${contagens.map(([n, r, c]) => `${n} ${r}/${c}`).join(', ')}`);
  }, 60_000);

  it('copiar e colar carrega a família e preserva tipo e parâmetros da lâmpada', () => {
    const ctx = makeEnv();
    novo(ctx, 'c0', 'gu10', 1, 2);
    const clip = clipboardFrom(ctx.store.project, ['c0'])!;
    expect(clip.components?.[0]?.familyId).toBe(FAMILIA);
    expect(clip.components?.[0]?.typeId).toBe('gu10');
    ctx.store.exec(pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!.command);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    expect(componentes(ctx.store.project)[1]?.familyId).toBe(FAMILIA);
  });
});
