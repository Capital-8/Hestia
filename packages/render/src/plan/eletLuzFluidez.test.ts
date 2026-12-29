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
 * Fluidez das luminárias e caixas na planta: 300 caixas 4×2 + 100 luminárias misturadas (12 famílias de luz) não
 * recalculam o desenho do conjunto nem a resolução 3D por quadro; mover, inserir, excluir, desfazer e refazer tocam só
 * no elemento alterado. Cenário grande e teto de tempo folgado.
 */

const FAMILIAS_LUZ = [
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_spot_sobrepor',
  'fam_luminaria_spot_trilho',
  'fam_luminaria_ponto_luz_teto',
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_retangular',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_pendente',
  'fam_luminaria_arandela',
  'fam_luminaria_linear',
] as const;
const CAIXAS = 300;
const LUMINARIAS = 100;
const TOTAL = CAIXAS + LUMINARIAS;

function componente(id: string, familyId: string, i: number): Component {
  return {
    id, kind: 'component', familyId, typeId: 'dn20', levelId: 'lv_0', order: i + 1,
    x: (i % 25) + 0.5, y: Math.floor(i / 25) + 0.5, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function projeto(): Project {
  const p = createEmptyProject('fluidez-elet-luz-planta');
  p.componentFamilies = {};
  const familias: string[] = [...FAMILIAS_LUZ, 'fam_caixa_4x2'];
  for (const id of familias) p.componentFamilies[id] = structuredClone(familiaDaBiblioteca(id) as Familia);
  for (let i = 0; i < LUMINARIAS; i++) p.elements[`c${i}`] = componente(`c${i}`, FAMILIAS_LUZ[i % FAMILIAS_LUZ.length]!, i);
  for (let i = 0; i < CAIXAS; i++) {
    const n = LUMINARIAS + i;
    p.elements[`c${n}`] = componente(`c${n}`, 'fam_caixa_4x2', n);
  }
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez das luminárias e caixas na planta: 300 caixas + 100 luminárias', () => {
  it('planta não recalcula por quadro; mover/inserir/excluir/desfazer tocam só no alvo', () => {
    const s = new ProjectStore(projeto());
    const conjunto = conjuntoPadraoDoPrograma();

    const tInicial = performance.now();
    const inicial = ops(s.project, conjunto);
    const msInicial = performance.now() - tInicial;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(400);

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
    s.exec({ type: 'addComponent', component: componente('cNova', FAMILIAS_LUZ[2], TOTAL) });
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
      `[fluidez] planta 400 itens (300 caixas + 100 luminárias): inicial ${msInicial.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, ` +
      `mover ${msMove.toFixed(1)} ms, inserir ${msIns.toFixed(1)} ms`,
    );
    expect(msInicial).toBeLessThan(8000);
    expect(quente).toBeLessThan(1000);
    expect(msMove).toBeLessThan(4000);
    expect(msIns).toBeLessThan(4000);
  }, 60_000);
});
