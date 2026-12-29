import { union, type MultiPolygon, type Ring } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { AVISO, AVISO_ALPHA } from '../aviso.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import { ownerOf, sectionItems, type SectionItem } from './pick.ts';

const ringsOf = (m: MultiPolygon): Ring[] => m.flatMap((p) => p);

export function highlightOps(s: SectionResult, hl: { selection: Id[]; hover: Id | null; aviso?: Id[] }, theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[]): void {
  const aviso = hl.aviso ?? [];
  if (hl.selection.length === 0 && hl.hover === null && aviso.length === 0) return;
  const items = sectionItems(s);
  // Antes isto era O(itens × selecionados): com 500 pontos selecionados, 250 mil varreduras por redesenho. Aqui cada item
  // entra uma vez no índice por dono, e os ids pedidos (aviso/seleção) são distribuídos aos seus itens em O(selecionados + itens).
  const itensPorDono = new Map<Id, number[]>();
  const registra = (id: Id, indice: number): void => {
    const lista = itensPorDono.get(id);
    if (lista) lista.push(indice);
    else itensPorDono.set(id, [indice]);
  };
  items.forEach((item, indice) => {
    const vistos = new Set<Id>();
    for (const o of item.owners) if (!vistos.has(o.id)) { vistos.add(o.id); registra(o.id, indice); }
    if (item.parts) for (const part of item.parts) {
      const id = ownerOf(part.origin)?.id;
      if (id !== undefined && !vistos.has(id)) { vistos.add(id); registra(id, indice); }
    }
  });
  const idsPorItem = (ids: readonly Id[]): Map<number, Id[]> => {
    const out = new Map<number, Id[]>();
    const vistos = new Set<Id>();
    for (const id of ids) {
      if (vistos.has(id)) continue;
      vistos.add(id);
      for (const indice of itensPorDono.get(id) ?? []) {
        const lista = out.get(indice);
        if (lista) lista.push(id);
        else out.set(indice, [id]);
      }
    }
    return out;
  };
  const avisosPorItem = idsPorItem(aviso);
  const selecionadosPorItem = idsPorItem(hl.selection);
  const polysOf = (item: SectionItem, id: Id): MultiPolygon => {
    if (!item.owners.some((o) => o.id === id)) return [];
    if (!item.parts) return item.polygons;
    const parts = item.parts.filter((part) => ownerOf(part.origin)?.id === id);
    if (parts.length === 0) return [];
    return parts.length === 1 ? parts[0]!.polygons : union(...parts.map((part) => part.polygons));
  };
  for (let indice = 0; indice < items.length; indice++) {
    const item = items[indice]!;
    // Decisão 0044: a parede em conflito ganha o amarelo do aviso por cima da seleção/cursor.
    const av = (avisosPorItem.get(indice) ?? []).map((id) => polysOf(item, id)).filter((m) => m.length > 0);
    if (av.length > 0) {
      const polygons = av.length === 1 ? av[0]! : union(...av);
      fills.push({ polygons, color: AVISO, alpha: AVISO_ALPHA });
      for (const ring of ringsOf(polygons)) strokes.push({ pts: ring, closed: true, widthPx: 2.5, color: AVISO, alpha: 1 });
      continue;
    }
    const sel = (selecionadosPorItem.get(indice) ?? []).map((id) => polysOf(item, id)).filter((m) => m.length > 0);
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

/** Caixa para enquadrar o desenho, com folga lateral e vertical. */
export function sectionBox(s: SectionResult): { minX: number; minY: number; maxX: number; maxY: number } {
  return { minX: -0.8, maxX: s.length + 2.2, minY: s.zMin - 0.5, maxY: s.zMax + 0.5 };
}
