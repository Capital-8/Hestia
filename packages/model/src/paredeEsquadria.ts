import type { Wall } from './types.ts';

/**
 * Parede que aceita esquadria (porta, janela, abertura) como anfitriã.
 *
 * 0.2.7: a parede CURVA (flecha `sag` diferente de zero) E INCLINADA (`tilt` diferente de zero) ao mesmo tempo NÃO aceita
 * esquadria: o furo e o caixilho planos não acompanham a superfície cônica. Parede só curva, só inclinada ou reta
 * continua aceitando. A parede em si pode ser criada normalmente.
 */
export function paredeAceitaEsquadria(w: Pick<Wall, 'sag' | 'tilt'>): boolean {
  return !paredeCurvaEInclinada(w);
}

/** Parede curva e inclinada ao mesmo tempo (a que não aceita esquadria nesta versão). */
export function paredeCurvaEInclinada(w: Pick<Wall, 'sag' | 'tilt'>): boolean {
  return Math.abs(w.sag ?? 0) > 0 && Math.abs(w.tilt ?? 0) > 0;
}
