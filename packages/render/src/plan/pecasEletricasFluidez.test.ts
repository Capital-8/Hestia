import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  PECAS_ELETRICAS,
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  estatisticasLegendaEletrica,
  legendaDaVista,
  type Component,
  type Familia,
  type Project,
  zerarEstatisticasLegendaEletrica,
} from '@hestia/model';
import {
  estatisticasSimbolosConjunto,
  malhaDoComponente,
  resolverComponente,
  zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Fluidez das peças elétricas novas: 500 pontos misturados (18 peças novas + 5 desenhos base/tipo dos interruptores) não
 * recalculam desenho de conjunto, legenda nem resolução 3D por quadro; mover, inserir, excluir, desfazer e refazer só
 * tocam no elemento alterado.
 */

const CONFIG: ReadonlyArray<readonly [string, string | null]> = [
  ['fam_interruptor_simples', 'simples'],
  ['fam_interruptor_simples', 'duplo'],
  ['fam_interruptor_simples', 'triplo'],
  ['fam_interruptor_paralelo', 'paralelo'],
  ['fam_interruptor_paralelo', 'intermediario'],
  ...PECAS_ELETRICAS.map((f) => [f.id, null] as const),
];

const DISTINTOS = 23;

const familiaDe = (id: string): Familia => {
  const f = id === 'fam_interruptor_simples' || id === 'fam_interruptor_paralelo'
    ? BIBLIOTECA_MEP.find((x) => x.id === id)
    : PECAS_ELETRICAS.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

function comp(id: string, [familyId, typeId]: readonly [string, string | null], i: number): Component {
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: i + 1,
    x: 1 + (i % 25) * 0.2, y: 1 + Math.floor(i / 25) * 0.2, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const p = createEmptyProject('fluidez-pecas-eletricas');
  p.componentFamilies = {};
  for (const f of [familiaDe('fam_interruptor_simples'), familiaDe('fam_interruptor_paralelo'), ...PECAS_ELETRICAS]) p.componentFamilies[f.id] = structuredClone(f);
  for (let i = 0; i < 500; i++) p.elements[`c${i}`] = comp(`c${i}`, CONFIG[i % CONFIG.length]!, i);
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez das peças elétricas novas: 500 pontos misturados', () => {
  it('planta e legenda não recalculam por quadro; mover/inserir/excluir/desfazer tocam só no alvo', () => {
    const s = new ProjectStore(projeto());
    const conjunto = conjuntoPadraoDoPrograma();

    // Legenda: 23 linhas (18 peças novas + 2 bases + 3 variantes de tipo); um cálculo e 60 quadros em cache.
    zerarEstatisticasLegendaEletrica();
    const tLeg = performance.now();
    const itens = legendaDaVista(s.project, 'lv_0');
    const frioLeg = performance.now() - tLeg;
    expect(itens).toHaveLength(DISTINTOS);
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 0 });
    const tLegQuente = performance.now();
    for (let i = 0; i < 60; i++) expect(legendaDaVista(s.project, 'lv_0')).toBe(itens);
    const quenteLeg = performance.now() - tLegQuente;
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 60 });

    // Planta: 23 desenhos distintos resolvidos uma vez, depois tudo vem do cache por componente.
    zerarEstatisticasSimbolosConjunto();
    const tPlanta = performance.now();
    const inicial = ops(s.project, conjunto);
    const msInicial = performance.now() - tPlanta;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(500);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: DISTINTOS, acertos: 500 - DISTINTOS });

    zerarEstatisticasSimbolosConjunto();
    const tQuente = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const quente = performance.now() - tQuente;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    // Resolução 3D/malha: os 500 pontos usam 23 resoluções por conteúdo; mover um não re-resolve nem retessela os outros.
    const refs = new Map<string, ReturnType<typeof resolverComponente>>();
    const malhas = new Map<string, ReturnType<typeof malhaDoComponente>>();
    for (let i = 0; i < 500; i++) {
      const c = s.project.elements[`c${i}`] as Component;
      refs.set(`c${i}`, resolverComponente(s.project, c));
      malhas.set(`c${i}`, malhaDoComponente(s.project, c));
    }
    expect(new Set(refs.values()).size).toBe(DISTINTOS);
    expect(malhaDoComponente(s.project, s.project.elements.c0 as Component)).toBe(malhas.get('c0'));

    // Mover c0: só ele é desenhado; o desenho do conjunto continua em cache e os 499 outros não são tocados.
    const antes = new Map(Array.from({ length: 500 }, (_, i) => [`c${i}`, s.project.elements[`c${i}`] as Component]));
    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, conjunto);
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    for (let i = 1; i < 500; i++) expect(s.project.elements[`c${i}`]).toBe(antes.get(`c${i}`));
    for (let i = 1; i < 500; i++) expect(resolverComponente(s.project, s.project.elements[`c${i}`] as Component)).toBe(refs.get(`c${i}`));

    // Inserir uma peça igual reaproveita desenho, resolução 3D e malha.
    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'addComponent', component: comp('cNovo', CONFIG[0]!, 500) });
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    expect(resolverComponente(s.project, s.project.elements.cNovo as Component)).toBe(refs.get('c0'));
    expect(malhaDoComponente(s.project, s.project.elements.cNovo as Component)).not.toBe(undefined);

    // Mudar o tipo para outro já em cache também não resolve desenho novo.
    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'updateComponent', id: 'c2', patch: { typeId: 'duplo' } });
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });

    // Excluir um ponto mantém os outros em cache.
    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'deleteElements', ids: ['c1'] });
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    // Desfazer/refazer usam os mesmos caches.
    zerarEstatisticasSimbolosConjunto();
    s.undo();
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    zerarEstatisticasSimbolosConjunto();
    s.redo();
    ops(s.project, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    expect(resolverComponente(s.project, s.project.elements.c0 as Component)).toBe(refs.get('c0'));

    console.log(
      `[fluidez] 500 peças elétricas mistas: legenda frio ${frioLeg.toFixed(1)} ms, 60 quadros ${quenteLeg.toFixed(1)} ms; ` +
      `planta frio ${msInicial.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms; mover ${msMove.toFixed(1)} ms`,
    );
    expect(frioLeg).toBeLessThan(1500);
    expect(quenteLeg).toBeLessThan(300);
    expect(msInicial).toBeLessThan(8000);
    expect(quente).toBeLessThan(800);
    expect(msMove).toBeLessThan(5000);
  }, 60_000);
});
