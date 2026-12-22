import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeCeiling,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Ficha elet-lampadas (0.3.1): fluidez das luminárias alteradas (plafon redondo, spot embutido, arandela, fita linear,
 * calha T8 e forro modular) em cenário de 300 componentes (50 de cada). Prova que passar o mouse, selecionar por clique
 * e janela, inserir, mover, desfazer/refazer e TODAS as ferramentas do Modificar mexem só no alvo e não recalculam os
 * outros 299; tetos de tempo folgados. Contagem de resoluções novas e identidade das resoluções alheias.
 */

const espiao = vi.hoisted(() => ({ resolucoes: 0, resolvidos: [] as string[], novasResolucoes: 0, novosResolvidos: [] as string[] }));
const resolucoesVistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      const c = a[1] as { id?: string } | undefined;
      espiao.resolucoes++;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!resolucoesVistas.has(r)) {
        resolucoesVistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
  };
});

const MISTOS: ReadonlyArray<readonly [string, string, string]> = [
  ['plafon', 'fam_luminaria_plafon_redondo', 'dn20'],
  ['spot', 'fam_luminaria_spot_embutido', 'dn20'],
  ['arandela', 'fam_luminaria_arandela', 'dn20'],
  ['linear', 'fam_luminaria_linear', 'dn20'],
  ['calha', 'fam_luminaria_calha_t8', 't8_1x1200'],
  ['forro', 'fam_luminaria_forro_modular', 'mod600'],
];
const TOTAL = 300;

type Ctx = ReturnType<typeof makeEnv>;

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

function comp(p: Project, id: string): Component {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

function carregar(ctx: Ctx, familiaId: string): void {
  const f = familiaDaBiblioteca(familiaId)!;
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  ctx.options.componentFamilyId = f.id;
  ctx.options.componentTypeId = f.tipoPadrao ?? null;
  ctx.options.caixaNoForro = false;
}

function cenarioGrande(): Ctx {
  const p = createEmptyProject('lampadas-modificar-fluidez-300');
  const familias: Record<string, Familia> = {};
  for (const [, id] of MISTOS) if (!familias[id]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  p.elements.cf = {
    ...makeCeiling({
      id: 'cf', typeId: 'ct_gesso', levelId: 'lv_0', heightOffset: 2.6,
      boundary: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
    }),
    order: 0,
  };
  let order = 1;
  for (let i = 0; i < TOTAL; i++) {
    const [, familyId, typeId] = MISTOS[i % MISTOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId, typeId, levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0,
      rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez das luminárias alteradas em cenário grande (300 componentes, 6 famílias)', () => {
  it('passar o mouse, selecionar, inserir, mover, desfazer/refazer não recalcula os outros; teto folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: TOTAL }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    const msSel = performance.now() - tSel;
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(msSel).toBeLessThan(4000);

    // Selecionar por clique e por janela.
    ctx.env.setSelection([]);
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

    // Inserir um plafon novo não recalcula os 300 existentes.
    carregar(ctx, 'fam_luminaria_plafon_redondo');
    const inserir = tool('component', ctx.env);
    inserir.move(P(90, 90));
    const outrosAntes = ids.map((id) => comp(ctx.store.project, id));
    zera();
    const tIns = performance.now();
    inserir.click(P(90, 90));
    const msIns = performance.now() - tIns;
    const novo = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => !ids.includes(c.id))!;
    expect(novo).toBeDefined();
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(ids.map((id) => comp(ctx.store.project, id))).toEqual(outrosAntes);
    expect(msIns).toBeLessThan(4000);

    // Mover um dos elementos alterados em 40 passos não recalcula os outros.
    ctx.env.setSelection(['c0']);
    const aquecimento = tool('move', ctx.env);
    aquecimento.move?.(P(1, 1));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    const antesMove = structuredClone(comp(ctx.store.project, 'c0'));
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
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(espiao.resolvidos.every((id) => id === 'c0')).toBe(true);
    expect(msMove).toBeLessThan(4000);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toEqual(antesMove);
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toEqual(antesMove);

    ctx.store.undo();
    expect(ctx.store.project.elements[novo.id]).toBeUndefined();
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] lampadas 300: seleção ${msSel.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar funciona nos 6 tipos alterados sem recalcular os outros 299; teto folgado', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number, number]> = [];

    const medir = (nome: string, alvo: string, f: () => void): { novos: string[]; alvoMudou: boolean } => {
      const antes = s.project;
      const idsAntes = Object.keys(antes.elements).filter((id) => id !== alvo);
      const refs = new Map(Array.from({ length: TOTAL }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
      zera();
      const t0 = performance.now();
      f();
      tempos.push([`${alvo}:${nome}`, performance.now() - t0]);
      contagens.push([`${alvo}:${nome}`, espiao.novasResolucoes, espiao.novosResolvidos.filter((id) => id !== alvo).length]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      for (let i = 0; i < TOTAL; i++) {
        const id = `c${i}`;
        if (id !== alvo) expect(resolverComponente(depois, comp(depois, id)), `${nome}: ${id}`).toBe(refs.get(id));
      }
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, alvoMudou: depois.elements[alvo] !== antes.elements[alvo] };
    };

    // Um alvo de cada família alterada (c0 plafon, c1 spot, c2 arandela, c3 linear, c4 calha, c5 forro).
    for (let idx = 0; idx < MISTOS.length; idx++) {
      const alvo = `c${idx}`;
      const [nomeFam] = MISTOS[idx]!;
      const antes = comp(s.project, alvo);
      const x = antes.x;
      const y = antes.y;
      const sel = (): void => { ctx.env.setSelection([alvo]); };
      const aquecimento = tool('move', ctx.env);
      aquecimento.move?.(P(x, y));

      sel();
      let r = medir('mover', alvo, () => {
        const t = tool('move', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 0.5, y + 0.5);
      });
      expect(r.alvoMudou, `${nomeFam}: mover`).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      r = medir('copiar', alvo, () => {
        const t = tool('copy', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 2, y);
      });
      expect(r.novos, `${nomeFam}: copiar`).toHaveLength(1);
      s.undo();

      sel();
      r = medir('rotacionar', alvo, () => {
        const t = tool('rotate', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 1, 0);
        expect(t.type?.('90')).toBe(true);
      });
      expect(r.alvoMudou, `${nomeFam}: rotacionar`).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      r = medir('espelhar', alvo, () => {
        const t = tool('mirror', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 0, 1);
      });
      expect(r.alvoMudou, `${nomeFam}: espelhar`).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      r = medir('matriz', alvo, () => {
        const t = tool('array', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 2, y);
      });
      expect(r.novos, `${nomeFam}: matriz`).toHaveLength(2);
      s.undo();

      sel();
      ctx.env.options().alignPrefer = 'eixos';
      r = medir('alinhar', alvo, () => {
        const t = tool('align', ctx.env);
        clickAt(t, 20, 3);
        clickAt(t, x, y);
      });
      expect(r.alvoMudou, `${nomeFam}: alinhar`).toBe(true);
      s.undo();

      const clip = clipboardFrom(s.project, [alvo])!;
      expect(copyableIds(s.project, [alvo])).toEqual([alvo]);
      setPasteClip(clip);
      sel();
      r = medir('colar', alvo, () => {
        const t = tool('paste', ctx.env);
        t.move(P(8, 8));
        t.click(P(8, 8));
      });
      expect(r.novos, `${nomeFam}: colar`).toHaveLength(1);
      s.undo();

      r = medir('colar em níveis', alvo, () => {
        const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
        expect(multi.componentIds?.lv_1).toHaveLength(1);
        s.exec(multi.command);
      });
      expect(r.novos, `${nomeFam}: colar em níveis`).toHaveLength(1);
      s.undo();

      r = medir('excluir', alvo, () => s.exec({ type: 'deleteElements', ids: [alvo] }));
      expect(r.novos, `${nomeFam}: excluir`).toEqual([]);
      expect(s.project.elements[alvo]).toBeUndefined();
      s.undo();
      expect(isComponent(s.project.elements[alvo])).toBe(true);

      // Ativar e desativar todas as ferramentas do Modificar sem recalcular os outros.
      for (const ferramenta of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
        zera();
        const t = createTool(ferramenta, ctx.env);
        t.start();
        t.cancel?.();
        expect(espiao.novosResolvidos.filter((n) => n !== alvo), `${nomeFam}: ${ferramenta}`).toEqual([]);
      }
    }

    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    for (const [nome, resolucoes, outros] of contagens) {
      expect(resolucoes, `${nome}: resolveu demais`).toBeLessThanOrEqual(50);
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar lampadas 300: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/alvos alheios: ${contagens.map(([n, r, o]) => `${n} ${r}/${o}`).join(', ')}`);
  }, 120_000);
});
