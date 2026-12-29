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
import { clipboardFrom, copyableIds } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  novasResolucoes: 0,
  resolvidos: [] as string[],
  novosResolvidos: [] as string[],
  caixasLocais: 0,
  pegadas: 0,
  caixas: 0,
  corposDoNivel: 0,
}));
const vistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!vistas.has(r)) {
        vistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => {
      espiao.caixasLocais++;
      return m.caixaLocalDoComponente(...a);
    },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => {
      espiao.corposDoNivel++;
      return m.corposDoNivel(...a);
    },
  };
});

const FAMILIAS = [
  'fam_lampada',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_calha_t8',
  'fam_luminaria_forro_modular',
] as const;
const TOTAL = 300;

type Ctx = ReturnType<typeof makeEnv>;

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

function zera(): void {
  espiao.resolucoes = 0;
  espiao.novasResolucoes = 0;
  espiao.resolvidos = [];
  espiao.novosResolvidos = [];
  espiao.caixasLocais = 0;
  espiao.pegadas = 0;
  espiao.caixas = 0;
  espiao.corposDoNivel = 0;
}

function cenarioGrande(): Ctx {
  const p = createEmptyProject('fix-soquete-grande');
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  // Alvo das ferramentas do Modificar: lâmpada T8 600 em (1; 1), longe do spot s0 de (3; 3).
  p.elements.c0 = {
    id: 'c0', kind: 'component', familyId: 'fam_lampada', typeId: 't8_600', levelId: 'lv_0', order: 1,
    x: 1, y: 1, z: 2.4, rotation: 0, mirrored: false, mark: 'c0',
  };
  p.elements.s0 = {
    id: 's0', kind: 'component', familyId: 'fam_luminaria_spot_embutido', typeId: 'dn20', levelId: 'lv_0', order: 2,
    x: 3, y: 3, z: 0, rotation: 0, mirrored: false, mark: 's0',
  };
  let order = 3;
  for (let i = 0; i < TOTAL - 2; i++) {
    const familyId = FAMILIAS[i % FAMILIAS.length]!;
    const f = familias[familyId]!;
    const id = `c${i + 1}`;
    p.elements[id] = {
      id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: 'lv_0', order: order++,
      x: 20 + (i % 20) * 3, y: 20 + Math.floor(i / 20) * 3, z: familyId === 'fam_lampada' ? 2.4 : 0,
      rotation: 0, mirrored: false, mark: id,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez da ficha elet-fix-soquete em cenário grande', () => {
  it('prévia de A60 perto de spot GU10 e inserção no vazio não resolvem as outras 299 peças; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Object.keys(ctx.store.project.elements);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    ctx.options.componentFamilyId = 'fam_lampada';
    ctx.options.componentTypeId = 'a60_led';
    ctx.options.caixaNoForro = false;
    const t = tool('component', ctx.env);
    zera();
    const t0 = performance.now();
    // Spot s0 em (3; 3): soquete em (3,045; 3,045; 2,5); 20 prévias ao redor.
    for (let k = 0; k < 20; k++) t.move(P(3.045 + (k % 5) * 0.01, 3.045));
    const msPrevia = performance.now() - t0;
    expect(espiao.novasResolucoes).toBeLessThanOrEqual(3);
    expect(espiao.novosResolvidos.filter((id) => id !== 'preview' && id !== 's0')).toEqual([]);
    expect(msPrevia).toBeLessThan(2000);

    // Inserção no vazio (90; 90) sem forro: A60 fica apoiada no piso e nenhum outro componente é recalculado.
    const outrosAntes = ids.map((id) => structuredClone(comp(ctx.store.project, id)));
    zera();
    const tInserir = performance.now();
    t.click(P(90, 90));
    const msInserir = performance.now() - tInserir;
    const nova = componentes(ctx.store.project).find((c) => c.familyId === 'fam_lampada' && !ids.includes(c.id))!;
    expect(nova.z).toBe(0);
    expect(ids.map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(espiao.novosResolvidos.filter((id) => id !== 'preview' && id !== nova.id)).toEqual([]);
    expect(espiao.novasResolucoes).toBeLessThanOrEqual(3);
    expect(msInserir).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] fix-soquete: prévia A60 perto de spot GU10 em 20 movimentos ${msPrevia.toFixed(1)} ms, inserir solta ${msInserir.toFixed(1)} ms, novas resoluções ${espiao.novasResolucoes}`);
  }, 60_000);

  it('selecionar, ativar/desativar, mover e cada ferramenta do Modificar na T8 só tocam o alvo e contam poucos recálculos', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const ids = Object.values(s.project.elements).filter(isComponent).map((c) => c.id);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const select = tool('select', ctx.env);
    select.move(P(1.001, 1.001));
    select.move(P(1, 1));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1.0 + (k % 5) * 0.001, 1.0));
    const msSel = performance.now() - tSel;
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(msSel).toBeLessThan(2000);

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

    const idsAntes = ids.filter((id) => id !== 'c0');
    const referenciasOutros = new Map(idsAntes.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      contagens.push([nome, espiao.corposDoNivel, espiao.novasResolucoes]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, c0Mudou: depois.elements.c0 !== antes.elements.c0 };
    };

    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 1.5, 1.5);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    });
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
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => {
      const t = tool('array', ctx.env);
      clickAt(t, 1, 1);
      clickAt(t, 3, 1);
    });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 3);
      clickAt(t, 1, 1);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    const clip = clipboardFrom(s.project, ['c0'])!;
    expect(copyableIds(s.project, ['c0'])).toEqual(['c0']);
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(80, 80));
      t.click(P(80, 80));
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

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: ['c0'] }));
    expect(r.novos).toEqual([]);
    s.undo();
    expect(isComponent(s.project.elements.c0)).toBe(true);

    for (const id of idsAntes) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referenciasOutros.get(id));
    for (const id of ids) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    for (const [nome, corpos, novas] of contagens) {
      expect(corpos, `${nome}: corpos do nível`).toBeLessThanOrEqual(1);
      expect(novas, `${nome}: resoluções novas`).toBeLessThanOrEqual(4);
    }
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] fix-soquete Modificar ${TOTAL} itens (T8 alvo): seleção ${msSel.toFixed(1)} ms; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] fix-soquete resoluções/corpos por ferramenta: ${contagens.map(([n, c, r]) => `${n} ${r}/${c}`).join(', ')}`);
  }, 60_000);
});
