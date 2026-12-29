import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  FAMILIA_ARMARIO,
  ProjectStore,
  applyCommand as aplicar,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  type Component,
  type ConjuntoSimbolos,
  type Familia,
  type Project,
} from '@hestia/model';
import { estatisticasSimbolosConjunto, zerarEstatisticasSimbolosConjunto } from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

const familiaDe = (id: string): Familia => {
  const f = id === FAMILIA_ARMARIO.id ? FAMILIA_ARMARIO : BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1,
  x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

const ops = (p: Project, escala = 100, conjunto: ConjuntoSimbolos = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala, conjuntoSimbolos: conjunto });

describe('símbolos elétricos do padrão na planta', () => {
  it('preenchimento vira fill na cor do traço, sem borda', () => {
    const p = createEmptyProject('t');
    const familia = familiaDe(FAMILIA_ARMARIO.id);
    aplicar(p, { type: 'upsertFamily', family: familia });
    p.elements.c1 = comp('c1', familia.id, 1, 2, { typeId: 'A80' });
    const conjunto: ConjuntoSimbolos = {
      id: 'c1', nome: 'C1', origem: 'escritorio', escala: 'modelo',
      desenhos: {
        [familia.id]: {
          id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
          primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [10, 0], [0, 10]] }],
        },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const r = ops(p, 100, conjunto);
    expect(r.fills).toHaveLength(1);
    expect(r.fills[0]!.color).toBe('#7a828c');
    expect(r.fills[0]!.simbolo).toBe(true);
    expect(r.strokes).toHaveLength(0);
    expect(r.fills[0]!.polygons[0]![0]!.map((q) => [Math.round(q.x * 1e6) / 1e6, Math.round(q.y * 1e6) / 1e6])).toEqual([[1, 2], [1.01, 2], [1, 2.01]]);
  });

  it('a âncora fundo-centro fica no mesmo ponto do modelo em 1:20, 1:50 e 1:100, com rotação e espelho', () => {
    const familia = familiaDe('fam_tomada_2p_t');
    const p = createEmptyProject('t');
    p.componentFamilies = { [familia.id]: familia };
    p.elements.c1 = comp('c1', familia.id, 1, 2, { typeId: 'dn20', rotation: Math.PI / 2, mirrored: true, values: { hInst: 300 } });
    const conjunto: ConjuntoSimbolos = {
      id: 'c1', nome: 'C1', origem: 'escritorio', escala: 'papel',
      desenhos: {
        [familia.id]: {
          id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy', ancora: 'fundo-centro', substituiGeometria: true,
          primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }],
        },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    for (const escala of [20, 50, 100]) {
      const r = ops(p, escala, conjunto);
      expect(r.strokes, `escala ${escala}`).toHaveLength(1);
      const ancora = r.strokes[0]!.pts[0]!;
      expect(ancora.x, `x 1:${escala}`).toBeCloseTo(0.95, 9);
      // Ficha elet-fix-placa-aparencia: placa 4×2 retrato com L = 76 mm → âncora a 38 mm da origem (2 − 0,038).
      expect(ancora.y, `y 1:${escala}`).toBeCloseTo(1.962, 9);
    }
  });

  it('textos dos símbolos do padrão nunca saem espelhados nem de cabeça para baixo', () => {
    const familia = familiaDe('fam_sensor_presenca');
    for (const rot of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, -Math.PI / 6]) {
      for (const mirrored of [false, true]) {
        const p = createEmptyProject('t');
        p.componentFamilies = { [familia.id]: familia };
        p.elements.c1 = comp('c1', familia.id, 1, 2, { rotation: rot, mirrored });
        const r = ops(p);
        const rotulo = r.labels.find((l) => l.text === 'SP');
        expect(rotulo, `rot ${rot} mirrored ${mirrored}`).toBeDefined();
        expect(rotulo!.rotation!).toBeGreaterThan(-90);
        expect(rotulo!.rotation!).toBeLessThanOrEqual(90);
        expect(rotulo!.text).toBe('SP');
      }
    }
  });
});

describe('fluidez dos símbolos elétricos do padrão', () => {
  it('500 tomadas não recalculam o desenho a cada movimento; só uma altura nova resolve um desenho', () => {
    const p = createEmptyProject('fluidez-simbolos');
    const familia = familiaDe('fam_tomada_2p_t');
    p.componentFamilies = { [familia.id]: familia };
    for (let i = 0; i < 500; i++) {
      p.elements[`c${i}`] = comp(`c${i}`, familia.id, 1 + (i % 25) * 0.2, 1 + Math.floor(i / 25) * 0.2, {
        order: i + 1, typeId: 'dn20', values: { hInst: 300 },
      });
    }
    const s = new ProjectStore(p);
    const conjunto = conjuntoPadraoDoPrograma();

    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    const inicial = ops(s.project, 100, conjunto);
    const msInicial = performance.now() - t0;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(1500);
    expect(estatisticasSimbolosConjunto().calculos).toBe(1);

    // Redesenhar o mesmo projeto (pan/zoom/render na mesma escala) não resolve o desenho de novo.
    zerarEstatisticasSimbolosConjunto();
    ops(s.project, 100, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    // Mover uma tomada: só ela é desenhada; o desenho do conjunto continua em cache e os outros não são tocados.
    const antes = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`c${i}`, (s.project.elements[`c${i}`] as Component)]));
    zerarEstatisticasSimbolosConjunto();
    const t1 = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, 100, conjunto);
    const msMove = performance.now() - t1;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    for (let i = 1; i < 500; i++) expect(s.project.elements[`c${i}`]).toBe(antes[`c${i}`]);
    expect(msMove).toBeLessThan(5000);

    // Outras ferramentas do Modificar no mesmo cenário não resolvem desenho.
    for (const cmd of [
      { type: 'transform' as const, ids: ['c1'], transform: { kind: 'rotate' as const, about: { x: 1, y: 1 }, angle: Math.PI / 2 } },
      { type: 'transform' as const, ids: ['c2'], transform: { kind: 'mirror' as const, a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } },
      { type: 'transform' as const, ids: ['c3'], transform: { kind: 'translate' as const, d: { x: 1, y: 0 } }, copy: { idMap: { c3: 'c3_copia' } } },
      { type: 'deleteElements' as const, ids: ['c4'] },
    ]) {
      zerarEstatisticasSimbolosConjunto();
      s.exec(cmd);
      ops(s.project, 100, conjunto);
      expect(estatisticasSimbolosConjunto().calculos, cmd.type).toBe(0);
    }

    // Inserir uma tomada igual reaproveita o desenho em cache.
    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'addComponent', component: comp('cNovo', familia.id, 8, 8, { typeId: 'dn20', values: { hInst: 300 } }) });
    ops(s.project, 100, conjunto);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });

    // Mudar a altura de uma tomada resolve só o desenho da variante nova (alta), não os 500 antigos.
    zerarEstatisticasSimbolosConjunto();
    s.exec({ type: 'updateComponent', id: 'c5', patch: { values: { hInst: 2000 } } });
    ops(s.project, 100, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(1);
    expect(estatisticasSimbolosConjunto().acertos).toBe(0);

    // Desfazer/refazer também usa os caches.
    zerarEstatisticasSimbolosConjunto();
    s.undo();
    ops(s.project, 100, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    zerarEstatisticasSimbolosConjunto();
    s.redo();
    ops(s.project, 100, conjunto);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);

    console.log(`500 tomadas: inicial ${msInicial.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
  }, 60_000);
});
