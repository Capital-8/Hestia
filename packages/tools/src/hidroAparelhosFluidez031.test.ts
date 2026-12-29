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
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { tubosDoDominio } from './tuboGeometria.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Fluidez da ficha hidro-aparelhos (031): cena grande (300 trechos existentes) contando recálculos (`resolverComponente`
 * devolvendo resolução nova, a mesma contagem dos outros testes de fluidez). Inserir o aparelho, ligar todas as portas
 * (ramal novo com peças), selecionar e cada ferramenta do Modificar nos elementos novos não recalcula os 300 existentes;
 * teto de tempo folgado por operação.
 */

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

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

function comp(ctx: { store: ProjectStore }, id: string): Component {
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

/** Projeto com 300 trechos de esgoto distantes e um tubo DN 50 perto de onde o vaso será inserido. */
function cenarioGrande(qtd = 300): { ctx: ReturnType<typeof makeEnv>; ids: string[]; p: Project } {
  const p = createEmptyProject('hidro-aparelhos-300');
  const fams: Record<string, Familia> = {};
  for (const id of [VASO, ESGOTO]) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    fams[id] = structuredClone(f);
  }
  p.componentFamilies = fams;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < qtd; i++) {
    const x = (i % 20) * 2;
    const y = 100 + Math.floor(i / 20) * 2;
    const c = trechoDeTubo([x, y, 0.5], [x + 1, y, 0.5], { id: ESGOTO }, 100, { id: `t${i}`, levelId: 'lv_0' });
    if (!c) throw new Error('trecho nulo');
    p.elements[c.id] = { ...c, id: `t${i}`, mark: `t${i}`, order: order++ };
    ids.push(`t${i}`);
  }
  const alvo = trechoDeTubo([4, -5, 0], [7, -5, 0], { id: ESGOTO }, 50, { id: 'alvo', levelId: 'lv_0' });
  if (!alvo) throw new Error('alvo nulo');
  p.elements[alvo.id] = { ...alvo, order: order++ };
  return { ctx: makeEnv(new ProjectStore(p)), ids, p };
}

describe('fluidez: aparelhos sanitários e ramal novo em cena de 300 elementos', () => {
  it('inserir, ligar todas as portas, selecionar e cada ferramenta do Modificar não recalcula os 300 existentes', () => {
    const { ctx, ids } = cenarioGrande(300);
    ctx.env.say = () => {};
    ctx.env.gridStep = () => 0.01;
    ctx.env.options().componentFamilyId = ESGOTO;
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });

    // Inserção do aparelho novo (comando de inserção) não resolve os 300 existentes.
    const antesInserir = ctx.store.project;
    zera();
    const tInserir0 = performance.now();
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'vs1', kind: 'component', familyId: VASO, typeId: 'vaso360', levelId: 'lv_0',
        x: 6, y: -5.6, z: 0, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1',
      },
    });
    const msInserir = performance.now() - tInserir0;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msInserir).toBeLessThan(1500);
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(antesInserir.elements[id]);

    // O índice por sistema já pode estar quente (aquecido uma vez, como na seleção/captura do editor).
    tubosDoDominio(ctx.store.project, 'esgoto');
    tubosDoDominio(ctx.store.project, 'agua_fria');
    zera();
    const tLigar = performance.now();
    const res = ligarTodasAsPortas(ctx.env, { ids: ['vs1'] });
    const msLigar = performance.now() - tLigar;
    expect(res, JSON.stringify(res)).toMatchObject({ ligadas: 1, pendentes: 1 });
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msLigar).toBeLessThan(3000);

    const novos = Object.keys(ctx.store.project.elements).filter((id) => id !== 'vs1' && id !== 'alvo' && !ids.includes(id) && isComponent(ctx.store.project.elements[id]));
    const teNovo = novos.find((id) => comp(ctx, id).familyId === 'fam_pvc_esgoto_te');
    // O ramal sai do aparelho em trechos verticais; o Modificar é medido num trecho deitado ao longo de x.
    const trechoNovo = novos.find((id) => {
      const c = comp(ctx, id);
      return c.familyId === ESGOTO && Math.abs(Math.sin(c.inclinacao?.[0] ?? 0)) > 0.99 && Math.abs(Math.sin(c.rotation)) < 0.01;
    });
    expect(teNovo, JSON.stringify(novos)).toBeDefined();
    expect(trechoNovo).toBeDefined();

    // Selecionar e passar o mouse sobre os elementos novos não recalcula os 300.
    const select = tool('select', ctx.env);
    zera();
    const tSel = performance.now();
    const alvosMouse = [comp(ctx, 'vs1'), comp(ctx, teNovo!), comp(ctx, trechoNovo!)];
    for (let k = 0; k < 24; k++) {
      const alvo = alvosMouse[k % alvosMouse.length]!;
      select.move(P(alvo.x + (k % 5) * 0.01, alvo.y + 0.01));
    }
    const msSel = performance.now() - tSel;
    expect(msSel).toBeLessThan(1500);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);

    const base = ctx.store.project;
    const refs = new Map(Object.entries(base.elements));
    const tempos: Array<[string, number]> = [];
    const tr = comp(ctx, trechoNovo!);
    const comprimentoM = Number(tr.values?.L ?? 0) / 1000;
    const meioTrecho: [number, number] = [tr.x + Math.cos(tr.rotation) * comprimentoM * 0.5, tr.y + Math.sin(tr.rotation) * comprimentoM * 0.5];
    const alvos: Array<[string, string, [number, number]]> = [
      ['vaso', 'vs1', [6, -5.6]],
      ['trecho do ramal', trechoNovo!, meioTrecho],
    ];

    for (const [rotulo, id, at] of alvos) {
      // Cada operação parte do mesmo projeto grande (cópia leve: os 300 existentes não mudam), sem depender do histórico.
      const medir = (nome: string, f: (e: ReturnType<typeof makeEnv>, s: ProjectStore) => void): void => {
        const s = new ProjectStore(base);
        const e = makeEnv(s);
        e.env.say = () => {};
        e.env.gridStep = () => 0.01;
        e.env.setSelection([id]);
        zera();
        const t0 = performance.now();
        f(e, s);
        tempos.push([`${nome} ${rotulo}`, performance.now() - t0]);
        expect(espiao.novosResolvidos.filter((x) => ids.includes(x)), `${nome} ${rotulo}: resolveu outro`).toEqual([]);
        for (const outro of ids) expect(s.project.elements[outro]).toBe(refs.get(outro));
      };

      medir('mover', (e, s) => {
        const m = tool('move', e.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0] + 0.5, at[1] + 0.5);
        const c = comp({ store: s }, id);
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
        expect(comp({ store: s }, id).y, `alinhar ${rotulo}`).toBeCloseTo(3, 6);
      });

      const clip = clipboardFrom(base, [id])!;
      expect(clip, `copiar área ${rotulo}`).toBeDefined();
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
        s.exec({ type: 'deleteElements', ids: [id] });
        expect(s.project.elements[id]).toBeUndefined();
      });

      medir('desfazer/refazer apagar', (_e, s) => {
        s.exec({ type: 'deleteElements', ids: [id] });
        expect(s.project.elements[id]).toBeUndefined();
        s.undo();
        expect(isComponent(s.project.elements[id])).toBe(true);
        s.redo();
        expect(s.project.elements[id]).toBeUndefined();
        s.undo();
        expect(isComponent(s.project.elements[id])).toBe(true);
      });
    }

    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(1500);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(`[fluidez] hidro-aparelhos 300 existentes + novo: inserir ${msInserir.toFixed(1)} ms; ligar todas ${msLigar.toFixed(1)} ms; selecionar 24 movimentos ${msSel.toFixed(1)} ms; ${tempos.length} operações do Modificar ${total.toFixed(1)} ms (recálculos dos existentes: 0)`);
  }, 120_000);

  it('as ferramentas do Modificar ativam e desativam sem recalcular os 300 existentes', () => {
    const { ctx, ids } = cenarioGrande(300);
    ctx.env.setSelection([ids[0]!]);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = createTool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
  });
});
