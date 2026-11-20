import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { Familia } from './tipos.ts';

/*
 * Medidas finais do módulo (L, A, P): o que o móvel tem ao ser inserido no projeto. Gravam o `padrao` do parâmetro,
 * alargam a faixa (nunca a estreitam) e acompanham o tipo padrão, que na resolução vence o `padrao`.
 */

export type IdMedida = 'L' | 'A' | 'P';

const MEDIDA_MIN = 50;
const MEDIDA_MAX = 10000;
const FAIXA_BASE: Readonly<Record<IdMedida, { min: number; max: number }>> = {
  L: { min: 200, max: 3000 },
  A: { min: 200, max: 3000 },
  P: { min: 150, max: 1200 },
};

const ehMedida = (id: string): id is IdMedida => id === 'L' || id === 'A' || id === 'P';

/** Grava a medida final (mm) como padrão. Devolve `null` ou o motivo da recusa (família intacta). */
export function definirMedidaFinal(f: Familia, id: 'L' | 'A' | 'P', mm: number): string | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm < MEDIDA_MIN || mm > MEDIDA_MAX) {
    return `a medida precisa estar entre ${MEDIDA_MIN} e ${MEDIDA_MAX} mm`;
  }
  const p = ehMedida(id) ? f.parametros.find((x) => x.id === id) : undefined;
  if (p === undefined) return `parâmetro “${String(id)}” não existe`;
  const base = FAIXA_BASE[id];
  p.padrao = mm;
  p.min = Math.min(p.min ?? base.min, mm);
  p.max = Math.max(p.max ?? base.max, mm);
  const tipo = f.tipos?.find((t) => t.id === f.tipoPadrao);
  if (tipo !== undefined && tipo.valores[id] !== undefined) tipo.valores[id] = mm;
  if (f.caixaria) sincronizarCaixaria(f);
  return null;
}

/** Faixa e padrão atuais de uma medida, ou `null` se o parâmetro não existe. */
export function faixaDaMedida(f: Familia, id: 'L' | 'A' | 'P'): { min: number; max: number; padrao: number } | null {
  const p = ehMedida(id) ? f.parametros.find((x) => x.id === id) : undefined;
  if (p === undefined) return null;
  const base = FAIXA_BASE[id];
  return { min: p.min ?? base.min, max: p.max ?? base.max, padrao: Number(p.padrao) };
}

/** Aviso quando `mm` sai da faixa do parâmetro (a resolução limitaria o valor). */
export function avisoFaixaMedida(f: Familia, id: 'L' | 'A' | 'P', mm: number): string | null {
  const faixa = faixaDaMedida(f, id);
  if (faixa === null || !Number.isFinite(mm)) return null;
  if (mm >= faixa.min && mm <= faixa.max) return null;
  return `fora da faixa (${faixa.min}–${faixa.max} mm): o valor será limitado`;
}

/** Aplica como medida final cada L/A/P numérico de `valores` (a prévia). Devolve o 1º erro. */
export function usarPreviaComoPadrao(f: Familia, valores: Record<string, unknown>): string | null {
  for (const id of ['L', 'A', 'P'] as const) {
    const v = valores[id];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const erro = definirMedidaFinal(f, id, v);
    if (erro !== null) return erro;
  }
  return null;
}
