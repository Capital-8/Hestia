/** Utilitários puros do núcleo do chat (sem dependência de Node ou DOM). */

import type { JsonValue } from '../types.ts';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Gera identificador hexadecimal aleatório usando Web Crypto (Node 19+ e WebView/Browser). */
export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < bytes; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Rehearsal {
  readonly created: number;
  readonly changed: number;
  readonly deleted: number;
  readonly errors: readonly string[];
}

export type ApplyResult =
  | { readonly ok: true; readonly applied: number; readonly rev: number; readonly rehearsal: Rehearsal }
  | {
      readonly ok: false;
      readonly code: 'conflict' | 'invalid_params' | 'unsupported' | 'forbidden' | 'internal';
      readonly message: string;
      readonly rev: number;
    };

export type UndoResult =
  | { readonly ok: true; readonly rev: number }
  | { readonly ok: false; readonly code: 'empty' | 'undo_not_mine'; readonly message: string };

export interface ActionRunOutput {
  readonly rev: number;
  readonly commands: readonly unknown[];
  readonly result?: JsonValue;
}

export interface ApplyOptions {
  readonly dryRun?: boolean;
  readonly baseRev?: number;
  readonly group?: string;
}

/** Diff do ensaio: contagens do host + ids tocados, sem inventar estado. */
/** Acima deste número de elementos apagados num lote, a confirmação é sempre pedida (mesmo com a opção desligada). */
export const EXCLUSAO_FORCADA_MIN = 5;

/** Lote apaga muitos elementos? Conta ids de `deleteElements` e comandos de remoção de tipo/objeto. */
export function exclusaoEmMassa(commands: readonly unknown[]): boolean {
  let total = 0;
  for (const bruto of commands) {
    if (!isRecord(bruto)) continue;
    if (bruto.type === 'deleteElements' && Array.isArray(bruto.ids)) total += bruto.ids.length;
    else if (typeof bruto.type === 'string' && /^delete|^remove/.test(bruto.type) && bruto.type !== 'deleteElements') total += 1;
    if (total >= EXCLUSAO_FORCADA_MIN) return true;
  }
  return false;
}

export interface ProposalDiff {
  readonly created: number;
  readonly changed: number;
  readonly deleted: number;
  readonly commands: number;
  readonly touched: readonly string[];
}

export function diffOf(commands: readonly unknown[], rehearsal: Rehearsal): ProposalDiff {
  const touched: string[] = [];
  for (const bruto of commands) {
    if (!isRecord(bruto)) continue;
    const nivel = isRecord(bruto.level) ? bruto.level : undefined;
    const parede = isRecord(bruto.wall) ? bruto.wall : undefined;
    const id = typeof nivel?.id === 'string' ? nivel.id : typeof parede?.id === 'string' ? parede.id : undefined;
    if (id) touched.push(id);
    for (const item of Array.isArray(bruto.ids) ? bruto.ids : []) {
      if (typeof item === 'string') touched.push(item);
    }
  }
  return {
    created: rehearsal.created,
    changed: rehearsal.changed,
    deleted: rehearsal.deleted,
    commands: commands.length,
    touched,
  };
}
