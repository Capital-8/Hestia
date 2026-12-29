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
import { trechoEm } from './tuboTrecho.ts';
import { alignFeaturesAt } from './alignFeatures.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Fluidez da ficha hidro-conexoes (031), com as famílias reais do relatório (água fria soldável e esgoto PVC): projeto grande
 * de 300 trechos mistos; ativar/desativar ferramenta, prévia sob o cursor, inserir joelho 45°, redução e tê, selecionar (mouse,
 * clique e janela), mover, desfazer/refazer e cada ferramenta do Modificar nos elementos novos não recalcula os existentes.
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

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';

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

/** 300 trechos mistos (metade água fria soldável DN 25, metade esgoto PVC DN 50) longe da área de desenho [0, 0]–[14, 32]. */
function cenarioMisto(qtd = 300): { ctx: ReturnType<typeof makeEnv>; ids: string[]; p: Project } {
  const p = createEmptyProject('tubo-conexoes-300');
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
    const dn = agua ? 25 : 50;
    const x = (i % 20) * 2;
    const y = 100 + Math.floor(i / 20) * 2;
    const c = trechoDeTubo([x, y, 0.5], [x + 1, y, 0.5], { id: familia }, dn, { id: `t${i}`, levelId: 'lv_0' });
    if (!c) throw new Error('trecho nulo');
    p.elements[c.id] = { ...c, id: `t${i}`, mark: `t${i}`, order: order++ };
    ids.push(`t${i}`);
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids, p };
}

function prepararTubo(ctx: ReturnType<typeof makeEnv>): void {
  ctx.env.gridStep = () => 0.01;
  ctx.env.say = () => {};
  ctx.env.options().componentFamilyId = AGUA;
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
}

/** Desenha os casos da ficha em planta, longe dos 300 existentes: 45° (água/esgoto), reduções 25→20 e 50→100, e tê de esgoto. */
function desenharNovos(ctx: ReturnType<typeof makeEnv>): Record<string, string> {
  prepararTubo(ctx);
  const t = tool('tubo', ctx.env);
  clickAt(t, 0, 0);
  clickAt(t, 2, 0);
  clickAt(t, 4, 2);
  expect(ctx.store.project.elements).toBeDefined();
  t.cancel();

  // Redução de água 25 → 20, em dois trechos separados ligados pela ponta.
  clickAt(t, 10, 0);
  clickAt(t, 12, 0);
  t.cancel();
  opcoesTubo.dn = 20;
  clickAt(t, 12.01, 0.01);
  clickAt(t, 14, 0);
  t.cancel();

  // Esgoto DN 50: tê no meio de um trecho.
  opcoesTubo.dn = 50;
  ctx.env.options().componentFamilyId = ESGOTO;
  clickAt(t, 0, 10);
  clickAt(t, 4, 10);
  t.cancel();
  clickAt(t, 2, 10.01);
  clickAt(t, 2, 13);
  t.cancel();

  // Esgoto DN 50: joelho 45°.
  clickAt(t, 0, 20);
  clickAt(t, 2, 20);
  clickAt(t, 4, 22);
  t.cancel();

  // Esgoto 50 → 100: redução excêntrica.
  clickAt(t, 0, 30);
  clickAt(t, 2, 30);
  t.cancel();
  opcoesTubo.dn = 100;
  clickAt(t, 2.01, 30.01);
  clickAt(t, 4, 30);
  t.cancel();

  // Dois trechos novos soltos (sem ligação) para o Modificar nos tubos das duas famílias.
  opcoesTubo.dn = 25;
  ctx.env.options().componentFamilyId = AGUA;
  clickAt(t, 20, 0);
  clickAt(t, 22, 0);
  t.cancel();
  opcoesTubo.dn = 50;
  ctx.env.options().componentFamilyId = ESGOTO;
  clickAt(t, 20, 10);
  clickAt(t, 22, 10);
  t.cancel();

  const novos = Object.values(ctx.store.project.elements).filter(isComponent).filter((c) => !c.id.startsWith('t'));
  const porFam = (id: string): string => {
    const achado = novos.find((c) => c.familyId === id);
    if (!achado) throw new Error(`peça nova ausente: ${id}`);
    return achado.id;
  };
  return {
    joelho45Agua: porFam('fam_pvc_soldavel_joelho45'),
    reducaoAgua: porFam('fam_pvc_soldavel_luva_reducao'),
    teEsgoto: porFam('fam_pvc_esgoto_te'),
    joelho45Esgoto: porFam('fam_pvc_esgoto_joelho45'),
    reducaoEsgoto: porFam('fam_pvc_esgoto_reducao_excentrica'),
    tuboAgua: novos.find((c) => c.familyId === AGUA && Math.abs(c.x - 20) < 1e-6 && Math.abs(c.y) < 1e-6)?.id ?? '',
    tuboEsgoto: novos.find((c) => c.familyId === ESGOTO && Math.abs(c.x - 20) < 1e-6 && Math.abs(c.y - 10) < 1e-6)?.id ?? '',
    ramalEsgoto: novos.find((c) => c.familyId === ESGOTO && Math.abs(c.x - 2) < 0.01 && c.y > 10.01 && c.y < 13)?.id ?? '',
  };
}

describe('fluidez hidro-conexoes: 300 existentes, prévia, inserção e seleção', () => {
  it('ativar/desativar, prévia (30 quadros), inserir joelho 45°/redução/tê e selecionar não recalcula os 300 existentes', () => {
    const { ctx, ids } = cenarioMisto(300);
    prepararTubo(ctx);
    const select = tool('select', ctx.env);
    select.move(P(1, 100.02));

    // Ativar e desativar todas as ferramentas do menu Modificar não recalcula os 300.
    zera();
    const tAtivar0 = performance.now();
    for (const id of ['select', 'move', 'copy', 'rotate', 'mirror', 'array', 'align', 'offset', 'parallel', 'trim', 'joins', 'split', 'rehost', 'slope', 'attachroof', 'detachroof', 'detachall'] as const) {
      const t = createTool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    const msAtivar = performance.now() - tAtivar0;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msAtivar).toBeLessThan(3000);

    // Prévia sob o cursor: emulação da varredura antiga (sem índice) contra a prévia real com índice/cache.
    const pGrande = ctx.store.project;
    const antes0 = performance.now();
    for (let k = 0; k < 30; k++) {
      for (const e of Object.values(pGrande.elements)) {
        if (isComponent(e) && (e.familyId === AGUA || e.familyId === ESGOTO)) extremosDoTubo(pGrande, e);
      }
    }
    const msVarredura = performance.now() - antes0;

    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 50);
    t.move(P(1, 50.02));
    t.preview();
    zera();
    const tPrevia0 = performance.now();
    for (let k = 0; k < 30; k++) {
      t.move(P(1 + (k % 10) * 0.1, 50 + Math.floor(k / 10) * 0.1 + 0.02));
      t.preview();
    }
    const msPrevia = performance.now() - tPrevia0;
    expect(espiao.novasResolucoes).toBe(0);
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msPrevia).toBeLessThan(3000);
    t.cancel();

    // Inserir os casos novos no projeto grande: nenhum dos 300 é recalculado nem troca de objeto.
    const refs = new Map(ids.map((id) => [id, ctx.store.project.elements[id]]));
    zera();
    const tInserir0 = performance.now();
    const novos = desenharNovos(ctx);
    const msInserir = performance.now() - tInserir0;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    expect(msInserir).toBeLessThan(3000);
    expect(Object.values(novos).every(Boolean)).toBe(true);

    // Selecionar: passar o mouse, clique e janela nos elementos novos não recalcula os 300.
    const sel = tool('select', ctx.env);
    sel.move(P(1, 0.02));
    sel.move(P(2, 0.02));
    sel.move(P(12, 0.02));
    sel.move(P(2, 10.02));
    zera();
    const tSel0 = performance.now();
    for (let k = 0; k < 20; k++) {
      sel.move(P(1 + (k % 5) * 0.01, 0.02));
      sel.move(P(2 + (k % 5) * 0.01, 10.02));
    }
    sel.down?.(P(1, 0));
    sel.up?.(P(1, 0));
    expect(ctx.sel().length).toBeGreaterThanOrEqual(1);
    sel.move(P(-0.5, -0.5));
    sel.down?.(P(-0.5, -0.5));
    sel.drag?.(P(5, 14));
    sel.up?.(P(5, 14));
    expect(ctx.sel()).toContain(novos.joelho45Agua);
    expect(ctx.sel()).toContain(novos.teEsgoto);
    const msSel = performance.now() - tSel0;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msSel).toBeLessThan(3000);

    // Desfazer e refazer a última inserção (trecho solto de esgoto) preserva os 300.
    zera();
    ctx.store.undo();
    expect(ctx.store.project.elements[novos.tuboEsgoto!]).toBeUndefined();
    ctx.store.redo();
    expect(comp(ctx, novos.tuboEsgoto!).familyId).toBe(ESGOTO);
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);

    console.log(`[fluidez] hidro-conexoes 300 existentes: ativar/desativar 17 ferramentas ${msAtivar.toFixed(1)} ms; varredura sem índice 30 quadros ${msVarredura.toFixed(1)} ms; prévia com índice ${msPrevia.toFixed(1)} ms; inserir peças/trechos novos ${msInserir.toFixed(1)} ms; selecionar (mouse+clique+janela) ${msSel.toFixed(1)} ms`);
  }, 120_000);
});

/** Ponto de clique no alvo do Alinhar: no tubo, o próprio eixo; na peça, um ponto do corpo fora da captura dos tubos e mais perto dela. */
function pontoParaAlinhar(ctx: ReturnType<typeof makeEnv>, id: string, at: [number, number]): [number, number] {
  const c = comp(ctx, id);
  if (c.familyId === AGUA || c.familyId === ESGOTO) return at;
  const ux = Math.cos(c.rotation);
  const uy = Math.sin(c.rotation);
  const nx = -uy;
  const ny = ux;
  for (const sy of [0.075, -0.075]) {
    for (let sx = -0.74; sx <= 0.7401; sx += 0.01) {
      const p = { x: c.x + ux * sx + nx * sy, y: c.y + uy * sx + ny * sy };
      if (trechoEm(ctx.store.project, c.levelId, p, 0.06) !== null) continue;
      const primeiro = alignFeaturesAt({ project: ctx.store.project, levelId: c.levelId, at: p, metersPerPixel: 0.01, prefer: 'eixos', topFaces: true })[0];
      if (primeiro?.ownerId === id && primeiro.kind === 'eixoComponente') return [p.x, p.y];
    }
  }
  return at;
}

/**
 * Parede de referência paralela ao eixo do elemento `id`, deslocada 4 m na perpendicular: o Alinhar translada o elemento até o
 * eixo dela. Devolve o ponto do eixo da parede para o primeiro clique e a posição esperada do elemento depois do alinhamento.
 */
function paredeParalela(ctx: ReturnType<typeof makeEnv>, id: string): { ref: [number, number]; esperado: [number, number] } {
  const c = comp(ctx, id);
  const dx = Math.cos(c.rotation);
  const dy = Math.sin(c.rotation);
  const nx = -dy;
  const ny = dx;
  const w0 = { x: c.x + nx * 4, y: c.y + ny * 4 };
  const wid = `wRef_${id}`;
  ctx.store.exec({ type: 'addWall', wall: makeWall({ id: wid, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: w0.x - dx * 0.5, y: w0.y - dy * 0.5 }, b: { x: w0.x + dx * 0.5, y: w0.y + dy * 0.5 } }) as Wall });
  // O solveAlign translada o centro do componente até a reta da parede; para o tubo/peça a origem anda o mesmo vetor perpendicular.
  const signed = (w0.x - c.x) * nx + (w0.y - c.y) * ny;
  return { ref: [w0.x, w0.y], esperado: [c.x + nx * signed, c.y + ny * signed] };
}

describe('fluidez hidro-conexoes: cada ferramenta do Modificar nos elementos novos não recalcula os 300', () => {
  it('mover, copiar, colar, girar, espelhar, matriz, alinhar, colar em níveis e apagar (com desfazer/refazer)', () => {
    const { ctx, ids } = cenarioMisto(300);
    prepararTubo(ctx);
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const novos = desenharNovos(ctx);
    // Aquece o índice de captura/seleção com um primeiro movimento do Selecionar.
    const sel = tool('select', ctx.env);
    sel.move(P(1, 0.02));
    sel.move(P(2, 10.02));
    ctx.env.setSelection([ids[0]!]);
    const aquec = tool('move', ctx.env);
    aquec.move?.(P(1, 100));
    aquec.cancel?.();
    ctx.env.setSelection([]);

    const refs = new Map(ids.map((id) => [id, ctx.store.project.elements[id]]));
    const alvos: Array<[string, string, [number, number]]> = [
      ['joelho 45° água', novos.joelho45Agua!, [2, 0]],
      ['redução água 25x20', novos.reducaoAgua!, [12, 0]],
      ['tê esgoto', novos.teEsgoto!, [2, 10]],
      ['joelho 45° esgoto', novos.joelho45Esgoto!, [2, 20]],
      ['redução esgoto 100x50', novos.reducaoEsgoto!, [2, 30]],
      ['trecho novo de água', novos.tuboAgua!, [21, 0]],
      ['trecho novo de esgoto', novos.tuboEsgoto!, [21, 10]],
      ['ramal novo do tê', novos.ramalEsgoto!, [2, 11.5]],
    ];
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): void => {
      zera();
      const antes = ctx.store.project;
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = ctx.store.project;
      for (const id of ids) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `${nome}: resolveu outro`).toEqual([]);
    };

    for (const [rotulo, id, at] of alvos) {
      if (ctx.store.project.elements[id] === undefined) continue;

      ctx.env.setSelection([id]);
      medir(`mover ${rotulo}`, () => {
        const m = tool('move', ctx.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0] + 0.5, at[1] + 0.5);
      });
      expect(comp(ctx, id).y, `mover ${rotulo}`).not.toBe(at[1]);
      ctx.store.undo();

      ctx.env.setSelection([id]);
      const antesCopiar = Object.keys(ctx.store.project.elements).length;
      medir(`copiar ${rotulo}`, () => {
        const c = tool('copy', ctx.env);
        clickAt(c, at[0], at[1]);
        clickAt(c, at[0] + 2, at[1]);
      });
      expect(Object.keys(ctx.store.project.elements).length).toBeGreaterThan(antesCopiar);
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
      const pontoAlvo = pontoParaAlinhar(ctx, id, at);
      const { ref, esperado } = paredeParalela(ctx, id);
      medir(`alinhar ${rotulo}`, () => {
        const a = tool('align', ctx.env);
        clickAt(a, ref[0], ref[1]);
        clickAt(a, pontoAlvo[0], pontoAlvo[1]);
      });
      expect(comp(ctx, id).x, `alinhar ${rotulo} x`).toBeCloseTo(esperado[0], 4);
      expect(comp(ctx, id).y, `alinhar ${rotulo} y`).toBeCloseTo(esperado[1], 4);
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
      ctx.store.redo();
      expect(ctx.store.project.elements[id], `refazer apagar ${rotulo}`).toBeUndefined();
      ctx.store.undo();
    }

    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(refs.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(3000);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(`[fluidez] hidro-conexoes Modificar nos elementos novos (300 existentes + ${alvos.length} alvos): ${tempos.length} operações, soma ${total.toFixed(1)} ms; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 120_000);
});
