import type { Vec2 } from '@hestia/geom';
import { pegadaDoComponente } from '@hestia/engine';
import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { previaPlantaComplemento } from './rotacaoTresEixos.ts';
import type { PreviewItem } from './types.ts';

/** Deslocamento nulo da prévia. */
const ZERO: Vec2 = { x: 0, y: 0 };

/**
 * Contorno da pegada em planta de uma instância (só os anéis externos): é o fantasma da ferramenta Componente, do
 * arrasto na seleção e do Colar. `delta` desloca os anéis para a posição de destino sem tocar no modelo.
 */
export function pegadaPreviewItems(p: Project, c: Component, delta: Vec2 = ZERO, dashed = true): PreviewItem[] {
  const out: PreviewItem[] = [];
  for (const poly of pegadaDoComponente(p, c)) {
    const ring = poly[0];
    if (!ring || ring.length < 3) continue;
    out.push({ kind: 'polygon', ring: ring.map((q) => ({ x: q.x + delta.x, y: q.y + delta.y })), dashed });
  }
  const fam = p.componentFamilies?.[c.familyId];
  if (c.inclinacao !== undefined || (fam?.ligacoes?.length ?? 0) > 0) {
    const deslocado: Component = delta.x !== 0 || delta.y !== 0 ? { ...c, x: c.x + delta.x, y: c.y + delta.y } : c;
    out.push(...previaPlantaComplemento(p, deslocado));
  }
  return out;
}

/** Fantasmas da pegada dos componentes `ids` (os que existem no projeto), deslocados por `delta`. */
export function componentGhostItems(p: Project, ids: readonly Id[], delta: Vec2 = ZERO): PreviewItem[] {
  const out: PreviewItem[] = [];
  for (const id of ids) {
    const c = p.elements[id];
    if (isComponent(c)) out.push(...pegadaPreviewItems(p, c, delta));
  }
  return out;
}

/**
 * Fantasmas da pegada dos componentes com as poses finais do arrasto (posição E rotação), sem deslocamento simples: a pegada é
 * recalculada na pose de destino para o encaixe girado aparecer na prévia.
 */
export function componentGhostItemsNasPoses(
  p: Project,
  poses: ReadonlyMap<Id, { x: number; y: number; rotation: number }>,
): PreviewItem[] {
  const out: PreviewItem[] = [];
  for (const [id, pose] of poses) {
    const c = p.elements[id];
    if (!isComponent(c)) continue;
    // Translação pura reaproveita a pegada em cache da instância original: a prévia da matriz/cópia de centenas de
    // componentes não refaz a união de cada peça a cada movimento do cursor.
    if (pose.rotation === c.rotation) {
      out.push(...pegadaPreviewItems(p, c, { x: pose.x - c.x, y: pose.y - c.y }));
      continue;
    }
    out.push(...pegadaPreviewItems(p, { ...c, x: pose.x, y: pose.y, rotation: pose.rotation }));
  }
  return out;
}
