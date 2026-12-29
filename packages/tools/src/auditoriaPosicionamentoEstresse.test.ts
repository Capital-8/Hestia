import { describe, expect, it, vi } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0, caixasLocais: 0, caixas: 0, resolucoes: 0, malhas: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => { espiao.resolucoes++; return m.resolverComponente(...a); },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => { espiao.malhas++; return m.malhaDoComponente(...a); },
  };
});

/*
 * Estresse leve de seleção e da aba Modificar: 500 pontos elétricos + 300 etiquetas em 3 níveis. Confere que mover,
 * copiar, rotacionar, espelhar, alinhar e deslocar em lote (Mover de seleção múltipla) funcionam sem tocar nos outros
 * elementos e sem estourar o orçamento de CPU. O mesmo roteiro mede o commit base.
 */

const FAMILIAS = [
  'fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luminaria_plafon_redondo',
  'fam_inc_placa_saida', 'fam_inc_detector_fumaca', 'fam_inc_extintor_pqs', 'fam_caixa_4x2', 'fam_tomada_piso',
] as const;
const NIVEIS = ['lv_0', 'lv_1', 'lv_2'] as const;

function cenario(): Project {
  const p = createEmptyProject('estresse-eletrico-modificar');
  p.levels.push(makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6.2 }));
  const fams: Record<string, Familia> = {};
  for (const id of FAMILIAS) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    fams[id] = structuredClone(f);
  }
  p.componentFamilies = fams;
  let order = 1;
  for (const lv of NIVEIS) {
    const anel = [{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 14 }, { x: 0, y: 14 }];
    anel.forEach((a, i) => {
      const w = makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b: anel[(i + 1) % 4]!, height: 2.8 });
      p.elements[w.id] = { ...w, order: order++ };
    });
  }
  const wAlt = makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 20, y: 3 }, height: 2.8 });
  p.elements.wAlt = { ...wAlt, order: order++ };
  for (let i = 0; i < 500; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    const familyId = FAMILIAS[i % FAMILIAS.length]!;
    const f = fams[familyId]!;
    const c: Component = {
      id: `c${i}`, kind: 'component', familyId, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: lv,
      order: order++, x: 1 + (k % 12) * 1.0, y: 1 + Math.floor(k / 12) * 1.0, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
    p.elements[c.id] = c;
  }
  for (const lv of NIVEIS) {
    const nivel = p.levels.find((l) => l.id === lv)!;
    nivel.texts = Array.from({ length: 100 }, (_, i) => ({
      id: `t_${lv}_${i}`, at: { x: 1 + (i % 10) * 1.2, y: 1 + Math.floor(i / 10) * 1.1 }, text: `E${i}`, height: 2.5, rotation: 0,
    }));
  }
  return p;
}

function zera(): void {
  espiao.corposDoNivel = 0; espiao.pegadas = 0; espiao.caixasLocais = 0; espiao.caixas = 0; espiao.resolucoes = 0; espiao.malhas = 0;
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

describe('estresse de seleção e Modificar: 500 pontos + 300 etiquetas em 3 níveis', () => {
  it('selecionar e todas as ferramentas do Modificar dentro do orçamento, sem recalcular os outros', () => {
    const store = new ProjectStore(cenario());
    const ctx = makeEnv(store);
    const p = store.project;
    expect(Object.values(p.elements).filter((e) => e.kind === 'component')).toHaveLength(500);
    expect(NIVEIS.reduce((s, lv) => s + (p.levels.find((l) => l.id === lv)?.texts?.length ?? 0), 0)).toBe(300);

    // Seleção por clique e por janela (índice espacial, sem refazer pegada dos 500).
    const select = tool('select', ctx.env);
    zera();
    const tSel = performance.now();
    select.move(P(1.04, 1.01));
    select.down?.(P(1.04, 1.01));
    select.up?.(P(1.04, 1.01));
    expect(ctx.sel()).toContain('c0');
    select.move(P(0.5, 0.5));
    select.down?.(P(0.5, 0.5));
    select.drag?.(P(2.5, 1.5));
    select.up?.(P(2.5, 1.5));
    expect(ctx.sel()).toContain('c0');
    const msSel = performance.now() - tSel;
    expect(espiao.pegadas).toBeLessThanOrEqual(2);

    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, alvoIds: string[], f: () => void): void => {
      const antes = new Map(Object.entries(store.project.elements));
      const textosAntes = store.project.levels.map((l) => l.texts);
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      for (const [id, el] of antes) {
        if (alvoIds.includes(id)) continue;
        expect(store.project.elements[id], `${nome} mexeu em ${id}`).toBe(el);
      }
      expect(store.project.levels.map((l) => l.texts)).toEqual(textosAntes);
    };

    ctx.env.setSelection(['c0']);
    medir('mover', ['c0'], () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1.04, 1.01);
      clickAt(t, 1.54, 1.01);
    });
    expect(comp(store.project, 'c0').x).toBeCloseTo(1.5, 6);
    store.undo();

    ctx.env.setSelection(['c0']);
    medir('copiar', ['c0'], () => {
      const t = tool('copy', ctx.env);
      clickAt(t, 1.04, 1.01);
      clickAt(t, 3.04, 1.01);
    });
    expect(Object.values(store.project.elements).filter((e) => e.kind === 'component')).toHaveLength(501);
    store.undo();

    ctx.env.setSelection(['c0']);
    medir('rotacionar', ['c0'], () => {
      const t = tool('rotate', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 1, 0);
      expect(t.type?.('90')).toBe(true);
    });
    expect(comp(store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
    store.undo();

    ctx.env.setSelection(['c0']);
    medir('espelhar', ['c0'], () => {
      const t = tool('mirror', ctx.env);
      clickAt(t, 0, 0);
      clickAt(t, 0, 1);
    });
    expect(comp(store.project, 'c0').mirrored).toBe(true);
    store.undo();

    ctx.env.options().alignPrefer = 'eixos';
    medir('alinhar', ['c0'], () => {
      const t = tool('align', ctx.env);
      clickAt(t, -0.5, 3);
      clickAt(t, 1.04, 1.01);
    });
    expect(comp(store.project, 'c0').y).toBeCloseTo(3, 6);
    store.undo();

    // Deslocar em lote: Mover com seleção múltipla de 5 pontos do nível 0.
    const lote = ['c0', 'c3', 'c6', 'c9', 'c12'];
    ctx.env.setSelection(lote);
    const xAntes = new Map(lote.map((id) => [id, comp(store.project, id).x]));
    medir('deslocar em lote', lote, () => {
      const t = tool('move', ctx.env);
      clickAt(t, 1.04, 1.01);
      clickAt(t, 1.54, 1.01);
    });
    for (const id of lote) expect(comp(store.project, id).x).toBeCloseTo((xAntes.get(id) ?? 0) + 0.5, 6);
    store.undo();

    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse] seleção ${msSel.toFixed(1)} ms; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    expect(msSel).toBeLessThan(3_000);
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(3_000);
    expect(espiao.corposDoNivel).toBeLessThanOrEqual(1);
  }, 120_000);
});
