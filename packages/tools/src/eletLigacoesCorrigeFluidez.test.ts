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
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

const espiao = vi.hoisted(() => ({
  corposDoNivel: 0,
  pegadas: 0,
  caixasLocais: 0,
  caixas: 0,
  resolucoes: 0,
  malhas: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
}));
const resolucoesVistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => {
      espiao.corposDoNivel++;
      return m.corposDoNivel(...a);
    },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => {
      espiao.caixasLocais++;
      return m.caixaLocalDoComponente(...a);
    },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!resolucoesVistas.has(r)) {
        resolucoesVistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
  };
});

/* Famílias com ligações corrigidas (ficha elet-ligacoes-corrige) nas ferramentas do Modificar e em cenário grande. */

const NOVOS: ReadonlyArray<readonly [string, string, string | null]> = [
  ['chuveiro elétrico', 'fam_chuveiro_eletrico', 'padrao'],
  ['disjuntor de entrada', 'fam_disjuntor_entrada', 'bi'],
  ['haste de aterramento', 'fam_haste_aterramento', 'padrao'],
  ['placa de saída', 'fam_inc_placa_saida', 'p300'],
  ['placa de extintor', 'fam_inc_placa_extintor', 'padrao'],
  ['placa de hidrante', 'fam_inc_placa_hidrante', 'padrao'],
  ['placa de alarme', 'fam_inc_placa_alarme', 'padrao'],
  ['placa de seta', 'fam_inc_placa_seta', 'p300'],
  ['detector de fumaça', 'fam_inc_detector_fumaca', 'dn20'],
  ['detector de temperatura', 'fam_inc_detector_temperatura', 'dn20'],
  ['acionador manual', 'fam_inc_acionador_manual', 'dn20'],
  ['avisador sonoro', 'fam_inc_avisador_sonoro', 'dn20'],
  ['central de alarme', 'fam_inc_central_alarme', 'dn20'],
  ['bloco de emergência', 'fam_inc_bloco_emergencia', 'dn20'],
  ['luminária linear', 'fam_luminaria_linear', 'dn20'],
  ['luminária de teto', 'fam_luminaria_teto', 'plafon30'],
  ['spot de embutir', 'fam_luz_spot_embutir', null],
  ['plafon redondo', 'fam_luz_plafon', null],
  ['pendente cúpula', 'fam_luz_pendente', null],
  ['arandela de parede', 'fam_luz_arandela', null],
  ['luminária de piso', 'fam_luz_piso', null],
  ['painel LED', 'fam_luz_painel_led', null],
  ['fita LED', 'fam_luz_fita_led', null],
  ['lustre', 'fam_luz_lustre', null],
  ['quadro de distribuição', 'fam_quadro_distribuicao', 'quadro12'],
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

function novo(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, levelId = 'lv_0'): void {
  garanteFamilia(ctx, familiaId);
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId,
      x, y, z: 0, rotation: 0, mirrored: false, mark: id,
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
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

describe('famílias com ligações corrigidas nas ferramentas do Modificar', () => {
  for (const [nome, familiaId, tipoId] of NOVOS) {
    it(`${nome}: mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar`, () => {
      const ctx = makeEnv();
      ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
      novo(ctx, 'c0', familiaId, tipoId, 1, 2);
      ctx.env.setSelection(['c0']);

      const mover = tool('move', ctx.env);
      clickAt(mover, 1, 2);
      clickAt(mover, 2, 3);
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 2, y: 3 });
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 2 });

      const girar = tool('rotate', ctx.env);
      clickAt(girar, 0, 0);
      clickAt(girar, 1, 0);
      expect(girar.type?.('90')).toBe(true);
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(0, 6);

      const espelhar = tool('mirror', ctx.env);
      clickAt(espelhar, 0, 0);
      clickAt(espelhar, 0, 1);
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(true);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(false);

      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      const antesMatriz = componentes(ctx.store.project).length;
      const matriz = tool('array', ctx.env);
      clickAt(matriz, 1, 2);
      clickAt(matriz, 3, 2);
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz);

      const copiar = tool('copy', ctx.env);
      clickAt(copiar, 1, 2);
      clickAt(copiar, 4, 2);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      const clip = clipboardFrom(ctx.store.project, ['c0'])!;
      expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
      expect(clip.components).toHaveLength(1);
      setPasteClip(clip);
      const colar = tool('paste', ctx.env);
      colar.move(P(5, 6));
      expect(colar.preview().length).toBeGreaterThan(0);
      colar.click(P(5, 6));
      expect(componentes(ctx.store.project)).toHaveLength(2);
      expect(componentes(ctx.store.project).find((c) => c.id !== 'c0')!.familyId).toBe(familiaId);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
      ctx.store.exec(alinhado.command);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
      ctx.store.exec(multi.command);
      expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
      ctx.store.undo();

      ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
      ctx.env.options().alignPrefer = 'eixos';
      const alinhar = tool('align', ctx.env);
      clickAt(alinhar, 2, 3);
      clickAt(alinhar, 1, 2);
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
      expect(comp(ctx.store.project, 'c0').x).toBeCloseTo(1, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(2, 6);

      ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
    });
  }
});

function cenarioGrande(n = 300): Ctx {
  const p = createEmptyProject('preventivo-realista-grande');
  const familias: Record<string, Familia> = {};
  for (const [, id] of NOVOS) if (!familias[id]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < n; i++) {
    const [, familyId, tipoId] = NOVOS[i % NOVOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez das famílias com ligações corrigidas em cenário grande (300 componentes)', () => {
  it('selecionar, ativar/desativar ferramenta, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: 300 }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(performance.now() - tSel).toBeLessThan(4000);

    ctx.env.setSelection(['c0']);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = createTool(id, ctx.env);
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
    const aquecimento = tool('move', ctx.env);
    aquecimento.move?.(P(1, 1));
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
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    expect([...new Set(espiao.resolvidos.filter((id) => id !== 'c0'))]).toEqual([]);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(5000);

    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    zera();
    select.move(P(3, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    zera();
    novo(ctx, 'cNovo', 'fam_chuveiro_eletrico', 'padrao', 50, 50);
    select.move(P(3, 1));
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    expect(espiao.pegadas).toBeLessThanOrEqual(1);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });

    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });

    ctx.store.undo();
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] elet-ligacoes-corrige 300 no Modificar: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar altera só o alvo e não toca nos outros 299', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const referencias = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number, number]> = [];

    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      contagens.push([nome, espiao.novasResolucoes, espiao.novosResolvidos.filter((id) => id !== 'c0').length]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, c0Mudou: depois.elements.c0 !== antes.elements.c0 };
    };

    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, 1, 1); clickAt(t, 1.5, 1.5); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, 1, 1); clickAt(t, 3, 1); });
    expect(r.novos).toHaveLength(1);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, 1, 1); clickAt(t, 3, 1); });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, 1, 1); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, 'c0').y).toBeCloseTo(3, 6);
    s.undo();

    const clip = clipboardFrom(s.project, ['c0'])!;
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(8, 8)); t.click(P(8, 8)); });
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
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(5000);
    for (const [nome, resolucoes, outros] of contagens) {
      expect(resolucoes, `${nome}: resolveu demais`).toBeLessThanOrEqual(50);
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar 300 peças elet-ligacoes-corrige: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/alvos alheios por ferramenta: ${contagens.map(([n, r, o]) => `${n} ${r}/${o}`).join(', ')}`);
  }, 60_000);
});
