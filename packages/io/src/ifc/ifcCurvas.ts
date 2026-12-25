import { list, num, OMIT, ref, stepString, type StepWriter } from './ifcStep.ts';

/*
 * Linhas na vista declarada: `IfcIndexedPolyCurve` sobre uma lista de pontos (a polilinha de pontos soltos não faz parte
 * dela). Contorno fechado repete o ÍNDICE do primeiro ponto, então o ponto de fechamento é o mesmo por construção.
 */

function indexada(w: StepWriter, lista: number, quantos: number, fechada: boolean): number {
  const indices = Array.from({ length: quantos }, (_, i) => i + 1);
  if (fechada && quantos > 0) indices.push(1);
  return w.add('IFCINDEXEDPOLYCURVE', [ref(lista), list([`IFCLINEINDEX((${indices.join(',')}))`]), OMIT]);
}

export function curva2D(w: StepWriter, pontos: readonly (readonly [number, number])[], fechada: boolean): number {
  const lista = w.add('IFCCARTESIANPOINTLIST2D', [list(pontos.map(([x, y]) => list([num(x), num(y)])))]);
  return indexada(w, lista, pontos.length, fechada);
}

/** Representação de contorno em planta (`FootPrint`/`GeometricCurveSet`) da curva. */
export function representacaoDeContorno(w: StepWriter, contexto: number, curva: number): number {
  const conjunto = w.add('IFCGEOMETRICCURVESET', [list([ref(curva)])]);
  return w.add('IFCSHAPEREPRESENTATION', [ref(contexto), stepString('FootPrint'), stepString('GeometricCurveSet'), list([ref(conjunto)])]);
}
