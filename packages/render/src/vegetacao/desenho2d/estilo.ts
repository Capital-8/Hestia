import { mix } from '../../plan/color.ts';

const CINZA = '#808080';

/**
 * Cores do desenho: cinza claro (mais leve que a construção) e fundo quase da cor do papel. Com cor de categoria
 * escolhida pelo usuário, o traço é essa cor.
 */
export function coresDoDesenho(corCategoria: string | null, papel: string): { traco: string; fundo: string } {
  const traco = corCategoria ?? mix(CINZA, papel, 0.1);
  return { traco, fundo: mix(papel, traco, 0.05) };
}
