import { isComponent, levelElevation, type Id, type Project } from '@hestia/model';
import type { LigacaoAberta } from './tuboApoio.ts';

/*
 * Referencial de Z do traçado 3D (um só, explícito e centralizado).
 *
 * - O modelo grava `z` RELATIVO ao nível do elemento (`Component.z`, extremos de tubo, `posicaoMundo` das ligações).
 * - A vista 3D (raio, superfícies, prévia) trabalha em z ABSOLUTO (elevação do nível + z relativo).
 *
 * Regra: todo cálculo de snap, inferência e prévia no 3D usa z ABSOLUTO; a conversão para o z relativo ao nível de gravação
 * acontece só na borda, por estas funções, e em nenhum outro lugar. Em nível de elevação 0 as duas formas coincidem.
 */

export type V3q = [number, number, number];

/** Elevação (m) do nível. */
export function elevacaoDoNivel(p: Project, levelId: Id): number {
  return levelElevation(p, levelId);
}

/** Z relativo ao nível -> z absoluto. */
export function zAbsoluto(p: Project, levelId: Id, zRelativo: number): number {
  return zRelativo + elevacaoDoNivel(p, levelId);
}

/** Z absoluto -> z relativo ao nível de gravação. */
export function zRelativo(p: Project, levelId: Id, zAbs: number): number {
  return zAbs - elevacaoDoNivel(p, levelId);
}

/** Ponto com z relativo ao nível -> ponto absoluto. */
export function paraAbsoluto(p: Project, levelId: Id, v: readonly number[]): V3q {
  return [v[0] ?? 0, v[1] ?? 0, zAbsoluto(p, levelId, v[2] ?? 0)];
}

/** Ponto absoluto -> ponto com z relativo ao nível de gravação. */
export function paraRelativo(p: Project, levelId: Id, v: readonly number[]): V3q {
  return [v[0] ?? 0, v[1] ?? 0, zRelativo(p, levelId, v[2] ?? 0)];
}

/** Nível do componente `id` (ou null se não for componente). */
export function nivelDoComponente(p: Project, id: Id): Id | null {
  const e = p.elements[id];
  return e && isComponent(e) ? e.levelId : null;
}

/** Posição absoluta da ligação aberta (a `posicaoMundo` do motor é relativa ao nível do dono). */
export function posicaoAbsolutaDaLigacao(p: Project, ab: LigacaoAberta): V3q {
  const nivel = nivelDoComponente(p, ab.componentId);
  const pos = ab.lig.posicaoMundo;
  return nivel === null ? [pos[0], pos[1], pos[2]] : paraAbsoluto(p, nivel, pos);
}
