import { describe, expect, it, vi } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  ProjectStore,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
}));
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

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

/** Projeto com 400 trechos mistos (200 de água fria e 200 de esgoto), longe do ponto de teste [0, 0]–[2, 0]. */
function cenarioMisto(qtd = 400): { ctx: ReturnType<typeof makeEnv>; ids: string[]; p: Project } {
  const p = createEmptyProject('tubo-sistema-400');
  const fams: Record<string, Familia> = {};
  for (const id of [AGUA, ESGOTO]) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    fams[id] = structuredClone(f);
  }
  p.componentFamilies = fams;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < qtd; i++) {
    const agua = i % 2 === 0;
    const familia = agua ? AGUA : ESGOTO;
    const dn = agua ? 25 : 100;
    const x = (i % 20) * 2;
    const y = 100 + Math.floor(i / 20) * 2;
    const c = trechoDeTubo([x, y, 0.5], [x + 1, y, 0.5], { id: familia }, dn, { id: `t${i}`, levelId: 'lv_0' });
    if (!c) throw new Error('trecho nulo');
    p.elements[c.id] = { ...c, id: `t${i}`, mark: `t${i}`, order: order++ };
    ids.push(`t${i}`);
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids, p };
}

function comp(ctx: { store: ProjectStore }, id: string): Component {
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

describe('400 trechos mistos: candidatos do Tubo filtram por sistema e são indexados', () => {
  it('30 movimentos do mouse não recalculam os trechos existentes e ficam dentro do teto de tempo', () => {
    const { ctx } = cenarioMisto(400);
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
    const t = tool('tubo', ctx.env);

    // Emulação da varredura antiga (sem índice por sistema) para registrar o "antes" no mesmo cenário.
    const p = ctx.store.project;
    const inicioAntes = performance.now();
    for (let k = 0; k < 30; k++) {
      const at = { x: (k % 10) * 2 + 0.5, y: 100 + Math.floor(k / 10) * 2 };
      for (const e of Object.values(p.elements)) {
        if (isComponent(e) && (e.familyId === AGUA || e.familyId === ESGOTO)) extremosDoTubo(p, e);
      }
      void at;
    }
    const msAntes = performance.now() - inicioAntes;

    // Aquece o índice do projeto (uma única passada) e mede os 30 quadros seguintes.
    t.move(P(0.5, 100.02));
    t.preview();
    zera();
    const inicioDepois = performance.now();
    for (let k = 1; k <= 30; k++) {
      t.move(P((k % 10) * 2 + 0.5, 100 + Math.floor(k / 10) * 2 + 0.02));
      t.preview();
    }
    const msDepois = performance.now() - inicioDepois;
    expect(espiao.novasResolucoes).toBe(0);
    expect(espiao.novosResolvidos.filter((id) => id.startsWith('t'))).toEqual([]);
    expect(espiao.resolvidos.filter((id) => id.startsWith('t'))).toEqual([]);
    expect(msDepois).toBeLessThan(1500);
    console.log(`[fluidez] tubo-mesmo-sistema 400 trechos mistos: varredura sem índice ${msAntes.toFixed(1)} ms; TuboTool.move com índice ${msDepois.toFixed(1)} ms (30 quadros)`);
  }, 60_000);

  it('inserir, selecionar e cada ferramenta do Modificar no elemento novo não recalcula os 400 existentes', () => {
    const { ctx, ids } = cenarioMisto(400);
    ctx.env.options().componentFamilyId = AGUA;
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';

    // Inserção de um trecho novo de água fria no projeto grande.
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    const antesInserir = ctx.store.project;
    zera();
    const tInserir = performance.now();
    t.click(P(2, 0));
    const msInserir = performance.now() - tInserir;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msInserir).toBeLessThan(1500);
    const novos = Object.keys(ctx.store.project.elements).filter((id) => !ids.includes(id) && !(id in antesInserir.elements));
    expect(novos.length).toBeGreaterThanOrEqual(1);
    const novoId = novos.find((id) => comp(ctx, id).familyId === AGUA) ?? novos[0]!;
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(antesInserir.elements[id]);
    const novosTubo = novos.filter((id) => comp(ctx, id).familyId === AGUA);
    expect(novosTubo.length).toBeGreaterThanOrEqual(1);

    // Selecionar e passar o mouse sobre o elemento novo não recalcula os 400.
    const select = tool('select', ctx.env);
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 0.01));
    expect(performance.now() - tSel).toBeLessThan(1500);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);

    const refs = new Map(ids.map((id) => [id, ctx.store.project.elements[id]]));
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): void => {
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `${nome}: resolveu outro`).toEqual([]);
    };

    ctx.env.setSelection([novoId]);
    medir('mover', () => {
      const m = tool('move', ctx.env);
      clickAt(m, 1, 0);
      clickAt(m, 1.5, 0.5);
    });
    expect(comp(ctx, novoId).y).not.toBe(0);
    ctx.store.undo();

    ctx.env.setSelection([novoId]);
    medir('copiar', () => {
      const c = tool('copy', ctx.env);
      clickAt(c, 1, 0);
      clickAt(c, 3, 0);
    });
    ctx.store.undo();

    ctx.env.setSelection([novoId]);
    medir('rotacionar', () => {
      const r = tool('rotate', ctx.env);
      clickAt(r, 0, 0);
      clickAt(r, 1, 0);
      expect(r.type?.('90')).toBe(true);
    });
    ctx.store.undo();

    ctx.env.setSelection([novoId]);
    medir('espelhar', () => {
      const e = tool('mirror', ctx.env);
      clickAt(e, 0, 0);
      clickAt(e, 0, 1);
    });
    ctx.store.undo();

    ctx.env.setSelection([novoId]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    medir('matriz', () => {
      const a = tool('array', ctx.env);
      clickAt(a, 1, 0);
      clickAt(a, 3, 0);
    });
    ctx.store.undo();

    ctx.env.setSelection([novoId]);
    ctx.env.options().alignPrefer = 'eixos';
    medir('alinhar', () => {
      const a = tool('align', ctx.env);
      clickAt(a, 20, 3);
      clickAt(a, 1, 0);
    });
    expect(comp(ctx, novoId).y).toBeCloseTo(3, 6);
    ctx.store.undo();

    const clip = clipboardFrom(ctx.store.project, [novoId])!;
    expect(clip).toBeDefined();
    setPasteClip(clip);
    medir('colar', () => {
      const c = tool('paste', ctx.env);
      c.move(P(8, 8));
      c.click(P(8, 8));
    });
    ctx.store.undo();

    medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      ctx.store.exec(multi.command);
    });
    ctx.store.undo();

    medir('apagar', () => ctx.store.exec({ type: 'deleteElements', ids: [novoId] }));
    expect(ctx.store.project.elements[novoId]).toBeUndefined();
    ctx.store.undo();
    expect(isComponent(ctx.store.project.elements[novoId])).toBe(true);

    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(1500);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(`[fluidez] tubo-mesmo-sistema Modificar (400 existentes + novo): inserir ${msInserir.toFixed(1)} ms; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}; soma ${total.toFixed(1)} ms`);
  }, 90_000);

  it('as ferramentas do Modificar ativam e desativam sem recalcular os 400 trechos existentes', () => {
    const { ctx, ids } = cenarioMisto(400);
    ctx.env.options().componentFamilyId = AGUA;
    ctx.env.setSelection(['t0']);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = createTool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
  });
});
