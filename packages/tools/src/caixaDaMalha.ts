import { caixaLocalDoComponente, resolverComponente, type CaixaLocal } from '@hestia/engine';
import type { Component, Project } from '@hestia/model';

/**
 * Caixa local do que aparece na 3D. Em louças e afins os corpos desenhados substituem as peças simples (ou somam-se a
 * elas), e a caixa de encaixe (`caixaLocalDoComponente`) não os cobre.
 */
export function caixaDaMalha(p: Project, c: Component): CaixaLocal | null {
  const base = caixaLocalDoComponente(p, c);
  const corpos = resolverComponente(p, c).caixaCorpos;
  if (!corpos) return base;
  if (!base || p.componentFamilies?.[c.familyId]?.corposSubstituemPecas3d) return corpos;
  const junta = (f: (a: number, b: number) => number, a: CaixaLocal['min'], b: CaixaLocal['min']): CaixaLocal['min'] => [f(a[0], b[0]), f(a[1], b[1]), f(a[2], b[2])];
  return { min: junta(Math.min, base.min, corpos.min), max: junta(Math.max, base.max, corpos.max) };
}
