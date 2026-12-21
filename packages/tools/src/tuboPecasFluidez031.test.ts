import { describe, expect, it, vi } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import { extremosDoTubo } from './tuboGeometria.ts';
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
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Fluidez da ficha tubo-pecas-automaticas (031): 30 trechos seguidos e cena grande (centenas de elementos) contando recálculos.
 * Nada de varredura nova por movimento do mouse; inserir, selecionar, mover e cada ferramenta do Modificar nos elementos novos
 * não recalcula os existentes.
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

const AGUA = 'fam_tubo_agua_fria';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const extremosParaMedida = (p: Project, e: Component) => extremosDoTubo(p, e);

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

/** Projeto com `qtd` trechos mistos (metade água fria, metade esgoto) longe da origem. */
function cenarioMisto(qtd = 300): { ctx: ReturnType<typeof makeEnv>; ids: string[]; p: Project } {
  const p = createEmptyProject('tubo-pecas-300');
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

describe('fluidez: 30 trechos seguidos com luva automática', () => {
  it('desenhar 30 trechos seguidos e mover o mouse na prévia não recalcula os trechos existentes e fica no teto', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.say = () => {};
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
    const t = tool('tubo', ctx.env);

    // Emulação da varredura antiga (sem índice/cache) sobre os trechos já criados, para registrar o "antes".
    const inicioAntes = performance.now();
    clickAt(t, 0, 0);
    for (let i = 1; i <= 30; i++) clickAt(t, i, 0);
    const msAntes = performance.now() - inicioAntes;

    const tubos = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => c.familyId === AGUA);
    const luvas = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => c.familyId === 'fam_agua_fria_luva');
    expect(tubos).toHaveLength(30);
    expect(luvas).toHaveLength(29);
    const ids = Object.values(ctx.store.project.elements).filter(isComponent).map((c) => c.id);

    t.cancel();
    const t2 = tool('tubo', ctx.env);
    // Aquece os índices uma vez (uma passada só) e mede 30 quadros de prévia seguintes.
    clickAt(t2, 0, 10);
    t2.move(P(1, 10.02));
    t2.preview();
    zera();
    const inicioDepois = performance.now();
    for (let k = 0; k < 30; k++) {
      t2.move(P(1 + (k % 10) * 0.1, 10 + Math.floor(k / 10) * 0.1 + 0.02));
      t2.preview();
    }
    const msDepois = performance.now() - inicioDepois;
    expect(espiao.novasResolucoes).toBe(0);
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msAntes).toBeLessThan(15000);
    expect(msDepois).toBeLessThan(1500);
    console.log(`[fluidez] tubo-pecas 30 trechos seguidos: desenho ${msAntes.toFixed(1)} ms; 30 quadros de prévia ${msDepois.toFixed(1)} ms (resoluções dos existentes: 0)`);
  }, 60_000);
});

describe('fluidez: cena grande (300 existentes) com luva, redução e tê novos', () => {
  it('inserir, selecionar, mover e cada ferramenta do Modificar nos elementos novos não recalcula os 300 existentes', () => {
    const { ctx, ids } = cenarioMisto(300);
    ctx.env.say = () => {};
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';

    const t = tool('tubo', ctx.env);
    // Aquece os índices do projeto grande com o primeiro clique (sem gravar nada) e zera a contagem.
    clickAt(t, 0, 0);
    const antesInserir = ctx.store.project;
    zera();
    const tInserir0 = performance.now();
    // Cadeia curta no primeiro plano: luva (mesmo DN) e redução (DN 25 → 20); depois um tê no meio de outro trecho.
    clickAt(t, 1, 0);
    clickAt(t, 2, 0);
    opcoesTubo.dn = 20;
    clickAt(t, 3, 0);
    t.cancel();
    opcoesTubo.dn = 25;
    clickAt(t, 0, 5);
    clickAt(t, 4, 5);
    t.cancel();
    clickAt(t, 2, 5.01);
    clickAt(t, 2, 8);
    t.cancel();
    clickAt(t, 0, -5);
    clickAt(t, 1, -5);
    t.cancel();
    const msInserir = performance.now() - tInserir0;

    const novos = Object.keys(ctx.store.project.elements).filter((id) => !ids.includes(id) && !(id in antesInserir.elements));
    const luva = novos.find((id) => comp(ctx, id).familyId === 'fam_agua_fria_luva')!;
    const reducao = novos.find((id) => comp(ctx, id).familyId === 'fam_agua_fria_reducao')!;
    const te = novos.find((id) => comp(ctx, id).familyId === 'fam_agua_fria_te')!;
    const novoTubo = novos.find((id) => comp(ctx, id).familyId === AGUA && Math.abs(comp(ctx, id).y + 5) < 1e-6)!;
    expect([luva, reducao, te, novoTubo].every(Boolean)).toBe(true);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(antesInserir.elements[id]);
    expect(msInserir).toBeLessThan(1500);

    // Selecionar e passar o mouse sobre os elementos novos não recalcula os 300.
    const select = tool('select', ctx.env);
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) {
      select.move(P(1 + (k % 5) * 0.01, 0.01));
      select.move(P(2 + (k % 5) * 0.01, 5.01));
    }
    const msSel = performance.now() - tSel;
    expect(msSel).toBeLessThan(1500);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);

    // Antes/depois: emulação da varredura antiga (todos os trechos existentes a cada quadro) contra a prévia com índice/cache.
    const pGrande = ctx.store.project;
    const antes0 = performance.now();
    for (let k = 0; k < 30; k++) {
      for (const e of Object.values(pGrande.elements)) {
        if (isComponent(e) && (e.familyId === AGUA || e.familyId === ESGOTO)) extremosParaMedida(pGrande, e);
      }
    }
    const msAntes = performance.now() - antes0;
    const tp = tool('tubo', ctx.env);
    clickAt(tp, 0, 20);
    tp.move(P(1, 20.02));
    tp.preview();
    zera();
    const depois0 = performance.now();
    for (let k = 0; k < 30; k++) {
      tp.move(P(1 + (k % 10) * 0.1, 20 + Math.floor(k / 10) * 0.1 + 0.02));
      tp.preview();
    }
    const msDepois = performance.now() - depois0;
    expect(espiao.novasResolucoes).toBe(0);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msDepois).toBeLessThan(1500);
    tp.cancel();

    const refs = new Map(ids.map((id) => [id, ctx.store.project.elements[id]]));
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): void => {
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `${nome}: resolveu outro`).toEqual([]);
    };

    // Cada ferramenta do Modificar nos elementos novos (luva, redução, tê e o trecho novo).
    const alvos: Array<[string, string, [number, number]]> = [
      ['luva', luva, [1, 0]],
      ['redução', reducao, [2, 0]],
      ['tê', te, [2, 5]],
      ['trecho novo', novoTubo, [0.5, -5]],
    ];
    for (const [rotulo, id, at] of alvos) {
      ctx.env.setSelection([id]);
      medir(`mover ${rotulo}`, () => {
        const m = tool('move', ctx.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0] + 0.5, at[1] + 0.5);
      });
      expect(comp(ctx, id).y, `mover ${rotulo}`).not.toBe(at[1]);
      ctx.store.undo();

      ctx.env.setSelection([id]);
      medir(`copiar ${rotulo}`, () => {
        const c = tool('copy', ctx.env);
        clickAt(c, at[0], at[1]);
        clickAt(c, at[0] + 2, at[1]);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      medir(`rotacionar ${rotulo}`, () => {
        const r = tool('rotate', ctx.env);
        clickAt(r, at[0], at[1]);
        clickAt(r, at[0] + 1, at[1]);
        expect(r.type?.('90')).toBe(true);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      medir(`espelhar ${rotulo}`, () => {
        const e = tool('mirror', ctx.env);
        clickAt(e, at[0], at[1]);
        clickAt(e, at[0], at[1] + 1);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      medir(`matriz ${rotulo}`, () => {
        const a = tool('array', ctx.env);
        clickAt(a, at[0], at[1]);
        clickAt(a, at[0] + 2, at[1]);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      ctx.env.options().alignPrefer = 'eixos';
      medir(`alinhar ${rotulo}`, () => {
        const a = tool('align', ctx.env);
        clickAt(a, 20, 3);
        clickAt(a, at[0], at[1]);
      });
      expect(comp(ctx, id).y, `alinhar ${rotulo}`).toBeCloseTo(3, 6);
      ctx.store.undo();

      const clip = clipboardFrom(ctx.store.project, [id])!;
      expect(clip, `copiar área ${rotulo}`).toBeDefined();
      setPasteClip(clip);
      medir(`colar ${rotulo}`, () => {
        const c = tool('paste', ctx.env);
        c.move(P(8, 8));
        c.click(P(8, 8));
      });
      ctx.store.undo();

      medir(`colar em níveis ${rotulo}`, () => {
        const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
        expect(multi.componentIds?.lv_1).toHaveLength(1);
        ctx.store.exec(multi.command);
      });
      ctx.store.undo();

      medir(`apagar ${rotulo}`, () => ctx.store.exec({ type: 'deleteElements', ids: [id] }));
      expect(ctx.store.project.elements[id]).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements[id]), `desfazer apagar ${rotulo}`).toBe(true);
    }

    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(1500);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(`[fluidez] tubo-pecas cena 300+ (luva/redução/tê): varredura sem índice 30 quadros ${msAntes.toFixed(1)} ms; prévia com índice ${msDepois.toFixed(1)} ms; inserir ${msInserir.toFixed(1)} ms; ${tempos.length} operações do Modificar ${total.toFixed(1)} ms; selecionar 20 movimentos ${msSel.toFixed(1)} ms`);
  }, 120_000);

  it('as ferramentas do Modificar ativam e desativam sem recalcular os 300 existentes nem os novos', () => {
    const { ctx, ids } = cenarioMisto(300);
    ctx.env.options().componentFamilyId = AGUA;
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
