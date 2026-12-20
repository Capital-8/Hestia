import type { Vec2 } from '@hestia/geom';
import { matrizDoComponente, type Component, type Familia, type Project } from '@hestia/model';
import { caixaLocalDoComponente } from './encaixeProjeto.ts';
import type { CaixaLocal } from './encaixeTipos.ts';

/*
 * Ponto de inserção no centro da peça (ficha elet-posicao-teto): para famílias com `origem: 'centro'`, o insertor compensa
 * o centro da caixa local (já transformado por rotação, espelho e inclinação) para a peça ficar centrada no ponto clicado.
 * A geometria local e a pose já gravada de componentes antigos não mudam: a compensação acontece só na inserção.
 */

/** Deslocamento (m) em planta do centro da caixa local até a origem do componente (translação zerada), na orientação de `c`. */
export function deslocamentoDoCentroEmPlanta(
  c: Pick<Component, 'rotation' | 'mirrored' | 'inclinacao'>,
  caixa: CaixaLocal,
): [number, number] {
  const cx = (caixa.min[0] + caixa.max[0]) / 2;
  const cy = (caixa.min[1] + caixa.max[1]) / 2;
  const cz = (caixa.min[2] + caixa.max[2]) / 2;
  const m = matrizDoComponente({ x: 0, y: 0, z: 0, rotation: c.rotation, mirrored: c.mirrored, ...(c.inclinacao ? { inclinacao: c.inclinacao } : {}) });
  return [m[0]! * cx + m[4]! * cy + m[8]! * cz, m[1]! * cx + m[5]! * cy + m[9]! * cz];
}

/** Ponto (origem do componente) que centra a peça em `ponto`; famílias de origem no canto recebem o próprio ponto. */
export function origemDaPecaCentradaNoPonto(
  p: Project,
  familia: Pick<Familia, 'origem'>,
  c: Component,
  ponto: Vec2,
  caixa?: CaixaLocal | null,
): Vec2 {
  if (familia.origem !== 'centro') return ponto;
  const box = caixa === undefined ? caixaLocalDoComponente(p, c) : caixa;
  if (!box) return ponto;
  const [dx, dy] = deslocamentoDoCentroEmPlanta(c, box);
  return { x: ponto.x - dx, y: ponto.y - dy };
}
