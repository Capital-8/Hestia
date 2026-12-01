/** Lógica pura do layout "prévia | configuração" (PreviaConfig.tsx): quando empilhar e quanto a prévia pode medir. */

/** Espaço entre as colunas (px); o mesmo valor está no CSS (`--pc-gap`). */
export const FOLGA_PREVIA_CONFIG = 14;
/** Largura da barra de arrastar entre as colunas (px). */
export const LARGURA_BARRA = 8;

export interface MinimosPreviaConfig {
  /** Menor largura útil da coluna de configuração (px). */
  minConfig: number;
  /** Menor largura útil da coluna da prévia (px). */
  minPrevia: number;
}

/** Duas colunas só quando as duas cabem com os respectivos mínimos; senão uma sobre a outra. Largura 0 (sem medida): colunas. */
export function modoPreviaConfig(largura: number, { minConfig, minPrevia }: MinimosPreviaConfig): 'lado' | 'empilhado' {
  if (largura <= 0) return 'lado';
  return largura < minConfig + minPrevia + FOLGA_PREVIA_CONFIG ? 'empilhado' : 'lado';
}

/** Limita a largura da prévia: nem menos que o mínimo dela, nem tanto que a configuração fique abaixo do seu mínimo. */
export function limitarLarguraPrevia(largura: number, px: number, { minConfig, minPrevia }: MinimosPreviaConfig, barra = 0): number {
  const maximo = Math.max(minPrevia, largura - minConfig - FOLGA_PREVIA_CONFIG - barra);
  return Math.round(Math.min(maximo, Math.max(minPrevia, px)));
}

/** Lê uma largura guardada (texto) e devolve `null` quando não é um número usável. */
export function lerLarguraGuardada(texto: string | null): number | null {
  if (texto === null) return null;
  const n = Number(texto);
  return Number.isFinite(n) && n > 0 ? n : null;
}
