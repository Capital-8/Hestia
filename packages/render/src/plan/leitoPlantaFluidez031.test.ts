import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, type Component, type Familia, type Project } from '@hestia/model';
import { estatisticasProjecaoPlanta, zerarEstatisticasProjecaoPlanta } from '@hestia/engine';
import { clickAt, makeEnv, P, tool } from '@hestia/tools/src/testEnv.ts';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Fluidez do leito de cabos na planta em cenário grande (300 peças): a silhueta com furos é calculada uma vez por
 * família/orientação e só transladada; mover, selecionar ou inserir não recalcula os outros. Teto de tempo folgado.
 */

const LEITOS = [
  'fam_leito_cabos_reta',
  'fam_leito_cabos_curva',
  'fam_leito_cabos_curva45',
  'fam_leito_cabos_te',
] as const;
const inclinacaoDe = (familiaId: string): [number, number] =>
  familiaId === 'fam_leito_cabos_reta' ? [Math.PI / 2, 0] : [Math.PI / 2, Math.PI / 2];

function ambiente() {
  const p: Project = createEmptyProject('leito-planta-fluidez');
  const familias: Record<string, Familia> = {};
  for (const id of LEITOS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const familiaId = LEITOS[i % LEITOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: 'c100x50', levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, inclinacao: inclinacaoDe(familiaId), mirrored: false, mark: `c${i}`,
    };
  }
  // Reusa o ambiente das ferramentas com um ProjectStore sobre o projeto montado acima.
  const env = makeEnv();
  for (const f of Object.values(familias)) env.store.exec({ type: 'upsertFamily', family: f });
  for (const e of Object.values(p.elements) as Component[]) env.store.exec({ type: 'addComponent', component: e });
  return env;
}

const opsDe = (p: Project) => componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 25 });

describe('fluidez do leito de cabos na planta (300 peças)', () => {
  it('desenhar, mover, selecionar, inserir, desfazer e refazer sem recalcular os outros; teto de tempo folgado', () => {
    const ctx = ambiente();
    const s = ctx.store;

    zerarEstatisticasProjecaoPlanta();
    const t0 = performance.now();
    const inicial = opsDe(s.project);
    const msFrio = performance.now() - t0;
    const frio = estatisticasProjecaoPlanta();
    expect(frio.calculos).toBe(4);
    expect(frio.acertos).toBe(296);
    expect(inicial.fills).toHaveLength(300);
    expect(inicial.fills.reduce((n, f) => n + f.polygons.reduce((m, poly) => m + poly.length - 1, 0), 0)).toBe(600);

    zerarEstatisticasProjecaoPlanta();
    const t1 = performance.now();
    for (let k = 0; k < 10; k++) opsDe(s.project);
    const msQuente = performance.now() - t1;
    expect(estatisticasProjecaoPlanta()).toEqual({ calculos: 0, acertos: 3000 });
    expect(msFrio).toBeLessThan(3000);
    expect(msQuente).toBeLessThan(3000);

    // Selecionar pelo clique: não recalcula a projeção dos demais.
    const select = tool('select', ctx.env);
    select.move(P(1.5, 1));
    select.down?.(P(1.5, 1));
    select.up?.(P(1.5, 1));
    expect(ctx.sel()).toContain('c0');
    zerarEstatisticasProjecaoPlanta();
    select.move(P(1.6, 1.1));
    expect(estatisticasProjecaoPlanta().calculos).toBe(0);

    // Mover o c0: a projeção translada pelo cache, os outros 299 não mudam.
    ctx.env.setSelection(['c0']);
    const antes = s.project;
    const outrosAntes = Object.fromEntries(Object.entries(antes.elements).filter(([id]) => id !== 'c0').map(([id, e]) => [id, e]));
    zerarEstatisticasProjecaoPlanta();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1.5, 1);
    clickAt(mover, 2.5, 1);
    const msMover = performance.now() - tMove;
    expect(isComponent(s.project.elements.c0)).toBe(true);
    expect((s.project.elements.c0 as Component).x).toBeGreaterThan(1.5);
    const c0Depois = structuredClone(s.project.elements.c0 as Component);
    opsDe(s.project);
    expect(estatisticasProjecaoPlanta()).toEqual({ calculos: 0, acertos: 300 });
    for (const [id, e] of Object.entries(outrosAntes)) expect(s.project.elements[id], id).toBe(e);
    expect(msMover).toBeLessThan(3000);

    // Inserir outro leito da mesma família/orientação reaproveita a silhueta já calculada.
    const antesInserir = s.project;
    zerarEstatisticasProjecaoPlanta();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_leito_cabos_reta', typeId: 'c100x50', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, inclinacao: [Math.PI / 2, 0], mirrored: false, mark: 'cNovo',
      },
    });
    const depoisInserir = s.project;
    for (const id of Object.keys(antesInserir.elements)) expect(depoisInserir.elements[id], id).toBe(antesInserir.elements[id]);
    opsDe(depoisInserir);
    expect(estatisticasProjecaoPlanta()).toEqual({ calculos: 0, acertos: 301 });

    // Desfazer/refazer preserva o desenho e a cache.
    s.undo();
    expect(s.project.elements.cNovo).toBeUndefined();
    zerarEstatisticasProjecaoPlanta();
    opsDe(s.project);
    expect(estatisticasProjecaoPlanta()).toEqual({ calculos: 0, acertos: 300 });
    s.undo();
    expect((s.project.elements.c0 as Component).x).toBeCloseTo(1, 6);
    s.redo();
    expect(s.project.elements.c0).toEqual(c0Depois);
    opsDe(s.project);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] leito planta 300 peças: frio ${msFrio.toFixed(1)} ms, 10x quente ${msQuente.toFixed(1)} ms, mover ${msMover.toFixed(1)} ms`);
  }, 60_000);
});
