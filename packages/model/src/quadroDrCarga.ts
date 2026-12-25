import type { CircuitoEletrico } from './circuitosEletricos.ts';
import { totalDoCircuito } from './circuitosEletricos.ts';
import type { Component, Id, Project } from './types.ts';
import type { FaseModulo, ModuloQuadro } from './quadroModulos.ts';
import { polosPelaTensao } from './quadroMontagem.ts';

/*
 * Carga de um DR (ficha DR grupo 0.3.1): soma, em módulo, a corrente de cada circuito nos condutores que ele
 * realmente percorre (127 V fase + neutro; 220 V duas fases; 380 V três fases), sem fator de demanda.
 */

export type CondutorDr = FaseModulo | 'N';
const FASES_DR: readonly FaseModulo[] = ['R', 'S', 'T'];

function proximaFaseDr(fase: FaseModulo): FaseModulo {
  return FASES_DR[(FASES_DR.indexOf(fase) + 1) % FASES_DR.length]!;
}

/** Condutores percorridos pelo circuito no DR: 127 V = fase + neutro; 220 V = duas fases; 380 V = três fases. */
export function condutoresDoCircuitoNoDr(tensao: number, fase: FaseModulo): CondutorDr[] {
  const polos = polosPelaTensao(tensao);
  if (polos === 1) return [fase, 'N'];
  if (polos === 2) return [fase, proximaFaseDr(fase)];
  return [...FASES_DR];
}

export interface AvaliacaoCargaDr {
  /** Corrente do condutor mais carregado do grupo (inclui o neutro), sem fator de demanda. */
  correnteA: number;
  /** Maior disjuntor do grupo. */
  maiorDisjuntorA: number;
  /** Corrente mínima que o DR precisa atender: a maior entre a carga e o maior disjuntor. */
  necessariaA: number;
  /** 2 polos só para circuitos nos mesmos dois condutores; caso contrário, 4 polos. */
  polos: 2 | 4;
  porCondutor: Record<CondutorDr, number>;
  circuitosIds: Id[];
}

/** Avalia a carga de um DR somando, em módulo, a corrente de cada circuito pelos seus condutores reais. */
export function avaliarCargaDoDr(
  circuitos: readonly CircuitoEletrico[],
  fasesPorCircuito: ReadonlyMap<Id, FaseModulo>,
  correnteDisjuntor: (cir: CircuitoEletrico) => number,
): AvaliacaoCargaDr {
  const porCondutor: Record<CondutorDr, number> = { R: 0, S: 0, T: 0, N: 0 };
  const condutores = new Set<CondutorDr>();
  const circuitosIds: Id[] = [];
  let maiorDisjuntorA = 0;
  for (const cir of circuitos) {
    const fase = fasesPorCircuito.get(cir.id) ?? 'R';
    const ib = cir.tensao > 0 ? Math.abs(totalDoCircuito(cir)) / cir.tensao : 0;
    for (const cond of condutoresDoCircuitoNoDr(cir.tensao, fase)) {
      porCondutor[cond] += Math.abs(ib);
      condutores.add(cond);
    }
    const disjuntor = correnteDisjuntor(cir);
    if (Number.isFinite(disjuntor) && disjuntor > maiorDisjuntorA) maiorDisjuntorA = disjuntor;
    circuitosIds.push(cir.id);
  }
  const correnteA = Math.max(porCondutor.R, porCondutor.S, porCondutor.T, porCondutor.N);
  const polos: 2 | 4 = circuitos.length > 0 && condutores.size <= 2 ? 2 : 4;
  return { correnteA, maiorDisjuntorA, necessariaA: Math.max(correnteA, maiorDisjuntorA), polos, porCondutor, circuitosIds };
}

/** Avalia um DR já montado no quadro (sem alterar nada): fases vêm dos disjuntores dos circuitos protegidos. */
export function avaliarCargaDoDrNoQuadro(
  p: Pick<Project, 'circuitosEletricos'>,
  componente: Component,
  dr: Pick<ModuloQuadro, 'id' | 'tipo' | 'corrente' | 'circuitoId' | 'circuitosIds' | 'fase'>,
): AvaliacaoCargaDr | null {
  const ids = [...new Set([dr.circuitoId, ...(dr.circuitosIds ?? [])].filter((x): x is Id => typeof x === 'string' && x !== ''))];
  const circuitos = ids
    .map((id) => p.circuitosEletricos?.[id])
    .filter((c): c is CircuitoEletrico => c !== undefined);
  if (circuitos.length === 0) return null;
  const modulos = componente.modulos ?? [];
  const fases = new Map<Id, FaseModulo>();
  const disjuntores = new Map<Id, number>();
  for (const cir of circuitos) {
    const breaker = modulos.find((m) => m.circuitoId === cir.id && m.tipo !== 'DR2P' && m.tipo !== 'DR4P' && m.fase !== undefined)
      ?? modulos.find((m) => m.circuitoId === cir.id && m.tipo !== 'DR2P' && m.tipo !== 'DR4P');
    fases.set(cir.id, breaker?.fase ?? dr.fase ?? 'R');
    if (breaker && Number.isFinite(breaker.corrente) && breaker.corrente > 0) disjuntores.set(cir.id, breaker.corrente);
  }
  return avaliarCargaDoDr(circuitos, fases, (cir) => disjuntores.get(cir.id) ?? 0);
}
