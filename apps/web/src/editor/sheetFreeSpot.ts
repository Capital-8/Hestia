import { sheetInnerBox, type Sheet, type SheetViewport } from '@hestia/model';
import { STAMP_H, STAMP_W } from '@hestia/render';
import { viewTitleReserveMm } from './sheetTitle.ts';

/** Folga entre a caixa da vista e a área de desenho / as outras vistas (mm de papel). */
export const SPACING_MM = 10;

type Size = { w: number; h: number };
type Rect = { x: number; y: number; w: number; h: number };

/**
 * Primeiro lugar livre para uma caixa nova na prancha, com 10 mm de afastamento das vistas existentes (e das já
 * planejadas) e sem tocar o carimbo; null se não houver. É o que o "Adicionar vista", a inserção em lote e a prévia usam.
 *
 * Só quando não há lugar com os 10 mm, o afastamento vertical encolhe até a altura reservada ao título (que continua
 * sem cobrir nada): duas fileiras de vistas não são recusadas por poucos milímetros de folga.
 */
export function freeSpotFor(sheet: Sheet, planned: readonly SheetViewport[], size: Size, stampBox?: Rect): { x: number; y: number } | null {
  const inner = sheetInnerBox(sheet);
  const stamp: Rect = stampBox ?? { x: inner.x1 - STAMP_W, y: inner.y0, w: STAMP_W, h: STAMP_H };
  const reserve = viewTitleReserveMm(sheet);
  const selo = { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h };
  const cruza = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }): boolean =>
    a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
  const procurar = (vertical: number): { x: number; y: number } | null => {
    // O título fica abaixo da caixa; o afastamento vertical entre vistas é o que o acomoda.
    const obstacles = [...sheet.viewports, ...planned].map((v) => ({
      x0: v.at.x - SPACING_MM,
      y0: v.at.y - vertical,
      x1: v.at.x + v.size.w + SPACING_MM,
      y1: v.at.y + v.size.h + vertical,
    }));
    // Posições candidatas: o canto da área útil e as bordas livres de cada obstáculo (não uma grade fixa de 10 mm, que
    // perdia vãos apertados de medidas decimais entre dois detalhes).
    const xCand = [...new Set([inner.x0, ...[...obstacles, selo].map((o) => o.x1)])].sort((a, b) => a - b);
    const yCand = [...new Set([inner.y0 + reserve, ...[...obstacles, selo].map((o) => o.y1)]), stamp.y + stamp.h + reserve].sort((a, b) => a - b);
    for (const atY of yCand) {
      if (atY < inner.y0 + reserve - 1e-6 || atY + size.h > inner.y1 + 1e-6) continue;
      for (const x0 of xCand) {
        if (x0 < inner.x0 - 1e-6 || x0 + size.w > inner.x1 + 1e-6) continue;
        const caixa = { x0, y0: atY, x1: x0 + size.w, y1: atY + size.h };
        const comTitulo = { x0, y0: atY - reserve, x1: x0 + size.w, y1: atY + size.h };
        if (cruza(comTitulo, selo)) continue;
        if (obstacles.some((o) => cruza(caixa, o))) continue;
        return { x: x0, y: atY };
      }
    }
    return null;
  };
  return procurar(SPACING_MM) ?? (reserve < SPACING_MM ? procurar(reserve) : null);
}
