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
 * Ficha elet-lampadas (0.3.1): fluidez na planta das luminárias alteradas (plafon redondo, spot embutido, arandela,
 * fita linear, calha T8 e forro modular) com 300 componentes. O desenho reutiliza o conjunto de símbolos em cache; mover,
 * inserir, excluir, desfazer e refazer tocam só no alvo e não recalculam os demais.
 */

const MISTOS: ReadonlyArray<readonly [string, string]> = [
  ['fam_luminaria_plafon_redondo', 'dn20'],
  ['fam_luminaria_spot_embutido', 'dn20'],
  ['fam_luminaria_arandela', 'dn20'],
  ['fam_luminaria_linear', 'dn20'],
  ['fam_luminaria_calha_t8', 't8_1x1200'],
  ['fam_luminaria_forro_modular', 'mod600'],
];
const TOTAL = 300;

function componente(id: string, i: number): Component {
  const [familyId, typeId] = MISTOS[i % MISTOS.length]!;
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: i + 1,
    x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const p = createEmptyProject('fluidez-elet-lampadas-planta');
  p.componentFamilies = Object.fromEntries([...new Set(MISTOS.map(([id]) => id))].map((id) => [id, structuredClone(familiaDaBiblioteca(id) as Familia)]));
  for (let i = 0; i < TOTAL; i++) p.elements[`c${i}`] = componente(`c${i}`, i);
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez na planta das luminárias alteradas: 300 componentes', () => {
  it('planta não recalcula por quadro; mover/inserir/excluir/desfazer/refazer tocam só no alvo; teto folgado', () => {
    const s = new ProjectStore(projeto());
    const conjunto = conjuntoPadraoDoPrograma();
    const tInicial = performance.now();
    const inicial = ops(s.project, conjunto);
    const msInicial = performance.now() - tInicial;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(TOTAL);

    zerarEstatisticasSimbolosConjunto();
    const tQuente = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const msQuente = performance.now() - tQuente;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });
    expect(msQuente).toBeLessThan(1000);

    const refs = new Map<string, ReturnType<typeof resolverComponente>>();
    for (let i = 0; i < TOTAL; i++) refs.set(`c${i}`, resolverComponente(s.project, s.project.elements[`c${i}`] as Component));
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
    expect(msMove).toBeLessThan(4000);

    zerarEstatisticasSimbolosConjunto();
    const tIns = performance.now();
    s.exec({ type: 'addComponent', component: componente('cNova', 1) });
    ops(s.project, conjunto);
    const msIns = performance.now() - tIns;
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    expect(resolverComponente(s.project, s.project.elements.cNova as Component)).toBe(refs.get('c1'));
    expect(msIns).toBeLessThan(4000);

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
      `[fluidez] planta 300 luminárias alteradas: inicial ${msInicial.toFixed(1)} ms, 20 quadros ${msQuente.toFixed(1)} ms, ` +
      `mover ${msMove.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`,
    );
    expect(msInicial).toBeLessThan(8000);
  }, 60_000);
});
