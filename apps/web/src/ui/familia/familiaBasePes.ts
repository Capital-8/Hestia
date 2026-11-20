import { configDePes, faixaDaMedida, quantidadeDePes, type Familia } from '@hestia/model';

/*
 * Apoio puro do painel "Base do módulo" (pés do rodapé da caixaria): aviso da altura e contagem de pés pela medida padrão.
 */

/** Faixa regulável dos pés (mm): fora dela o aviso aparece, sem bloquear a edição. */
const ALTURA_MIN_PES = 100;
const ALTURA_MAX_PES = 150;

/** Aviso não bloqueante quando a altura dos pés sai de 100 a 150 mm; `null` dentro da faixa. */
export function avisoAlturaPes(mm: number): string | null {
  return mm >= ALTURA_MIN_PES && mm <= ALTURA_MAX_PES ? null : `fora da faixa regulável de ${ALTURA_MIN_PES} a ${ALTURA_MAX_PES} mm`;
}

/** Número de pés do módulo pela medida padrão de L e P (0 sem rodapé `pes` ou sem medidas). */
export function contagemDePes(f: Familia): number {
  const cx = f.caixaria;
  if (cx === undefined || cx.rodape.tipo !== 'pes') return 0;
  const L = faixaDaMedida(f, 'L')?.padrao;
  const P = faixaDaMedida(f, 'P')?.padrao;
  if (L === undefined || P === undefined) return 0;
  return quantidadeDePes(L, P, configDePes(cx.rodape));
}
