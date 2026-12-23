import { describe, expect, it } from 'vitest';
import { conjuntoSimbolosAtivo, createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Component, type Familia } from '@hestia/model';
import { buildPlanSelectionOverlay } from './planOverlay.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { LIGHT } from './types.ts';

/* A seleção do quadro tem de cair sobre o que a planta desenha, com a porta aberta ou fechada. */
describe('seleção do quadro na planta', () => {
  it.each([0, 120])('com a porta a %i°, o contorno é o do símbolo', (anguloPorta) => {
    const p = createEmptyProject('pt');
    const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
    p.componentFamilies = { [familia.id]: familia };
    const quadro: Component = { id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18, anguloPorta } };
    p.elements.qd = quadro;
    const pontos = (aneis: ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>): number[] => {
      const v = aneis.flat();
      return [Math.min(...v.map((q) => q.x)), Math.max(...v.map((q) => q.x)), Math.min(...v.map((q) => q.y)), Math.max(...v.map((q) => q.y))].map((n) => Math.round(n * 1000) / 1000);
    };
    const contorno = buildPlanSelectionOverlay({ project: p, levelId: 'lv_0', theme: LIGHT, selection: ['qd'], viewport: { zoom: 200 } } as never).strokes.filter((s) => s.widthPx === 2);
    const simbolo = simbolosDePlanta(p, quadro, '#000000', 'medium', '#ffffff', 100, conjuntoSimbolosAtivo(p, {}));
    expect(pontos(simbolo.fills.flatMap((f) => f.polygons.flat()))).toEqual([-0.173, 0.627, -0.142, 0.108]);
    expect(simbolo.substituiGeometria).toBe(true);
    expect(pontos(contorno.map((s) => s.pts))).toEqual(pontos(simbolo.fills.flatMap((f) => f.polygons.flat())));
  });
});
