import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  estatisticasSimbolosConjunto,
  resolverComponente,
  zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Fluidez da entrada de energia e medição na planta (ficha elet-medicao): 300 peças de 10 famílias com símbolo 2D
 * não recalculam o desenho do conjunto nem a resolução dos outros componentes por quadro; mover, inserir, excluir,
 * desfazer e refazer tocam só no elemento alterado. Cenário grande e teto de tempo folgado.
 */

const PECAS = [
  ['fam_caixa_medicao', 'mono'],
  ['fam_disjuntor_entrada', 'bi'],
  ['fam_caixa_inspecao_aterramento', 'padrao'],
  ['fam_haste_aterramento', 'padrao'],
  ['fam_eletroduto_entrada_pontalete', 'padrao'],
  ['fam_eletroduto_entrada_curva', 'padrao'],
  ['fam_eletroduto_entrada_ponteira', 'padrao'],
  ['fam_caixa_passagem_entrada', 'cp150'],
  ['fam_medidor', 'dn20'],
  ['fam_quadro_geral', 'dn20'],
] as const;
const TOTAL = 300;

function componente(id: string, familyId: string, typeId: string, i: number): Component {
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: i + 1,
    x: (i % 25) + 0.5, y: Math.floor(i / 25) + 0.5, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const p = createEmptyProject('fluidez-elet-medicao-planta');
  p.componentFamilies = {};
  for (const [id] of PECAS) p.componentFamilies[id] = structuredClone(familiaDaBiblioteca(id) as Familia);
  for (let i = 0; i < TOTAL; i++) {
    const [familyId, typeId] = PECAS[i % PECAS.length]!;
    p.elements[`c${i}`] = componente(`c${i}`, familyId, typeId, i);
  }
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez da entrada de energia e medição na planta: 300 peças', () => {
  it('planta não recalcula por quadro; mover/inserir/excluir/desfazer tocam só no alvo', () => {
    const s = new ProjectStore(projeto());
    const conjunto = conjuntoPadraoDoPrograma();

    const tInicial = performance.now();
    const inicial = ops(s.project, conjunto);
    const msInicial = performance.now() - tInicial;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(300);

    zerarEstatisticasSimbolosConjunto();
    const tQuente = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const quente = performance.now() - tQuente;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    const refs = new Map<string, ReturnType<typeof resolverComponente>>();
    for (let i = 0; i < TOTAL; i++) {
      const c = s.project.elements[`c${i}`] as Component;
      refs.set(`c${i}`, resolverComponente(s.project, c));
    }
    const antes = new Map(Array.from({ length: TOTAL }, (_, i) => [`c${i}`, s.project.elements[`c${i}`] as Component]));

    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, conjunto);
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    for (let i = 1; i < TOTAL; i++) {
      expect(s.project.elements[`c${i}`]).toBe(antes.get(`c${i}`));
      expect(resolverComponente(s.project, s.project.elements[`c${i}`] as Component)).toBe(refs.get(`c${i}`));
    }

    zerarEstatisticasSimbolosConjunto();
    const tIns = performance.now();
    const [f2, t2] = PECAS[2]!;
    s.exec({ type: 'addComponent', component: componente('cNova', f2, t2, TOTAL) });
    ops(s.project, conjunto);
    const msIns = performance.now() - tIns;
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    expect(resolverComponente(s.project, s.project.elements.cNova as Component)).toBe(refs.get('c2'));

    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'deleteElements', ids: ['cNova'] });
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    zerarEstatisticasSimbolosConjunto();
    s.undo();
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    s.redo();
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);

    console.log(
      `[fluidez] planta 300 entrada/medição: inicial ${msInicial.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, ` +
      `mover ${msMove.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`,
    );
    expect(msInicial).toBeLessThan(8000);
    expect(quente).toBeLessThan(1000);
    expect(msMove).toBeLessThan(4000);
    expect(msIns).toBeLessThan(4000);
  }, 60_000);
});
