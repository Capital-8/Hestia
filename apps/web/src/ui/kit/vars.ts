import type { CSSProperties } from 'react';

/**
 * Único jeito de passar um valor DE DADO (cor do material, posição de uma linha virtual, tamanho de uma miniatura) para o CSS:
 * variáveis `--nome`. A classe CSS decide o que fazer com elas (`background: var(--cor)`); nunca `style={{ background }}` solto.
 */
export function vars(valores: Readonly<Record<`--${string}`, string | number | undefined>>): CSSProperties {
  return valores as unknown as CSSProperties;
}
