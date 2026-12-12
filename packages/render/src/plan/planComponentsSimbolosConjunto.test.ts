import { applyCommand as aplicar, conjuntoSimbolosAtivo, createEmptyProject, criarConjuntoSimbolos, FAMILIA_ARMARIO, type ConjuntoSimbolos, type DesenhoSimbolo, type Familia, type Project, type Simbolo2D } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/** Símbolo da família: linha de 800 mm, como no teste dos símbolos das famílias. */
const linhaDaFamilia: Simbolo2D = { id: 'familia', nome: 'Família', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de: ['0', '0'], ate: ['800', '0'] }], substituiGeometria: true };

const desenho = (de: [number, number], ate: [number, number], extra: Partial<DesenhoSimbolo> = {}): DesenhoSimbolo => ({
  id: 'desenho_fam', nome: 'Desenho', vistas: ['planta'], plano: 'xy', primitivos: [{ tipo: 'linha', de, ate }], substituiGeometria: true, ...extra,
});

function cena(conjunto: ConjuntoSimbolos, planId?: string): Project {
  const p = createEmptyProject('t');
  const familia: Familia = { ...structuredClone(FAMILIA_ARMARIO), simbolos: [linhaDaFamilia] };
  aplicar(p, { type: 'upsertFamily', family: familia });
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: familia.id, typeId: 'A80', levelId: p.levels[0]!.id, order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
  p.conjuntosSimbolos = [conjunto];
  p.settings.conjuntoSimbolosId = conjunto.id;
  if (planId !== undefined) {
    p.planViews = [{ id: planId, levelId: p.levels[0]!.id, discipline: 'arquitetura', name: 'Planta', conjuntoSimbolosId: conjunto.id }];
  }
  return p;
}

const plantas = (p: Project, planId?: string): ReturnType<typeof componentsPlanOps> => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, {
  conjuntoSimbolos: conjuntoSimbolosAtivo(p, { planId }),
});
const arredondado = (pts: { x: number; y: number }[]): number[][] => pts.map((q) => [Math.round(q.x * 1e4) / 1e4, Math.round(q.y * 1e4) / 1e4]);

describe('conjunto de símbolos na planta', () => {
  it('o desenho do conjunto substitui o símbolo da família na vista', () => {
    const p = cena({ ...criarConjuntoSimbolos('c1', 'Escritório'), desenhos: { [FAMILIA_ARMARIO.id]: desenho([0, 0], [200, 0]) } });
    const r = plantas(p);
    expect(r.strokes).toHaveLength(1);
    expect(arredondado(r.strokes[0]!.pts)).toEqual([[1, 2], [1.2, 2]]);
  });

  it('a família sem desenho no conjunto cai no símbolo da família (fallback do programa)', () => {
    const p = cena({ ...criarConjuntoSimbolos('c1', 'Escritório'), desenhos: {} });
    const r = plantas(p);
    expect(arredondado(r.strokes[0]!.pts)).toEqual([[1, 2], [1.8, 2]]);
  });

  it('escala de papel fixa o desenho na prancha: 40 mm a 1:50 viram 2 m de modelo', () => {
    const p = cena({ ...criarConjuntoSimbolos('c1', 'Escritório', 'papel'), desenhos: { [FAMILIA_ARMARIO.id]: desenho([-20, 0], [20, 0]) } });
    const r = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, {
      escala: 50, conjuntoSimbolos: conjuntoSimbolosAtivo(p),
    });
    expect(arredondado(r.strokes[0]!.pts)).toEqual([[0, 2], [2, 2]]);
  });

  it('a vista escolhe o conjunto: a planta adicional vence o conjunto do projeto', () => {
    const doProjeto = criarConjuntoSimbolos('projeto', 'Projeto');
    const daVista = { ...criarConjuntoSimbolos('vista', 'Vista'), desenhos: { [FAMILIA_ARMARIO.id]: desenho([0, 0], [300, 0]) } };
    const p = cena(doProjeto, 'pv_1');
    p.conjuntosSimbolos = [doProjeto, daVista];
    p.settings.conjuntoSimbolosId = doProjeto.id;
    p.planViews![0]!.conjuntoSimbolosId = daVista.id;
    expect(arredondado(plantas(p, 'pv_1').strokes[0]!.pts)).toEqual([[1, 2], [1.3, 2]]);
    expect(arredondado(plantas(p).strokes[0]!.pts)).toEqual([[1, 2], [1.8, 2]]);
  });
});
