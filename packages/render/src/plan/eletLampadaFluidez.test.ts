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
 * Fluidez da lâmpada avulsa na planta: 300 lâmpadas misturando 6 tipos não recalculam o desenho do conjunto nem a
 * resolução dos demais por quadro; mover, inserir, excluir, desfazer e refazer tocam só no elemento alterado.
 */

const FAMILIA = 'fam_lampada';
const TIPOS = ['a60_led', 'gu10', 't8_1200', 'globo_g95_e27', 'par20_e27', 'fita_led_12v'] as const;
const TOTAL = 300;

function componente(id: string, i: number): Component {
  return {
    id, kind: 'component', familyId: FAMILIA, typeId: TIPOS[i % TIPOS.length]!, levelId: 'lv_0', order: i + 1,
    x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const p = createEmptyProject('fluidez-elet-lampada-planta');
  p.componentFamilies = { [FAMILIA]: structuredClone(familiaDaBiblioteca(FAMILIA) as Familia) };
  for (let i = 0; i < TOTAL; i++) p.elements[`c${i}`] = componente(`c${i}`, i);
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez da lâmpada avulsa na planta: 300 lâmpadas', () => {
  it('planta não recalcula por quadro; mover/inserir/excluir/desfazer tocam só no alvo', () => {
    const s = new ProjectStore(projeto());
    const conjunto = conjuntoPadraoDoPrograma();

    const tInicial = performance.now();
    const inicial = ops(s.project, conjunto);
    const msInicial = performance.now() - tInicial;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(TOTAL);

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
    s.exec({ type: 'addComponent', component: componente('cNova', 1) });
    ops(s.project, conjunto);
    const msIns = performance.now() - tIns;
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    expect(resolverComponente(s.project, s.project.elements.cNova as Component)).toBe(refs.get('c1'));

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
      `[fluidez] planta 300 lâmpadas: inicial ${msInicial.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, ` +
      `mover ${msMove.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`,
    );
    expect(msInicial).toBeLessThan(8000);
    expect(quente).toBeLessThan(1000);
    expect(msMove).toBeLessThan(4000);
    expect(msIns).toBeLessThan(4000);
  }, 60_000);
});
