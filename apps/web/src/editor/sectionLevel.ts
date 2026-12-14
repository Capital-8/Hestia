import type { SectionResult } from '@hestia/engine';
import { pickSectionLevel, pickSectionLevelGrip, pickSectionLevelHeadHandle, sectionLevelLine } from '@hestia/render';
import { sectionLevelHeadIsZero, type Command, type Id, type Project, type SectionLevelExtent, type SectionLevelHead } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import type { ScreenPt, SectionHit } from './sectionPick.ts';
import { telaParaDesenho } from './mapeamentoCorte.ts';

/**
 * Seleção e edição da linha de nível no corte e na elevação (issue #46). O nível não é elemento do modelo: a seleção usa
 * `useUi.selectedLevel` (a mesma do 3D, que o painel Propriedades já mostra) e a geometria vem do `SectionResult`.
 *
 * Cabeça do nível (issue #47): `sectionLevelHeadHandleAt` acha a bolinha de arraste e o botão de quebra,
 * `levelHeadAfterDrag` e `levelBreakToggleHead` calculam a cabeça nova e `sectionLevelHeadCommand` a grava
 * (`setSectionLevelHead`, um passo de desfazer). O arraste vive em `ViewportCanvas` (`sectionLevelHeadDrag`).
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

/**
 * Nível sob o cursor para o realce de hover (antes do clique): a mesma prioridade do clique — elemento ou anotação
 * vence a linha; o nível vence o terreno (`site`) e o vazio. O nível já selecionado não ganha destaque extra.
 */
export function resolveSectionLevelHover(hit: SectionHit | null, levelId: Id | null, selectedLevel: Id | null): Id | null {
  if (hit && hit.kind !== 'site') return null;
  return levelId && levelId !== selectedLevel ? levelId : null;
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

/** Cabeça padrão da quebra, em mm de papel: trecho horizontal e desnível (a cabeça sobe). */
const BREAK_DX_MM = 3;
const BREAK_DY_MM = 6;

const cm = (v: number): number => Math.round(v * 100) / 100;

/** Cabeça nova ao arrastar a bolinha: o deslocamento de partida mais o movimento do cursor, no centímetro. */
export function levelHeadAfterDrag(start: SectionLevelHead | undefined, from: { x: number; y: number }, to: { x: number; y: number }): SectionLevelHead {
  return { dx: cm((start?.dx ?? 0) + to.x - from.x), dy: cm((start?.dy ?? 0) + to.y - from.y) };
}

/** Liga ou desliga a quebra: com cabeça deslocada, volta à ponta (`undefined`); sem ela, sobe um desnível padrão em mm de papel. */
export function levelBreakToggleHead(current: SectionLevelHead | undefined, scale: number): SectionLevelHead | undefined {
  if (!sectionLevelHeadIsZero(current)) return undefined;
  const m = (Number.isFinite(scale) && scale > 0 ? scale : 100) / 1000;
  return { dx: cm(BREAK_DX_MM * m), dy: Math.max(0.01, cm(BREAK_DY_MM * m)) };
}

/** Comando que grava a cabeça do nível na vista; `null` quando nada muda. */
export function sectionLevelHeadCommand(p: Project, sectionId: Id, levelId: Id, head: SectionLevelHead | undefined): Command | null {
  const atual = p.views.find((v) => v.id === sectionId)?.levelHeads?.[levelId];
  const zero = sectionLevelHeadIsZero(head);
  if (zero ? sectionLevelHeadIsZero(atual) : atual?.dx === head!.dx && atual?.dy === head!.dy) return null;
  return { type: 'setSectionLevelHead', sectionId, levelId, head: zero ? undefined : head };
}

interface Contexto {
  result: SectionResult;
  heads: Readonly<Record<Id, SectionLevelHead>> | undefined;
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
  const view = editor.project.views.find((x) => x.id === sectionId);
  return { result, extents: view?.levelExtents, heads: view?.levelHeads, zoom: v.zoom, point: telaParaDesenho(v, s), sectionId };
}

/** Nível sob o ponto da tela na vista de corte aberta (ou só o `onlyLevelId`, com a tolerância dada em pixels). */
export function sectionLevelAt(s: ScreenPt, onlyLevelId?: Id, tolerancePx = LEVEL_PICK_PX): Id | null {
  const c = contexto(s);
  return c ? pickSectionLevel(c.result, c.extents, c.point, tolerancePx / c.zoom, editor.viewScale(), onlyLevelId, c.heads) : null;
}

/** Alça da ponta da linha do nível sob o ponto da tela. */
export function sectionLevelGripAt(s: ScreenPt, levelId: Id): 'min' | 'max' | null {
  const c = contexto(s);
  return c ? pickSectionLevelGrip(c.result, c.extents, levelId, c.point, LEVEL_GRIP_PX / c.zoom) : null;
}

/** Bolinha de arraste ou botão de quebra da cabeça do nível sob o ponto da tela. */
export function sectionLevelHeadHandleAt(s: ScreenPt, levelId: Id): 'grip' | 'break' | null {
  const c = contexto(s);
  return c ? pickSectionLevelHeadHandle(c.result, c.extents, c.heads, levelId, c.point, LEVEL_GRIP_PX / c.zoom, editor.viewScale()) : null;
}
