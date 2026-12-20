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
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Ficha elet-fix-arandela-forma: clique real da ferramenta Componente nas duas arandelas novas (forma redesenhada,
 * caixa/ligações mantidas) e prova de fluidez com 300 componentes (150 de cada família): passar o mouse, selecionar,
 * inserir, mover e cada ferramenta do Modificar não recalculam os outros nem estouram o teto folgado.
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

const LUZ = 'fam_luz_arandela';
const LAMPADA = 'fam_luminaria_arandela';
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
  ctx.options.componentTypeId = null;
}

function cenarioGrande(): Ctx {
  const p = createEmptyProject('arandelas-forma-grande');
  const familias: Record<string, Familia> = {};
  for (const id of [LUZ, LAMPADA]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < TOTAL; i++) {
    const familiaId = i % 2 === 0 ? LUZ : LAMPADA;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: familiaId === LUZ ? 'padrao' : 'dn20',
      levelId: 'lv_0', order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0,
      rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('arandelas de parede novas: clique real da ferramenta e propriedades', () => {
  for (const alvo of [
    { id: LUZ, P: 0.08, maxZ: 2.1 },
    { id: LAMPADA, P: 0.1, maxZ: 2.08 },
  ] as const) {
    it(`${alvo.id}: ferramenta Componente insere pelo clique, mantém caixa e difusor claro`, () => {
      const ctx = makeEnv();
      carregar(ctx, alvo.id);
      const t = tool('component', ctx.env);
      t.move(P(2, 3));
      t.click(P(2, 3));
      const novo = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => c.familyId === alvo.id)!;
      expect(novo).toBeDefined();
      const f = familiaDaBiblioteca(alvo.id)!;
      const res = resolverComponente(ctx.store.project, novo);
      expect(res.erros).toEqual([]);
      const caixa = caixaDoComponente(ctx.store.project, novo, res)!;
      expect(caixa.max[0] - caixa.min[0]).toBeCloseTo(0.12, 6);
      expect(caixa.max[1] - caixa.min[1]).toBeCloseTo(alvo.P, 6);
      expect(caixa.min[2]).toBeCloseTo(1.9, 6);
      expect(caixa.max[2]).toBeCloseTo(alvo.maxZ, 6);
      const idsLig = (res.ligacoes ?? []).map((l) => l.id);
      expect(idsLig).toEqual(expect.arrayContaining(['forca', 'eletroduto']));
      if (alvo.id === LUZ) {
        expect(f.luz?.posicaoLocalMm?.z).toBe(2110);
        expect(ligacoesDoComponenteNoMundo(res, novo).find((l) => l.id === 'forca')!.posicao[2]).toBeCloseTo(alvo.maxZ, 6);
      } else {
        expect(idsLig).toEqual(expect.arrayContaining(['soquete', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']));
      }
    });
  }
});

describe('fluidez das arandelas novas em cenário grande (300 componentes: 150 + 150)', () => {
  it('passar o mouse, selecionar, inserir, mover, desfazer/refazer não recalcula os outros; teto folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: TOTAL }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(performance.now() - tSel).toBeLessThan(4000);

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

    // Inserir uma arandela nova não recalcula os 300 existentes.
    carregar(ctx, LUZ);
    const inserir = tool('component', ctx.env);
    inserir.move(P(50, 50));
    const outrosAntes = ids.map((id) => comp(ctx.store.project, id));
    zera();
    const tIns = performance.now();
    inserir.click(P(50, 50));
    const msIns = performance.now() - tIns;
    const novo = Object.values(ctx.store.project.elements).filter(isComponent).find((c) => !ids.includes(c.id))!;
    expect(novo).toBeDefined();
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(ids.map((id) => comp(ctx.store.project, id))).toEqual(outrosAntes);
    expect(msIns).toBeLessThan(4000);

    // Mover o componente novo em 40 passos não recalcula os outros.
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
    console.log(`[fluidez] arandela forma 300: seleção ${(performance.now() - tSel).toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar funciona nas duas arandelas sem recalcular os outros 299; teto folgado', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number, number]> = [];
    let alvo = 'c0';

    const medir = (nome: string, f: () => void): { novos: string[]; alvoMudou: boolean } => {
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

    for (const id of ['c0', 'c1']) {
      alvo = id;
      const x = id === 'c0' ? 1 : 3;
      const y = 1;
      const sel = (): void => { ctx.env.setSelection([id]); };
      const aquecimento = tool('move', ctx.env);
      aquecimento.move?.(P(x, y));

      sel();
      let r = medir('mover', () => {
        const t = tool('move', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 0.5, y + 0.5);
      });
      expect(r.alvoMudou).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      r = medir('copiar', () => {
        const t = tool('copy', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 2, y);
      });
      expect(r.novos).toHaveLength(1);
      s.undo();

      sel();
      r = medir('rotacionar', () => {
        const t = tool('rotate', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 1, 0);
        expect(t.type?.('90')).toBe(true);
      });
      expect(r.alvoMudou).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      r = medir('espelhar', () => {
        const t = tool('mirror', ctx.env);
        clickAt(t, 0, 0);
        clickAt(t, 0, 1);
      });
      expect(r.alvoMudou).toBe(true);
      expect(r.novos).toEqual([]);
      s.undo();

      sel();
      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      r = medir('matriz', () => {
        const t = tool('array', ctx.env);
        clickAt(t, x, y);
        clickAt(t, x + 2, y);
      });
      expect(r.novos).toHaveLength(2);
      s.undo();

      sel();
      ctx.env.options().alignPrefer = 'eixos';
      r = medir('alinhar', () => {
        const t = tool('align', ctx.env);
        clickAt(t, 20, 3);
        clickAt(t, x, y);
      });
      expect(r.alvoMudou).toBe(true);
      s.undo();

      const clip = clipboardFrom(s.project, [id])!;
      expect(copyableIds(s.project, [id])).toEqual([id]);
      setPasteClip(clip);
      sel();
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

      r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [id] }));
      expect(r.novos).toEqual([]);
      expect(s.project.elements[id]).toBeUndefined();
      s.undo();
      expect(isComponent(s.project.elements[id])).toBe(true);

      // Ativar e desativar todas as ferramentas do Modificar sem recalcular os outros.
      for (const ferramenta of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
        zera();
        const t = createTool(ferramenta, ctx.env);
        t.start();
        t.cancel?.();
        expect(espiao.novosResolvidos.filter((n) => n !== id), ferramenta).toEqual([]);
      }
    }

    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    for (const [nome, resolucoes, outros] of contagens) {
      expect(resolucoes, `${nome}: resolveu demais`).toBeLessThanOrEqual(50);
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar arandelas forma 300: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/alvos alheios: ${contagens.map(([n, r, o]) => `${n} ${r}/${o}`).join(', ')}`);
  }, 60_000);
});
