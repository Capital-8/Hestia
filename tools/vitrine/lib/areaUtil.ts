/** Área útil da casa: soma dos ambientes de todos os pavimentos, como o quadro de áreas os mede. */
import { resolveRooms } from '@hestia/engine';
import type { Project } from '@hestia/model';

export function areaUtilDosAmbientes(p: Project): number {
  return p.levels.reduce((total, l) => total + resolveRooms(p, l.id).reduce((s, r) => s + (r.polygon && r.problem === null && r.duplicateOf === undefined ? r.area : 0), 0), 0);
}

/** A linha da capa com a área calculada. */
export const textoDaArea = (p: Project): string => `cerca de ${Math.round(areaUtilDosAmbientes(p))} m² de área útil`;
