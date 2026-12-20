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
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Fluidez da ficha 031 (tubo-divisao-auto): auto-divisão em projeto grande. A prévia do Tubo não recalcula os outros elementos a cada
 * quadro; inserir um trecho (mesmo dividido em segmentos) não recalcula os outros; selecionar, mover, copiar, colar, girar, espelhar,
 * matriz, alinhar, colar em níveis e apagar funcionam nos elementos novos e só tocam no alvo.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
  pegadas: 0,
}));
const resolucoesVistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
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

const ALVOS: ReadonlyArray<readonly [string, string, string]> = [
  ['esgoto PVC cortado', 'fam_pvc_esgoto_tubo_corte', 'dn100'],
  ['eletroduto rígido cortado', 'fam_eletrica_tubo_corte', 'dn25'],
  ['eletrocalha perfilada', 'fam_eletrocalha_perfurada_reta', 'c100x50'],
  ['duto redondo', 'fam_duto_redondo', 'd200'],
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
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId, x, y, z: 0, rotation: 0, mirrored: false, mark: id },
  });
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
  espiao.pegadas = 0;
}

function cenarioGrande(): Ctx {
  const p = createEmptyProject('tubo-divisao-grande');
  const familias: Record<string, Familia> = {};
  for (const [, id] of ALVOS) if (!familias[id]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const [, familiaId, tipoId] = ALVOS[i % ALVOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('tubos e dutos divididos automaticamente nas ferramentas do Modificar', () => {
  for (const [nome, familiaId, tipoId] of ALVOS) {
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

      const girar = tool('rotate', ctx.env);
      clickAt(girar, 0, 0);
      clickAt(girar, 1, 0);
      expect(girar.type?.('90')).toBe(true);
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
      ctx.store.undo();

      const espelhar = tool('mirror', ctx.env);
      clickAt(espelhar, 0, 0);
      clickAt(espelhar, 0, 1);
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(true);
      ctx.store.undo();

      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      const antesMatriz = componentes(ctx.store.project).length;
      const matriz = tool('array', ctx.env);
      clickAt(matriz, 1, 2);
      clickAt(matriz, 3, 2);
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
      ctx.store.undo();

      const copiar = tool('copy', ctx.env);
      clickAt(copiar, 1, 2);
      clickAt(copiar, 4, 2);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();

      const clip = clipboardFrom(ctx.store.project, ['c0'])!;
      expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
      setPasteClip(clip);
      const colar = tool('paste', ctx.env);
      colar.move(P(5, 6));
      expect(colar.preview().length).toBeGreaterThan(0);
      colar.click(P(5, 6));
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();

      ctx.store.exec(pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!.command);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      ctx.store.exec(pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!.command);
      expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
      ctx.store.undo();
      ctx.env.setSelection(['c0']);

      ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
      ctx.env.options().alignPrefer = 'eixos';
      const alinhar = tool('align', ctx.env);
      clickAt(alinhar, 2, 3);
      clickAt(alinhar, 1, 2);
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(2, 6);

      ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
    });
  }
});

describe('fluidez da auto-divisão em projeto grande (300 elementos)', () => {
  it('selecionar, ativar ferramentas e prévia do Tubo por 30 quadros não recalcula os outros; inserir longo divide e não toca nos 300', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: 300 }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(espiao.pegadas).toBe(0);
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

    // Prévia do Tubo longe dos elementos existentes: 30 quadros com pontos diferentes não recalculam os 300 elementos.
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    const tubo = tool('tubo', ctx.env);
    clickAt(tubo, 100, 100);
    tubo.move(P(100.1, 100));
    tubo.preview();
    zera();
    const tPrevia = performance.now();
    for (let k = 1; k <= 30; k++) {
      tubo.move(P(100 + k * 0.1, 100 + k * 0.02));
      tubo.preview();
    }
    const msPrevia = performance.now() - tPrevia;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msPrevia).toBeLessThan(4000);

    // Inserir um trecho de 7 m: dividido em 2 segmentos + luva, sem recalcular os 300 existentes.
    const antes = ctx.store.project;
    const refsAntes = new Map(ids.map((id) => [id, resolverComponente(antes, comp(antes, id))]));
    zera();
    const tInserir = performance.now();
    tubo.move(P(107, 100));
    tubo.click(P(107, 100));
    const msInserir = performance.now() - tInserir;
    expect(componentes(ctx.store.project).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte' && c.id !== 'c0')).toHaveLength(2);
    expect(componentes(ctx.store.project).filter((c) => c.familyId.endsWith('_luva'))).toHaveLength(1);
    for (const id of ids) expect(ctx.store.project.elements[id]).toBe(antes.elements[id]);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(refsAntes.get(id));
    expect(msInserir).toBeLessThan(4000);

    zera();
    ctx.store.undo();
    expect(componentes(ctx.store.project).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte' && c.id !== 'c0')).toHaveLength(0);
    expect(ctx.store.project.elements.c0).toBe(antes.elements.c0);
    ctx.store.redo();

    console.log(`[fluidez] tubo-divisao-auto 300 elementos: prévia ${msPrevia.toFixed(1)} ms, inserir 7 m ${msInserir.toFixed(1)} ms`);
  }, 60_000);

  it('cada ferramenta do Modificar no cenário grande altera só o alvo e não recalcula os outros 299', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    ctx.env.setSelection(['c0']);
    const aquecimento = tool('move', ctx.env);
    aquecimento.move?.(P(1, 1));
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
    r = medir('rotacionar', () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    });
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
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    for (const [nome, resolucoes, outros] of contagens) {
      expect(resolucoes, `${nome}: resolveu demais`).toBeLessThanOrEqual(50);
      expect(outros, `${nome}: recalculou outro elemento`).toBe(0);
    }
    console.log(`[fluidez] Modificar 300 elementos tubo-divisao-auto: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] resoluções/alvos alheios: ${contagens.map(([n, r, o]) => `${n} ${r}/${o}`).join(', ')}`);
  }, 60_000);
});
