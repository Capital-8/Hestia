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
    expect(pontos(simbolo.fills.flatMap((f) => f.polygons.flat()))).toEqual([-0.173, 0.627, -0.25, 0]);
    expect(simbolo.substituiGeometria).toBe(true);
    expect(pontos(contorno.map((s) => s.pts))).toEqual(pontos(simbolo.fills.flatMap((f) => f.polygons.flat())));
  });

  const montar = (montagem: 'embutir' | 'sobrepor', rotation = 0, mirrored = false, escala = 100) => {
    const p = createEmptyProject('pt');
    const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
    p.componentFamilies = { [familia.id]: familia };
    const quadro: Component = { id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation, mirrored, mark: 'QD 1', values: { modulosDIN: 24, montagem } };
    p.elements.qd = quadro;
    return simbolosDePlanta(p, quadro, '#000000', 'medium', '#ffffff', escala, conjuntoSimbolosAtivo(p, {}));
  };

  it.each(['embutir', 'sobrepor'] as const)('%s: 8 x 2,5 mm no papel em 1:20, 1:50 e 1:100, com o nome ao lado', (montagem) => {
    for (const escala of [20, 50, 100]) {
      const s = montar(montagem, 0, false, escala);
      const v = s.fills.flatMap((f) => f.polygons.flat(2));
      const mm = (n: number) => Math.round((n / escala) * 1000 * 100) / 100;
      expect(mm(Math.max(...v.map((q) => q.x)) - Math.min(...v.map((q) => q.x)))).toBe(8);
      expect(mm(Math.max(...v.map((q) => q.y)) - Math.min(...v.map((q) => q.y)))).toBe(2.5);
      expect(s.labels.map((l) => l.text)).toEqual(['QD 1']);
    }
  });

  it.each([[0, false], [Math.PI / 2, false], [Math.PI, true], [-Math.PI / 2, true]] as const)('rotação %f, espelho %s: a linha de embutir fica do lado da parede e o sobrepor não a tem', (rotation, mirrored) => {
    // Na peça, a parede fica em +y; desfazendo a rotação, a linha tem de sobrar desse lado e o retângulo do outro.
    const local = (q: { x: number; y: number }) => -q.x * Math.sin(rotation) + q.y * Math.cos(rotation);
    const embutir = montar('embutir', rotation, mirrored);
    const paredeDe = (s: ReturnType<typeof montar>) => s.strokes.filter((t) => t.pts.every((q) => local(q) > 0.001));
    expect(paredeDe(embutir)).toHaveLength(1);
    expect(Math.max(...embutir.fills.flatMap((f) => f.polygons.flat(2)).map(local))).toBeCloseTo(0, 3);
    expect(paredeDe(montar('sobrepor', rotation, mirrored))).toHaveLength(0);
  });
});
