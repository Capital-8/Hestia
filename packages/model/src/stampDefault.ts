import { sheetInnerBox, type Sheet } from './sheet.ts';
import { STAMP_COMPACT_ID } from './stamp.ts';
import { STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID } from './stampPro.ts';

/**
 * Selo com que uma folha NOVA nasce, pelo espaço útil (serve para retrato e papel personalizado): lateral em folhas
 * grandes (A0 e A1), faixa onde ela cabe inteira (A2 e A3 deitada), canto em A3 em pé e compacto em A4 ou menor.
 * Folha existente sem `stamp` continua no clássico.
 */
export function selosDeFolhaNova(s: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Partial<Pick<Sheet, 'margins' | 'paperMm'>>): string {
  const box = sheetInnerBox(s);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w >= 500 && h >= 500) return STAMP_PRO_SIDE_ID;
  if (w >= 385 - 1e-6 && h >= 180) return STAMP_PRO_STRIP_ID;
  if (w >= 250 && h >= 350) return STAMP_PRO_CORNER_ID;
  return STAMP_COMPACT_ID;
}

/** A folha nova com o selo do tamanho dela (usar depois de escolher papel, orientação e margens). */
export const folhaComSelo = <T extends Parameters<typeof selosDeFolhaNova>[0]>(s: T): T & { stamp: { templateId: string } } => ({ ...s, stamp: { templateId: selosDeFolhaNova(s) } });
