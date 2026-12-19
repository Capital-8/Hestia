import { describe, expect, it, vi } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type ModuloQuadro,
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
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => { espiao.malhas++; return m.malhaDoComponente(...a); },
  };
});

/*
 * Quadro de distribuição real por dentro nas ferramentas do Modificar e em cenário grande (300 caixas + 100 luminárias
 * + quadros): cada ferramenta altera só o alvo, preserva a lista `modulos` e não recalcula os demais componentes.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, circuitoId: 'c1' },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
];

type Ctx = ReturnType<typeof makeEnv>;

function garanteFamilia(ctx: Ctx, familiaId: string): Familia {
  const existente = ctx.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function novo(contexto: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, extra: Partial<Component> = {}): void {
  garanteFamilia(contexto, familiaId);
  contexto.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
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

describe('quadro de distribuição nas ferramentas do Modificar', () => {
  it('mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar preservam os módulos', () => {
    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
    novo(ctx, 'q0', ID_QUADRO_ELETRICO, 'dn20', 1, 2, { modulos: MODULOS, values: { mostrarInterior: true, modulosDIN: 8, montagem: 'embutir' } });
    ctx.env.setSelection(['q0']);

    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 2);
    clickAt(mover, 2, 3);
    expect(comp(ctx.store.project, 'q0')).toMatchObject({ x: 2, y: 3, modulos: MODULOS });
    ctx.store.undo();
    expect(comp(ctx.store.project, 'q0')).toMatchObject({ x: 1, y: 2 });

    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    clickAt(girar, 1, 0);
    expect(girar.type?.('90')).toBe(true);
    expect(comp(ctx.store.project, 'q0').rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(comp(ctx.store.project, 'q0').modulos).toEqual(MODULOS);
    ctx.store.undo();

    const espelhar = tool('mirror', ctx.env);
    clickAt(espelhar, 0, 0);
    clickAt(espelhar, 0, 1);
    expect(comp(ctx.store.project, 'q0').mirrored).toBe(true);
    expect(comp(ctx.store.project, 'q0').modulos).toEqual(MODULOS);
    ctx.store.undo();

    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    const antesMatriz = componentes(ctx.store.project).length;
    const matriz = tool('array', ctx.env);
    clickAt(matriz, 1, 2);
    clickAt(matriz, 3, 2);
    expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
    for (const c of componentes(ctx.store.project)) expect(c.modulos).toEqual(MODULOS);
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(antesMatriz);

    const copiar = tool('copy', ctx.env);
    clickAt(copiar, 1, 2);
    clickAt(copiar, 4, 2);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    expect(componentes(ctx.store.project).find((c) => c.id !== 'q0')!.modulos).toEqual(MODULOS);
    ctx.store.undo();

    const clip = clipboardFrom(ctx.store.project, ['q0'])!;
    expect(copyableIds(ctx.store.project, ['q0'])).toEqual(['q0']);
    expect(clip.components?.[0]?.modulos).toEqual(MODULOS);
    setPasteClip(clip);
    const colar = tool('paste', ctx.env);
    colar.move(P(5, 6));
    expect(colar.preview().length).toBeGreaterThan(0);
    colar.click(P(5, 6));
    expect(componentes(ctx.store.project)).toHaveLength(2);
    expect(componentes(ctx.store.project).find((c) => c.id !== 'q0')!.modulos).toEqual(MODULOS);
    ctx.store.undo();

    const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
    ctx.store.exec(alinhado.command);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    expect(componentes(ctx.store.project).find((c) => c.id !== 'q0')!.modulos).toEqual(MODULOS);
    ctx.store.undo();

    const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
    ctx.store.exec(multi.command);
    const noNivel = componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1');
    expect(noNivel).toHaveLength(1);
    expect(noNivel[0]!.modulos).toEqual(MODULOS);
    ctx.store.undo();

    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
    ctx.env.options().alignPrefer = 'eixos';
    const alinhar = tool('align', ctx.env);
    clickAt(alinhar, 2, 3);
    clickAt(alinhar, 1, 2);
    expect(comp(ctx.store.project, 'q0').y).toBeCloseTo(3, 6);
    expect(comp(ctx.store.project, 'q0').modulos).toEqual(MODULOS);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'q0').y).toBeCloseTo(2, 6);

    ctx.store.exec({ type: 'deleteElements', ids: ['q0'] });
    expect(ctx.store.project.elements.q0).toBeUndefined();
    ctx.store.undo();
    expect(comp(ctx.store.project, 'q0').modulos).toEqual(MODULOS);
    expect(resolverComponente(ctx.store.project, comp(ctx.store.project, 'q0')).erros).toEqual([]);
  });

  it('a chave dos módulos entra no cache de resolução: mover o quadro não refaz a resolução dos outros', () => {
    const ctx = makeEnv();
    novo(ctx, 'q0', ID_QUADRO_ELETRICO, 'dn20', 1, 2, { modulos: MODULOS, values: { mostrarInterior: true, modulosDIN: 8 } });
    novo(ctx, 'q1', ID_QUADRO_ELETRICO, 'dn20', 4, 2, { modulos: MODULOS.slice(0, 2), values: { mostrarInterior: true, modulosDIN: 8 } });
    const antes = resolverComponente(ctx.store.project, comp(ctx.store.project, 'q1'));
    zera();
    ctx.env.setSelection(['q0']);
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 2);
    clickAt(mover, 1.5, 2.5);
    expect(espiao.resolvidos).not.toContain('q1');
    expect(resolverComponente(ctx.store.project, comp(ctx.store.project, 'q1'))).toBe(antes);
  });
});

function cenarioGrande(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('quadro-grande');
  const familias: Record<string, Familia> = {};
  for (const id of [ID_QUADRO_ELETRICO, 'fam_caixa_4x2', 'fam_luminaria_plafon_redondo']) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const largura = 90;
  const altura = 75;
  const anel = [{ x: 0, y: 0 }, { x: largura, y: 0 }, { x: largura, y: altura }, { x: 0, y: altura }];
  anel.forEach((a, i) => {
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % 4]!, locationLine: 'finishInterior' }), order: order++ } as Wall;
  });
  let i = 0;
  const ids: string[] = [];
  const add = (familiaId: string, extra: Partial<Component> = {}): void => {
    const id = `c${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    };
    ids.push(id);
    i += 1;
  };
  for (let k = 0; k < 300; k++) add('fam_caixa_4x2');
  for (let k = 0; k < 100; k++) add('fam_luminaria_plafon_redondo');
  for (let k = 0; k < 8; k++) add(ID_QUADRO_ELETRICO, { modulos: MODULOS, values: { mostrarInterior: k === 0, modulosDIN: 8 } });
  return { ctx: makeEnv(new ProjectStore(p)), ids };
}

describe('fluidez do quadro em cenário grande (300 caixas + 100 luminárias + 8 quadros)', () => {
  it('selecionar, ativar/desativar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const { ctx, ids } = cenarioGrande();
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + (k % 5) * 0.01, 1));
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
    expect(espiao.resolvidos).toEqual([]);

    ctx.env.setSelection(['c0']);
    const outrosAntes = ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    clickAt(mover, 1.2, 1.1);
    const msMove = performance.now() - tMove;
    expect(espiao.corposDoNivel).toBeLessThanOrEqual(1);
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(5000);
    ctx.store.undo();

    const antesInserir = new Map(ids.map((id) => [id, comp(ctx.store.project, id)]));
    zera();
    novo(ctx, 'cNovo', ID_QUADRO_ELETRICO, 'dn20', 50, 50, { modulos: MODULOS, values: { mostrarInterior: true, modulosDIN: 8 } });
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });
    for (const id of ids) expect(comp(ctx.store.project, id)).toBe(antesInserir.get(id));
    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] quadro 300 caixas + 100 luminárias + 8 quadros: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(ids).toHaveLength(408);
  }, 60_000);

  it('cada ferramenta do Modificar altera só o alvo e não refaz a resolução dos outros 407', () => {
    const { ctx, ids } = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const alvo = 'c400'; // um dos quadros do cenário
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== alvo);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; alvoMudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, alvoMudou: depois.elements[alvo] !== antes.elements[alvo] };
    };
    const compAlvo = comp(s.project, alvo);
    const x0 = compAlvo.x;
    const y0 = compAlvo.y;

    ctx.env.setSelection([alvo]);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 0.5, y0 + 0.5); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, alvo).modulos).toEqual(MODULOS);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(1);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, x0, y0); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, alvo).y).toBeCloseTo(3, 6);
    s.undo();

    const clip = clipboardFrom(s.project, [alvo])!;
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 60)); t.click(P(80, 60)); });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements[alvo])).toBe(true);

    for (const id of ids.slice(1)) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar quadro em cenário 408: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 60_000);
});
