import type { Id, StairType } from '@hestia/model';
import { stairTypeId, type StairCreateOptions } from './stairCommands.ts';
import type { ToolEnv } from './types.ts';

/*
 * Dados da barra que o traço 3D da escada lê: tipo, largura e as opções de criação. O nível e a base vêm do clique
 * (plano de trabalho), não daqui.
 */

export function dadosDaEscada3d(env: ToolEnv, wantTypeId?: Id): { type: StairType | null; width: number } {
  const p = env.project();
  const id = stairTypeId(p, wantTypeId);
  return { type: id ? p.stairTypes[id] ?? null : null, width: env.options().stairRun?.width ?? 1.2 };
}

export interface CotasDaEscada3d {
  typeId?: Id;
  topLevelId?: Id | null;
  baseOffset?: number;
  topOffset?: number;
  height?: number;
}

export function opcoesDaEscada3d(env: ToolEnv, o: CotasDaEscada3d): StairCreateOptions {
  return {
    ...(o.typeId !== undefined ? { typeId: o.typeId } : {}),
    ...(o.topLevelId !== undefined ? { topLevelId: o.topLevelId } : {}),
    ...(o.baseOffset !== undefined ? { baseOffset: o.baseOffset } : {}),
    ...(o.topOffset !== undefined ? { topOffset: o.topOffset } : {}),
    ...(o.height !== undefined ? { height: o.height } : {}),
    mark: env.options().placementMark ?? '',
    comments: env.options().placementComments ?? '',
  };
}
