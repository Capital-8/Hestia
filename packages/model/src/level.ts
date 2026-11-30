import type { Id, Level, Project } from './types.ts';
import { DEFAULT_VIEW_RANGE, type ViewRange } from './viewRange.ts';

/** Nível logo acima do nível `levelId` (a menor cota maior que a dele); null se ele é o mais alto. */
export function proximoNivelAcima(p: Project, levelId: Id): Id | null {
  const cota = p.levels.find((l) => l.id === levelId)?.elevation;
  if (cota === undefined) return null;
  const acima = p.levels.filter((l) => l.elevation > cota).sort((a, b) => a.elevation - b.elevation);
  return acima[0]?.id ?? null;
}

export interface LevelInput {
  id: Id;
  name: string;
  elevation: number;
  /** Omitido: intervalo de vista padrão (topo 2,30 m, corte 1,20 m, base 0 m, como o Revit). */
  viewRange?: ViewRange;
}

/** Cria um nível completo: todo `Level` precisa de `viewRange` (decisão 0013). */
export function makeLevel(l: LevelInput): Level {
  return { id: l.id, name: l.name, elevation: l.elevation, viewRange: { ...(l.viewRange ?? DEFAULT_VIEW_RANGE) } };
}
