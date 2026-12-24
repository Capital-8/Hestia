import type { Sheet } from '@hestia/model';

/**
 * Faixa abaixo da caixa da vista reservada para o título/legenda (mm de papel): o nome, a linha e a escala ficam
 * abaixo da moldura da vista (`packages/render/src/sheet/frame.ts`), então a posição precisa mantê-los na área de desenho.
 */
const TITLE_RESERVE_MIN_MM = 4;
/** Folga entre o texto mais baixo do título e a borda da área de desenho (a mesma `margem` de `frame.ts`). */
const TITLE_EDGE_GAP_MM = 0.5;

export function viewTitleReserveMm(sheet: Pick<Sheet, 'viewLabel'>): number {
  const cfg = sheet.viewLabel;
  const name = cfg?.nameSizeMm !== undefined && Number.isFinite(cfg.nameSizeMm) && cfg.nameSizeMm > 0 ? cfg.nameSizeMm : 2.5;
  const scale = cfg?.scaleSizeMm !== undefined && Number.isFinite(cfg.scaleSizeMm) && cfg.scaleSizeMm > 0 ? cfg.scaleSizeMm : name * 0.8;
  const showScale = cfg?.showScale !== false;
  const rule = cfg?.rule !== false;
  const below = cfg?.scalePosition ?? 'below';
  const altura = 3.5 + (rule ? 1 : 0) + (showScale && below === 'below' ? 0.5 + scale : 0);
  return Math.max(TITLE_RESERVE_MIN_MM, altura + TITLE_EDGE_GAP_MM);
}
