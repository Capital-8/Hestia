import { union, type MultiPolygon } from '@hestia/geom';
import type { Ring } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { AVISO, AVISO_ALPHA } from '../aviso.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import { ownerOf, sectionItems, type SectionItem } from './pick.ts';

const ringsOf = (m: MultiPolygon): Ring[] => m.flatMap((p) => p);

/**
 * Realce por seleção e por cursor (decisão 0016, seção "Seleção em cortes e elevações"). Um item selecionado (ou cujo
 * dono está selecionado) ganha contorno na cor de seleção e preenchimento translúcido (0,25) sobre as partes visíveis.
 * O item sob o cursor, se não estiver selecionado, ganha só um contorno fraco. Vai por último, por cima do desenho.
 * Corte unido: as peças guardam a origem (`parts`), então só a parte do dono selecionado é realçada. Sem `parts` (o
 * motor não separa as origens), vale o item inteiro.
 */
export function highlightOps(s: SectionResult, hl: { selection: Id[]; hover: Id | null; aviso?: Id[] }, theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[]): void {
  const aviso = new Set(hl.aviso ?? []);
  if (hl.selection.length === 0 && hl.hover === null && aviso.size === 0) return;
  const polysOf = (item: SectionItem, id: Id): MultiPolygon => {
    if (!item.owners.some((o) => o.id === id)) return [];
    if (!item.parts) return item.polygons;
    const parts = item.parts.filter((part) => ownerOf(part.origin)?.id === id);
    if (parts.length === 0) return [];
    return parts.length === 1 ? parts[0]!.polygons : union(...parts.map((part) => part.polygons));
  };
  for (const item of sectionItems(s)) {
    // Decisão 0044: a parede em conflito ganha o amarelo do aviso por cima da seleção/cursor.
    const av = [...aviso].map((id) => polysOf(item, id)).filter((m) => m.length > 0);
    if (av.length > 0) {
      const polygons = av.length === 1 ? av[0]! : union(...av);
      fills.push({ polygons, color: AVISO, alpha: AVISO_ALPHA });
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, widthPx: 2.5, color: AVISO, alpha: 1 });
      continue;
    }
    const sel = hl.selection.map((id) => polysOf(item, id)).filter((m) => m.length > 0);
    if (sel.length > 0) {
      const polygons = sel.length === 1 ? sel[0]! : union(...sel);
      fills.push({ polygons, color: theme.select, alpha: 0.25 });
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, widthPx: 2, color: theme.select, alpha: 1 });
    } else if (hl.hover !== null) {
      const polygons = polysOf(item, hl.hover);
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, widthPx: 1.5, color: theme.select, alpha: 0.55 });
    }
  }
}
