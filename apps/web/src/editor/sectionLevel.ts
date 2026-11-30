import type { SectionResult } from '@hestia/engine';
import { pickSectionLevel, pickSectionLevelGrip, screenToWorld, sectionLevelLine } from '@hestia/render';
import type { Command, Id, Project, SectionLevelExtent } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import type { ScreenPt, SectionHit } from './sectionPick.ts';

/**
 * Seleção e edição da linha de nível no corte e na elevação (issue #46). O nível não é elemento do modelo: a seleção usa
 * `useUi.selectedLevel` (a mesma do 3D, que o painel Propriedades já mostra) e a geometria vem do `SectionResult`.
 *
 * Pontos de extensão para as alças da cabeça (issue #47): o pick de alça (`sectionLevelGripAt`) e o comando de gravação
 * (`sectionLevelExtentCommand`) ficam aqui; a cabeça nova entra como outro tipo de alça no mesmo fluxo de arraste de
 * `ViewportCanvas` (`sectionLevelDrag` e `sectionLevelGripDrag`).
 */

/** Tolerância de clique na linha de nível, em pixels de tela. */
export const LEVEL_PICK_PX = 6;
/** Tolerância das alças das pontas, em pixels de tela. */
export const LEVEL_GRIP_PX = 8;
/** Arrasto mínimo (px) para o gesto valer como edição: abaixo disso é só clique. */
export const LEVEL_DRAG_MIN_PX = 4;

/** Alvo de um clique na vista de corte: um nível ou o elemento (ou o vazio, `null`) que a seleção comum trata. */
export type SectionClickTarget = { kind: 'level'; id: Id } | { kind: 'element'; id: Id | null };

/**
 * Decide o alvo do clique: elementos e anotações vencem a linha de nível (a linha atravessa paredes); o nível vence o
 * terreno (o solo coincide com o nível de cota zero) e o vazio. Com Shift/Ctrl (`additive`), o nível não entra na seleção.
 */
export function resolveSectionClick(hit: SectionHit | null, levelId: Id | null, additive: boolean): SectionClickTarget {
  if (hit && hit.kind !== 'site') return { kind: 'element', id: hit.id };
  if (levelId && !additive) return { kind: 'level', id: levelId };
  return { kind: 'element', id: hit?.id ?? null };
}

/** Cota do nível durante o arraste: desloca a cota de partida pelo movimento vertical, arredondada ao centímetro. */
export function levelDragElevation(startElevation: number, startY: number, currentY: number): number {
  return Math.round((startElevation + (currentY - startY)) * 100) / 100;
}

/** Extensão nova ao arrastar uma ponta: a outra fica onde está; o `t` arrastado vai ao centímetro. `null` se as pontas coincidem. */
export function levelExtentAfterGrip(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, grip: 'min' | 'max', x: number): SectionLevelExtent | null {
  const { x0, x1 } = sectionLevelLine(length, extents, levelId);
  const nx = Math.round(x * 100) / 100;
  const a = grip === 'min' ? nx : x0;
  const b = grip === 'max' ? nx : x1;
  if (Math.abs(b - a) < 0.01) return null;
  return { a: Math.min(a, b), b: Math.max(a, b) };
}

/** Comando que grava a extensão da linha do nível na vista; `null` quando nada muda. */
export function sectionLevelExtentCommand(p: Project, sectionId: Id, levelId: Id, extent: SectionLevelExtent | null): Command | null {
  if (!extent) return null;
  const atual = p.views.find((v) => v.id === sectionId)?.levelExtents?.[levelId];
  if (atual && Math.min(atual.a, atual.b) === extent.a && Math.max(atual.a, atual.b) === extent.b) return null;
  return { type: 'setSectionLevelExtent', sectionId, levelId, extent };
}

interface Contexto {
  result: SectionResult;
  extents: Readonly<Record<Id, SectionLevelExtent>> | undefined;
  zoom: number;
  point: { x: number; y: number };
  sectionId: Id;
}

function contexto(s: ScreenPt): Contexto | null {
  const v = editor.viewport();
  const sectionId = useUi.getState().sectionId;
  const result = sectionId ? editor.sectionOf(sectionId) : null;
  if (!v || !result || !sectionId) return null;
  const extents = editor.project.views.find((x) => x.id === sectionId)?.levelExtents;
  return { result, extents, zoom: v.zoom, point: screenToWorld(v, s), sectionId };
}

/** Nível sob o ponto da tela na vista de corte aberta (ou só o `onlyLevelId`, com a tolerância dada em pixels). */
export function sectionLevelAt(s: ScreenPt, onlyLevelId?: Id, tolerancePx = LEVEL_PICK_PX): Id | null {
  const c = contexto(s);
  return c ? pickSectionLevel(c.result, c.extents, c.point, tolerancePx / c.zoom, editor.viewScale(), onlyLevelId) : null;
}

/** Alça da ponta da linha do nível sob o ponto da tela. */
export function sectionLevelGripAt(s: ScreenPt, levelId: Id): 'min' | 'max' | null {
  const c = contexto(s);
  return c ? pickSectionLevelGrip(c.result, c.extents, levelId, c.point, LEVEL_GRIP_PX / c.zoom) : null;
}
