import type { Familia } from './familia/tipos.ts';
import type { Component } from './types.ts';

/*
 * Classificação do eletroduto na planta (elétrica, lógica/telefone): o trecho que corre abaixo ou no nível do piso do
 * pavimento sai tracejado; o que corre pelo teto, forro ou parede continua contínuo. A prumada continua como sempre.
 * A classificação trabalha sobre a cota relativa ao piso do nível (a mesma do desenho do tubo) e é reutilizada pela
 * legenda no mesmo cálculo em cache, sem consulta extra por quadro.
 */

export type ClasseEletroduto = 'piso' | 'continuo' | 'misto';

/** Tolerância vertical (m) para considerar o trecho abaixo ou no nível do piso do pavimento. */
export const TOLERANCIA_PISO_M = 1e-6;

/**
 * Família de eletroduto elétrico (elétrica, lógica/telefone): categoria `eletroduto` na disciplina elétrica. Nunca
 * abrange tubulações de água, esgoto, gás ou incêndio.
 */
export function ehEletrodutoEletrico(familia: Pick<Familia, 'categoria' | 'disciplina'> | undefined): boolean {
  return familia?.categoria === 'eletroduto' && familia.disciplina === 'eletrico';
}

/**
 * Classe de um trecho pela faixa de cota relativa ao piso do nível: abaixo ou no nível do piso = `piso`; acima = `continuo`;
 * se o trecho cruza o plano do piso, `misto`. Prumada (`vertical`) continua como hoje: sempre `continuo`.
 */
export function classeDoEletroduto(zInicio: number, zFim: number, vertical = false): ClasseEletroduto {
  if (vertical) return 'continuo';
  const minZ = Math.min(zInicio, zFim);
  const maxZ = Math.max(zInicio, zFim);
  if (maxZ <= TOLERANCIA_PISO_M) return 'piso';
  if (minZ > TOLERANCIA_PISO_M) return 'continuo';
  return 'misto';
}

function valorDoParametro(c: Component, familia: Familia, id: string): unknown {
  const tipo = c.typeId === null ? undefined : familia.tipos.find((t) => t.id === c.typeId);
  const param = familia.parametros.find((q) => q.id === id);
  return c.values?.[id] ?? tipo?.valores[id] ?? param?.padrao;
}

/** Classe do componente de eletroduto pela geometria do eixo (comprimento `L` em mm), relativa ao piso do nível. */
export function classeDoComponenteEletroduto(c: Component, familia: Familia | undefined): ClasseEletroduto | null {
  if (!familia || !ehEletrodutoEletrico(familia)) return null;
  const inc = c.inclinacao?.[0] ?? 0;
  const cos = Math.cos(inc);
  // O eixo local Z do eletroduto vira prumada quando a inclinação o mantém vertical.
  if (Math.abs(cos) > 1 - 1e-6) return 'continuo';
  const bruto = valorDoParametro(c, familia, 'L');
  const comprimentoM = typeof bruto === 'number' && Number.isFinite(bruto) ? bruto / 1000 : 0;
  return classeDoEletroduto(c.z, c.z + cos * comprimentoM);
}
