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
import { caixaLocalDoComponente, resolverComponente } from '@hestia/engine';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Caixa única para tomada e interruptor (dono, 2026-12-22): prova de fluidez em cena grande (300 componentes) das peças
 * alteradas para placa/caixa 4×2: fam_tomada_dupla e fam_interruptor_tomada. Conta resoluções, pegadas e caixas para
 * mostrar que mexer num elemento não recalcula os outros 299, cobre todas as ferramentas do Modificar e usa teto de
 * tempo folgado.
 */

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0, caixasLocais: 0, caixas: 0, resolucoes: 0, resolvidos: [] as string[], comCaixaLocal: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; espiao.comCaixaLocal.push(a[1].id); return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
  };
});

const ALTERADAS: ReadonlyArray<readonly [string, string | null]> = [
  ['fam_tomada_dupla', 'dn20'],
  ['fam_interruptor_tomada', 'dn20'],
];

type Ctx = ReturnType<typeof makeEnv>;

function zera(): void {
  espiao.corposDoNivel = 0;
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.comCaixaLocal = [];
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

function cenarioGrande(): Ctx {
  const p = createEmptyProject('caixa-unica-fluidez-300');
  const familias: Record<string, Familia> = {};
  for (const [id] of ALTERADAS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const [familiaId, tipoId] = ALTERADAS[i % ALTERADAS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

function novo(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!ctx.store.project.componentFamilies?.[familiaId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  ctx.store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', x, y, z: 0, rotation: 0, mirrored: false, mark: id },
  });
}

describe('fluidez da caixa única (tomada dupla e interruptor + tomada) em cena de 300 componentes', () => {
  it('selecionar, passar o mouse, ativar/desativar ferramentas e inserir não recalcula os outros', () => {
    const ctx = cenarioGrande();
    expect(new Set(componentes(ctx.store.project).map((c) => c.familyId))).toEqual(new Set(['fam_tomada_dupla', 'fam_interruptor_tomada']));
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
    const ids = Array.from({ length: 300 }, (_, i) => `c${i}`);
    const caixaDeC0 = caixaLocalDoComponente(ctx.store.project, comp(ctx.store.project, 'c0'));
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

    // O c0 movido ainda não passou de novo pelo ponteiro: a caixa em planta dele é acertada uma vez, só a dele, sem
    // refazer a caixa local (a engine guarda por resolução, que não muda com a posição).
    zera();
    select.move(P(3, 1));
    expect(espiao.comCaixaLocal).toEqual(['c0']);
    expect(caixaLocalDoComponente(ctx.store.project, comp(ctx.store.project, 'c0'))).toStrictEqual(caixaDeC0);

    zera();
    novo(ctx, 'cNovo', 'fam_interruptor_tomada', 'dn20', 50, 50);
    const caixasNaInsercao = espiao.caixasLocais;
    expect(caixasNaInsercao).toBeLessThanOrEqual(1);
    select.move(P(3, 1));
    expect(espiao.caixasLocais - caixasNaInsercao).toBeLessThanOrEqual(1);
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(espiao.comCaixaLocal.filter((id) => id !== 'cNovo')).toEqual([]);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });
    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    console.log(`[fluidez] caixa única 300: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar altera só o alvo e não recálcula os outros 299', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const referencias = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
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

    for (let i = 1; i < 300; i++) expect(resolverComponente(s.project, comp(s.project, `c${i}`))).toBe(referencias.get(`c${i}`));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    console.log(`[fluidez] Modificar caixa única 300: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 60_000);
});
