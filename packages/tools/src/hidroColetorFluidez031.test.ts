import { describe, expect, it, vi } from 'vitest';
import { caixaLocalDoComponente, trechoDeTubo } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  pontoNoMundo,
  ProjectStore,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';
import { tubosDoDominio } from './tuboGeometria.ts';

/*
 * Fluidez da ficha hidro-aparelhos (031) nos elementos novos (ralo sifonado, caixa sifonada e prumada) em cena de
 * 300 trechos existentes: inserir, selecionar/passar o mouse e cada ferramenta do Modificar num elemento novo não
 * recalcula os 300 existentes; teto de tempo folgado por operação. Conta resoluções NOVAS de `resolverComponente`
 * (objeto de resolução distinto), o mesmo critério dos demais testes de fluidez.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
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

function zera(): void {
  espiao.resolucoes = 0;
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const NOVOS: ReadonlyArray<{ id: string; familyId: string; typeId: string; x: number; y: number }> = [
  { id: 'ralo1', familyId: 'fam_ralo_sifonado', typeId: 'dn50', x: 6, y: -5.6 },
  { id: 'caixa1', familyId: 'fam_caixa_sifonada', typeId: 'dn100', x: 8, y: -5.6 },
  { id: 'prumada1', familyId: 'fam_prumada_esgoto', typeId: 'dn100', x: 10, y: -5.6 },
];

function comp(ctx: { store: ProjectStore }, id: string): Component {
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

function cenario(): { ctx: ReturnType<typeof makeEnv>; ids: string[]; p: Project; base: Project; refs: Map<string, unknown> } {
  const p = createEmptyProject('hidro-coletor-300');
  const fams: Record<string, Familia> = {};
  for (const id of [ESGOTO, ...NOVOS.map((n) => n.familyId)]) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    fams[id] = structuredClone(f);
  }
  p.componentFamilies = fams;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < 300; i++) {
    const x = (i % 20) * 2;
    const y = 100 + Math.floor(i / 20) * 2;
    const c = trechoDeTubo([x, y, 0.5], [x + 1, y, 0.5], { id: ESGOTO }, 100, { id: `t${i}`, levelId: 'lv_0' });
    if (!c) throw new Error('trecho nulo');
    p.elements[c.id] = { ...c, id: `t${i}`, mark: `t${i}`, order: order++ };
    ids.push(`t${i}`);
  }
  for (const n of NOVOS) {
    p.elements[n.id] = {
      id: n.id,
      kind: 'component',
      familyId: n.familyId,
      typeId: n.typeId,
      levelId: 'lv_0',
      order: order++,
      x: n.x,
      y: n.y,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: n.id,
      values: n.familyId === 'fam_prumada_esgoto' ? { DN: 100, L: 100, P: 100, A: 3600 } : {},
    } as Component;
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids, p, base: p, refs: new Map(Object.entries(p.elements)) };
}

function ambiente(base: Project): ReturnType<typeof makeEnv> {
  const s = new ProjectStore(base);
  const e = makeEnv(s);
  e.env.say = () => {};
  e.env.gridStep = () => 0.01;
  return e;
}

function centroDe(e: ReturnType<typeof makeEnv>, id: string): [number, number] {
  const c = comp({ store: e.store }, id);
  const b = caixaLocalDoComponente(e.store.project, c);
  if (!b) return [c.x, c.y];
  const q = pontoNoMundo(c, { x: (b.min[0] + b.max[0]) / 2, y: (b.min[1] + b.max[1]) / 2, z: 0 });
  return [q.x, q.y];
}

describe('fluidez: novo coletor/prumada em cena de 300 elementos existentes', () => {
  it('inserir, selecionar/passar o mouse e cada ferramenta do Modificar não recalcula os 300 existentes', () => {
    const { ctx, ids, p } = cenario();
    ctx.env.say = () => {};
    ctx.env.gridStep = () => 0.01;
    // Aquece o índice por sistema (como a seleção/captura do editor).
    tubosDoDominio(p, 'esgoto');
    tubosDoDominio(p, 'agua_fria');
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });

    const refs = new Map(Object.entries(ctx.store.project.elements));
    const tempos: Array<[string, number]> = [];
    const base = ctx.store.project;

    for (const n of NOVOS) {
      // Inserir um elemento novo não recalcula os 300 existentes.
      const sIns = new ProjectStore(base);
      zera();
      const tIns = performance.now();
      sIns.exec({
        type: 'addComponent',
        component: {
          id: `${n.id}_novo`,
          kind: 'component',
          familyId: n.familyId,
          typeId: n.typeId,
          levelId: 'lv_0',
          x: n.x + 2,
          y: n.y - 2,
          z: 0,
          rotation: 0,
          mirrored: false,
          mark: `${n.id}_novo`,
          values: n.familyId === 'fam_prumada_esgoto' ? { DN: 100, L: 100, P: 100, A: 3600 } : {},
        } as Component,
      });
      const msIns = performance.now() - tIns;
      tempos.push([`inserir ${n.id}`, msIns]);
      expect(msIns, `inserir ${n.id}`).toBeLessThan(2000);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `inserir ${n.id}`).toEqual([]);
      for (const id of ids) expect(sIns.project.elements[id]).toBe(refs.get(id));

      // Selecionar / passar o mouse sobre os elementos novos não recalcula os 300.
      const eSel = ambiente(base);
      eSel.env.setSelection([n.id]);
      const select = tool('select', eSel.env);
      zera();
      const tSel = performance.now();
      for (let k = 0; k < 24; k++) {
        const [cx, cy] = centroDe(eSel, n.id);
        select.move(P(cx + (k % 5) * 0.01, cy + 0.01));
      }
      const msSel = performance.now() - tSel;
      tempos.push([`selecionar/mouse ${n.id}`, msSel]);
      expect(msSel, `selecionar/mouse ${n.id}`).toBeLessThan(2000);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `selecionar ${n.id}`).toEqual([]);

      const [ax, ay] = centroDe(eSel, n.id);
      const at: [number, number] = [ax, ay];
      const medir = (nome: string, f: (e: ReturnType<typeof makeEnv>, s: ProjectStore) => void): void => {
        const e = ambiente(base);
        e.env.setSelection([n.id]);
        const s = e.store;
        zera();
        const t0 = performance.now();
        f(e, s);
        const ms = performance.now() - t0;
        tempos.push([`${nome} ${n.id}`, ms]);
        expect(ms, `${nome} ${n.id}`).toBeLessThan(3000);
        expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `${nome} ${n.id}: recalculou existente`).toEqual([]);
        for (const id of ids) expect(s.project.elements[id]).toBe(refs.get(id));
      };

      medir('mover', (e, s) => {
        const m = tool('move', e.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0] + 0.5, at[1] + 0.5);
        const c = comp({ store: s }, n.id);
        expect({ x: c.x, y: c.y }).not.toEqual({ x: at[0], y: at[1] });
      });
      medir('copiar', (e) => {
        const c = tool('copy', e.env);
        clickAt(c, at[0], at[1]);
        clickAt(c, at[0] + 2, at[1] - 2);
      });
      medir('rotacionar', (e) => {
        const r = tool('rotate', e.env);
        clickAt(r, at[0], at[1]);
        clickAt(r, at[0] + 1, at[1]);
        expect(r.type?.('90')).toBe(true);
      });
      medir('espelhar', (e) => {
        const m = tool('mirror', e.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0], at[1] + 1);
      });
      medir('matriz', (e) => {
        e.options.arrayKind = 'linear';
        e.options.arrayCount = 3;
        const a = tool('array', e.env);
        clickAt(a, at[0], at[1]);
        clickAt(a, at[0] + 2, at[1]);
      });
      medir('alinhar', (e, s) => {
        e.options.alignPrefer = 'eixos';
        const a = tool('align', e.env);
        clickAt(a, 20, 3);
        clickAt(a, at[0], at[1]);
        expect(comp({ store: s }, n.id).y, `alinhar ${n.id}`).toBeCloseTo(3, 6);
      });
      const clip = clipboardFrom(base, [n.id])!;
      expect(clip, `copiar área ${n.id}`).toBeDefined();
      setPasteClip(clip);
      medir('colar', (e) => {
        const c = tool('paste', e.env);
        c.move(P(8, 8));
        c.click(P(8, 8));
      });
      medir('colar em níveis', (_e, s) => {
        const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
        expect(multi.componentIds?.lv_1).toHaveLength(1);
        s.exec(multi.command);
      });
      medir('apagar', (_e, s) => {
        s.exec({ type: 'deleteElements', ids: [n.id] });
        expect(s.project.elements[n.id]).toBeUndefined();
      });
      medir('desfazer/refazer apagar', (_e, s) => {
        s.exec({ type: 'deleteElements', ids: [n.id] });
        expect(s.project.elements[n.id]).toBeUndefined();
        s.undo();
        expect(isComponent(s.project.elements[n.id])).toBe(true);
        s.redo();
        expect(s.project.elements[n.id]).toBeUndefined();
        s.undo();
        expect(isComponent(s.project.elements[n.id])).toBe(true);
      });
    }

    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(3000);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(
      `[fluidez/novos-031] 300 existentes + ralo/caixa/prumada: ${tempos.length} operações, total ${total.toFixed(1)} ms; inserir/selecionar/mouse e cada ferramenta do Modificar por elemento; recálculos dos existentes: ${espiao.novosResolvidos.filter((id) => ids.includes(id)).length}`,
    );
  }, 120_000);

  it('as ferramentas do Modificar ativam e desativam sem recalcular os 300 existentes', () => {
    const { ctx, ids } = cenario();
    const e = ambiente(ctx.store.project);
    for (const n of NOVOS) {
      e.env.setSelection([n.id]);
      zera();
      for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
        const t = createTool(id, e.env);
        t.start();
        t.cancel?.();
      }
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), n.id).toEqual([]);
    }
  });
});
