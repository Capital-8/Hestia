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

const FIXTURES = [
  'fam_luminaria_plafon_redondo',
  'fam_luz_plafon',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_forro_modular',
  'fam_caixa_octogonal',
  'fam_caixa_luminaria',
  'fam_luminaria_ponto_luz_teto',
] as const;
const TOTAL_FIX = 300;
const TOTAL_LAMP = 50;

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
  const p = createEmptyProject('elet-posicao-teto-grande');
  const familias: Record<string, Familia> = {};
  for (const id of [...FIXTURES, 'fam_lampada']) {
    if (!familias[id]) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  }
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < TOTAL_FIX; i++) {
    const familiaId = FIXTURES[i % FIXTURES.length]!;
    const f = familias[familiaId]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: f.tipoPadrao ?? null, levelId: 'lv_0',
      order: order++, x: i === 0 ? 2 : 10 + (i % 25) * 2, y: i === 0 ? 2 : 10 + Math.floor(i / 24) * 2, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  for (let i = 0; i < TOTAL_LAMP; i++) {
    const id = `l${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: 'fam_lampada', typeId: 'a60_led', levelId: 'lv_0',
      order: order++, x: 80 + (i % 10) * 2, y: 80 + Math.floor(i / 10) * 2, z: 0, rotation: 0, mirrored: false, mark: id,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez da ficha elet-posicao-teto em projeto grande', () => {
  it('prévia e inserção de lâmpada perto de uma luminária não resolvem as outras 349 peças; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: TOTAL_FIX + TOTAL_LAMP }, (_, i) => (i < TOTAL_FIX ? `c${i}` : `l${i - TOTAL_FIX}`));
    const outrosAntes = ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)));
    // Aquece as resoluções existentes (a prova de fluidez é sobre novas resoluções durante o cursor e o clique).
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    ctx.options.componentFamilyId = 'fam_lampada';
    ctx.options.componentTypeId = 'a60_led';
    ctx.options.caixaNoForro = false;
    const t = tool('component', ctx.env);
    zera();
    const t0 = performance.now();
    // O alvo c0 é o plafon redondo em (2; 2), soquete horizontal em (2,096; 2,15; 2,55).
    for (let k = 0; k < 20; k++) t.move(P(2.15 + (k % 5) * 0.01, 2.15));
    const msPrevia = performance.now() - t0;
    expect(espiao.novasResolucoes).toBeLessThanOrEqual(3);
    expect(espiao.novosResolvidos.filter((id) => id !== 'preview' && id !== 'c0')).toEqual([]);
    expect(msPrevia).toBeLessThan(2000);
    t.click(P(2.15, 2.15));
    const lampada = componentes(ctx.store.project).find((c) => c.familyId === 'fam_lampada' && !ids.includes(c.id))!;
    expect(lampada.x).toBeCloseTo(2.096, 6);
    expect(lampada.y).toBeCloseTo(2.15, 6);
    expect(lampada.z).toBeCloseTo(2.55, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] elet-posicao-teto: prévia da lâmpada em 20 movimentos ${msPrevia.toFixed(1)} ms, novas resoluções ${espiao.novasResolucoes}`);
  }, 60_000);

  it('prévia da peça de forro (origem no centro) não recalcula as outras 349; inserir, selecionar, mover e cada ferramenta do Modificar só toca o alvo', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    const select = tool('select', ctx.env);
    select.move(P(2.04, 2.02));
    select.move(P(2.02, 2.02));
    select.move(P(2.04, 2.02));
    select.move(P(2.02, 2.02));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(2.02 + (k % 5) * 0.002, 2.02));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(performance.now() - tSel).toBeLessThan(2000);

    ctx.env.setSelection(['c0']);
    select.down?.(P(2.04, 2.02));
    select.up?.(P(2.04, 2.02));
    expect(ctx.sel()).toContain('c0');
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      zera();
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
      expect(espiao.pegadas, id).toBe(0);
      expect(espiao.caixas, id).toBe(0);
      expect(espiao.caixasLocais, id).toBe(0);
    }

    // Prévia da peça de forro centrada perto de c0: só a família em inserção é resolvida nova.
    ctx.options.componentFamilyId = 'fam_luminaria_forro_modular';
    ctx.options.componentTypeId = null;
    zera();
    const tIns = tool('component', ctx.env);
    const tPrev = performance.now();
    for (let k = 0; k < 15; k++) tIns.move(P(4 + (k % 5) * 0.01, 2));
    const msPrev = performance.now() - tPrev;
    expect(espiao.novasResolucoes).toBeLessThanOrEqual(2);
    expect(espiao.novosResolvidos.filter((id) => id !== 'preview')).toEqual([]);
    expect(msPrev).toBeLessThan(2000);
    tIns.click(P(4, 2));
    const novo = componentes(s.project).find((c) => c.familyId === 'fam_luminaria_forro_modular' && !/^c\d+$/.test(c.id))!;
    expect(novo.x).toBeCloseTo(3.7, 6);
    expect(novo.y).toBeCloseTo(1.7, 6);

    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const referencias = new Map(Array.from({ length: TOTAL_FIX }, (_, i) => [`c${i}`, resolverComponente(s.project, comp(s.project, `c${i}`))]));
    const tempos: Array<[string, number]> = [];
    const contagens: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      contagens.push([nome, espiao.novasResolucoes]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, c0Mudou: depois.elements.c0 !== antes.elements.c0 };
    };

    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => {
      const t = tool('move', ctx.env);
      clickAt(t, 2, 2);
      clickAt(t, 2.5, 2.5);
    });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 2, 2);
      clickAt(t, 4, 2);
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
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('espelhar', () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(r.c0Mudou).toBe(true);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => {
      const t = tool('array', ctx.env);
      clickAt(t, 2, 2);
      clickAt(t, 4, 2);
    });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => {
      const t = tool('align', ctx.env);
      clickAt(t, 20, 3);
      clickAt(t, 2, 2);
    });
    expect(r.c0Mudou).toBe(true);
    s.undo();

    const clip = clipboardFrom(s.project, ['c0'])!;
    expect(copyableIds(s.project, ['c0'])).toEqual(['c0']);
    setPasteClip(clip);
    r = medir('colar', () => {
      const t = tool('paste', ctx.env);
      t.move(P(8, 8));
      t.click(P(8, 8));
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

    for (let i = 1; i < TOTAL_FIX; i++) expect(resolverComponente(s.project, comp(s.project, `c${i}`))).toBe(referencias.get(`c${i}`));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    for (const [nome, novas] of contagens) expect(novas, `${nome}: resoluções novas`).toBeLessThanOrEqual(4);
    expect(espiao.novasResolucoes).toBeLessThanOrEqual(4);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] elet-posicao-teto Modificar 350 itens: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    console.log(`[fluidez] elet-posicao-teto novas resoluções por ferramenta: ${contagens.map(([n, c]) => `${n} ${c}`).join(', ')}`);
  }, 60_000);
});
