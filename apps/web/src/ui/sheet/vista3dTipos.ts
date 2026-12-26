/**
 * Mensagens entre a prancha e o worker da vista 3D vetorial.
 */
import type { ResolvedLevel } from '@hestia/engine';
import type { StatsVista3dPartesWasm } from '@hestia/geom';
import type { Id, Project, SheetViewport } from '@hestia/model';
import type { ItemVista3d } from './vista3dItem.ts';

/**
 * Chave interna do cálculo incremental por pavimento no worker. DESLIGADA: o programa recalcula a cena inteira a cada
 * edição, porque as sequências sorteadas ainda acham diferença sem causa identificada com ele ligado. Só teste a liga.
 */
export const CHAVE_VISTA3D = { incremental: false };

export interface KernelV2Vista3d {
  fatiaA: boolean;
  fatiaB: boolean;
  sombra: boolean;
}

export interface DiagVista3d {
  recvMs: number;
  wasmMs: number;
  atualizarMs: number;
  hlrMs: number;
  postMs: number;
  stats: StatsVista3dPartesWasm | null;
}

export interface MensagemCalcular {
  tipo?: 'calcular';
  id: number;
  versao: number;
  sig3d?: string;
  projeto?: Project;
  resetResolvidos?: boolean;
  limparResolvidos?: Id[];
  viewports: SheetViewport[];
  resolvedPorNivel?: Record<Id, ResolvedLevel>;
  urlWasm?: string;
  kernelV2: KernelV2Vista3d;
}

export type MensagemVista3d =
  | { tipo: 'aquecer'; urlWasm?: string; kernelV2: KernelV2Vista3d }
  | MensagemCalcular;

export interface ItemRespostaVista3d extends ItemVista3d {
  viewportId: string;
  chave: string;
}

export interface RespostaVista3d {
  id: number;
  versao: number;
  itens: ItemRespostaVista3d[];
  erro: string | null;
  diag?: DiagVista3d;
}

export function chaveViewport3d(vp: SheetViewport): string {
  return JSON.stringify([vp.id, vp.view, vp.at.x, vp.at.y, vp.size.w, vp.size.h, vp.scale]);
}
