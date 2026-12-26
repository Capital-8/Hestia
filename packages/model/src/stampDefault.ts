import { sheetInnerBox, type Sheet } from './sheet.ts';
import { STAMP_CLASSIC_ID, STAMP_COMPACT_ID } from './stamp.ts';
import { STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID } from './stampPro.ts';

/**
 * Selo com que uma folha NOVA criada pelo usuário nasce, pelo espaço útil (serve para retrato e papel personalizado):
 * lateral em folhas grandes (A0 e A1), faixa em A2 deitada, canto em A2/A3 em pé e compacto em A4 ou menor. A3 deitada
 * fica no clássico: faixa e canto completos tiram o lugar de vistas e legendas que hoje cabem nela. Folha existente sem
 * `stamp` continua no clássico, assim como as folhas geradas automaticamente, cujo leiaute conta com ele.
 */
export function selosDeFolhaNova(s: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Partial<Pick<Sheet, 'margins' | 'paperMm'>>): string {
  const box = sheetInnerBox(s);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w >= 500 && h >= 500) return STAMP_PRO_SIDE_ID;
  if (w >= 500 && h >= 180) return STAMP_PRO_STRIP_ID;
  if (w >= 250 && h >= 350) return STAMP_PRO_CORNER_ID;
  if (w >= 300 && h >= 180) return STAMP_CLASSIC_ID;
  return STAMP_COMPACT_ID;
}
