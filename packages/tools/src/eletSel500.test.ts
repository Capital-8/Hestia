import { describe, expect, it } from 'vitest';
import {
  ProjectStore, createEmptyProject, familiaDaBiblioteca, isComponent, makeLevel, makeWall,
  type Component, type Familia, type Id, type Project,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import {
  idsByFilter, idsOfComponentFamily, idsOfComponents, idsOfType, selectedTypeId,
} from './selectionFilters.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Seleção de 500 pontos elétricos (tomadas/interruptores/luminárias) em 3 níveis:
 * - janela, filtro de família/nível e Ctrl+A (no controlador) selecionam todos, sem teto artificial;
 * - as ferramentas do Modificar funcionam nos 500 selecionados dentro de orçamento de tempo e memória;
 * - a seleção de 50 itens continua igual (regressão).
 */

const FAMS = ['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luz_plafon'] as const;
const ORCAMENTO_MS = 1000;
const ORCAMENTO_MEM_MB = 200;

interface Cenario {
  store: ProjectStore;
  ids: Id[];
  porNivel: Record<Id, Id[]>;
}

function cenario(n = 500, distribuir = true): Cenario {
  const p = createEmptyProject('sel500');
  const families: Record<string, Familia> = {};
  for (const id of FAMS) families[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = families;
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }),
    makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6 }),
  ];
  const ids: Id[] = [];
  const porNivel: Record<Id, Id[]> = { lv_0: [], lv_1: [], lv_2: [] };
  for (let i = 0; i < n; i++) {
    const id = `t${i}`;
    const fam = FAMS[i % 3]!;
    const famDef = families[fam]!;
    const levelId = distribuir ? `lv_${i % 3}` : 'lv_0';
    const k = Math.floor(i / 3);
    p.elements[id] = {
      id, kind: 'component', familyId: fam, typeId: famDef.tipoPadrao ?? famDef.tipos[0]?.id ?? null,
      levelId, order: i + 1,
      x: 1 + (k % 25) * 0.6,
      y: 1 + Math.floor(k / 25) * 0.6 + (i % 3) * 0.2,
      z: 0, rotation: 0, mirrored: false, mark: id,
    };
    ids.push(id);
    porNivel[levelId]!.push(id);
  }
  return { store: new ProjectStore(p), ids, porNivel };
}

const comp = (p: Project, id: Id): Component => {
  const e = p.elements[id];
  if (!isComponent(e)) throw new Error(`componente ausente: ${id}`);
  return e;
};

function medir(nome: string, fn: () => void, tempos: Array<[string, number, number]>): void {
  const t0 = performance.now();
  const m0 = process.memoryUsage().heapUsed;
  fn();
  const ms = performance.now() - t0;
  const mb = Math.max(0, (process.memoryUsage().heapUsed - m0) / 1048576);
  tempos.push([nome, ms, mb]);
  expect(ms, `${nome}: tempo`).toBeLessThan(ORCAMENTO_MS);
  expect(mb, `${nome}: memória`).toBeLessThan(ORCAMENTO_MEM_MB);
}

describe('seleção de 500 pontos elétricos em 3 níveis', () => {
  it('a janela pega 500 pontos de uma vez e ignora os outros níveis', () => {
    const c = cenario(500, false);
    const ctx = makeEnv(c.store);
    const t = tool('select', ctx.env);
    const t0 = performance.now();
    t.move(P(-5, -5));
    t.down?.(P(-5, -5));
    t.drag?.(P(30, 30));
    t.up?.(P(30, 30));
    const ms = performance.now() - t0;
    expect(ctx.sel().filter((id) => c.ids.includes(id))).toHaveLength(500);
    expect(new Set(ctx.sel()).size).toBe(ctx.sel().length);
    expect(ms, 'janela de 500').toBeLessThan(2000);
    console.log(`[fluidez] janela 500 pontos: ${ms.toFixed(1)} ms`);
  });

  it('cada nível tem a sua janela e a soma dos três níveis dá 500 pontos', () => {
    const c = cenario(500, true);
    let total = 0;
    for (const levelId of ['lv_0', 'lv_1', 'lv_2'] as const) {
      const ctx = makeEnv(c.store, { levelId });
      const t = tool('select', ctx.env);
      t.move(P(-5, -5));
      t.down?.(P(-5, -5));
      t.drag?.(P(30, 30));
      t.up?.(P(30, 30));
      const doNivel = ctx.sel().filter((id) => c.porNivel[levelId]!.includes(id));
      expect(doNivel).toEqual(c.porNivel[levelId]);
      expect(ctx.sel().filter((id) => c.ids.includes(id))).toHaveLength(c.porNivel[levelId]!.length);
      total += doNivel.length;
    }
    expect(total).toBe(500);
  });

  it('o filtro de família/nível seleciona os 500 e o "Mesmo tipo" reconhece a família do componente', () => {
    const c = cenario(500, true);
    const p = c.store.project;
    const todos = idsByFilter(p, { families: [...FAMS], levels: ['lv_0', 'lv_1', 'lv_2'] });
    expect(todos).toEqual(c.ids);
    expect(idsOfComponents(p, { families: [...FAMS] })).toEqual(c.ids);
    expect(idsOfComponents(p, { levels: ['lv_1'] })).toEqual(c.porNivel.lv_1);
    expect(idsOfComponents(p, { families: ['fam_luz_plafon'], levels: ['lv_2'] }))
      .toEqual(c.porNivel.lv_2!.filter((id) => comp(p, id).familyId === 'fam_luz_plafon'));
    expect(idsOfComponentFamily(p, null, 'fam_tomada_2p_t').length).toBeGreaterThan(150);
    expect(selectedTypeId(p, [c.ids[0]!, c.ids[3]!])).toEqual({ typeId: 'fam_tomada_2p_t' });
    expect(idsOfType(p, 'lv_0', 'fam_tomada_2p_t')).toEqual(c.porNivel.lv_0!.filter((id) => comp(p, id).familyId === 'fam_tomada_2p_t'));
  });

  it('regressão: a seleção de 50 itens continua igual (janela, filtro e arrasto)', () => {
    const c = cenario(50, false);
    const ctx = makeEnv(c.store);
    const t = tool('select', ctx.env);
    t.move(P(-5, -5));
    t.down?.(P(-5, -5));
    t.drag?.(P(20, 20));
    t.up?.(P(20, 20));
    expect(ctx.sel().filter((id) => c.ids.includes(id))).toEqual(c.ids);
    expect(idsByFilter(c.store.project, { families: [...FAMS], levels: ['lv_0'] })).toEqual(c.ids);
    expect(idsOfComponentFamily(c.store.project, 'lv_0', 'fam_tomada_2p_t')).toHaveLength(c.ids.filter((id) => comp(c.store.project, id).familyId === 'fam_tomada_2p_t').length);

    ctx.env.setSelection(['t0']);
    const antes = Object.fromEntries(c.ids.map((id) => [id, comp(c.store.project, id)]));
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    clickAt(mover, 50, 50);
    expect(comp(c.store.project, 't0').x).toBeCloseTo(50, 6);
    expect(comp(c.store.project, 't0').y).toBeCloseTo(50, 6);
    for (const id of c.ids.slice(1)) expect(c.store.project.elements[id]).toBe(antes[id]);
    c.store.undo();
    expect(comp(c.store.project, 't0')).toMatchObject({ x: 1, y: 1 });
  });
});

describe('ferramentas do Modificar sobre os 500 selecionados', () => {
  it('mover, copiar, rotacionar, espelhar, alinhar, deslocar, apagar, desfazer e refazer', () => {
    const c = cenario(500, true);
    const s = c.store;
    const ctx = makeEnv(s);
    const tempos: Array<[string, number, number]> = [];
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -5, y: 3 }, b: { x: 80, y: 3 } }) });
    ctx.env.setSelection(c.ids);

    const antes = c.ids.map((id) => comp(s.project, id));
    const refs = new Map(c.ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const refPorConteudo = new Map<string, ReturnType<typeof resolverComponente>>();
    for (const id of c.ids) {
      const e = comp(s.project, id);
      refPorConteudo.set(`${e.familyId}|${e.typeId ?? ''}`, refs.get(id)!);
    }

    // Mover (os 500 selecionados)
    medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 1.5, 1.5);
    }, tempos);
    expect(comp(s.project, 't0')).toMatchObject({ x: 1.5, y: 1.5 });
    for (const id of c.ids) expect(resolverComponente(s.project, comp(s.project, id)), id).toBe(refs.get(id));
    for (let i = 0; i < c.ids.length; i++) {
      const id = c.ids[i]!;
      const a = antes[i]!;
      const b = comp(s.project, id);
      expect(b.x, id).toBeCloseTo(a.x + 0.5, 6);
      expect(b.y, id).toBeCloseTo(a.y + 0.5, 6);
    }
    // Desfazer e refazer (500 componentes de uma vez)
    medir('desfazer mover', () => s.undo(), tempos);
    expect(comp(s.project, 't0')).toMatchObject({ x: 1, y: 1 });
    for (const id of c.ids) expect(s.project.elements[id]).toEqual(antes[c.ids.indexOf(id)]);
    medir('refazer mover', () => s.redo(), tempos);
    expect(comp(s.project, 't0')).toMatchObject({ x: 1.5, y: 1.5 });
    s.undo();

    // Copiar (ferramenta) os 500
    ctx.env.setSelection(c.ids);
    medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    }, tempos);
    const aposCopia = Object.values(s.project.elements).filter(isComponent);
    expect(aposCopia).toHaveLength(1000);
    const copias = aposCopia.filter((e) => !c.ids.includes(e.id));
    expect(copias).toHaveLength(500);
    for (const copia of copias) expect(resolverComponente(s.project, copia)).toBe(refPorConteudo.get(`${copia.familyId}|${copia.typeId ?? ''}`));
    s.undo();
    expect(Object.values(s.project.elements).filter(isComponent)).toHaveLength(500);

    // Rotacionar os 500
    ctx.env.setSelection(c.ids);
    medir('rotacionar', () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    }, tempos);
    expect(comp(s.project, 't0').rotation).toBeCloseTo(Math.PI / 2, 6);
    for (const id of c.ids) expect(resolverComponente(s.project, comp(s.project, id))).toBe(refs.get(id));
    s.undo();
    expect(comp(s.project, 't0').rotation).toBeCloseTo(0, 6);

    // Espelhar os 500
    ctx.env.setSelection(c.ids);
    medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    }, tempos);
    expect(comp(s.project, 't0').mirrored).toBe(true);
    expect(comp(s.project, 't0').x).toBeCloseTo(-1, 6);
    for (const id of c.ids) expect(resolverComponente(s.project, comp(s.project, id))).toBe(refs.get(id));
    s.undo();
    expect(comp(s.project, 't0').mirrored).toBe(false);

    // Alinhar: referência na parede (y = 3), alvo no componente t0 entre os 500 selecionados
    ctx.env.setSelection(c.ids);
    ctx.options.alignPrefer = 'eixos';
    medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 3);
      clickAt(t, 1, 1);
    }, tempos);
    expect(comp(s.project, 't0').y).toBeCloseTo(3, 6);
    expect(ctx.sel()).toHaveLength(500);
    s.undo();
    expect(comp(s.project, 't0').y).toBeCloseTo(1, 6);

    // Deslocar (ferramenta Deslocar na parede, com os 500 selecionados ativos)
    ctx.env.setSelection(c.ids);
    ctx.options.offsetDistance = 0.5;
    ctx.options.offsetCopy = false;
    medir('deslocar', () => {
      const t = tool('offset', ctx.env);
      clickAt(t, 20, 3);
    }, tempos);
    const parede = s.project.elements.wAlt;
    expect(parede && 'b' in parede ? parede.b.y : 0).toBeCloseTo(3.5, 6);
    s.undo();

    // Apagar os 500
    ctx.env.setSelection(c.ids);
    medir('apagar', () => s.exec({ type: 'deleteElements', ids: c.ids }), tempos);
    expect(c.ids.every((id) => s.project.elements[id] === undefined)).toBe(true);
    expect(s.project.elements.wAlt).toBeDefined();
    medir('desfazer apagar', () => s.undo(), tempos);
    expect(c.ids.every((id) => isComponent(s.project.elements[id]))).toBe(true);
    medir('refazer apagar', () => s.redo(), tempos);
    expect(c.ids.every((id) => s.project.elements[id] === undefined)).toBe(true);
    s.undo();

    // A prancha/desenho não entra aqui: a seleção e as ferramentas não recalculam resolução dos 500.
    for (const [nome, ms, mb] of tempos) console.log(`[fluidez] 500 selecionados · ${nome}: ${ms.toFixed(1)} ms, ${mb.toFixed(1)} MB`);
  }, 120_000);
});
