import { compilar, referencias, tentar } from './expressao.ts';
import type { Expr } from './tipos.ts';

/*
 * Deslocamento da origem de um módulo aninhado (D1, montagem no 3D). Funções puras sobre o texto da origem, em mm.
 * Sem parâmetros na fórmula, o número resultante é gravado como texto. Com parâmetros, a fórmula é MANTIDA e o
 * deslocamento vira um termo fixo entre parênteses: `(<orig>) + <d>` ou `(<orig>) - <|d|>`.
 */

/** Arredonda a 0,001 mm (1 µm), a precisão de medida da família. */
const arredondarMm = (x: number): number => Math.round(x * 1000) / 1000;

/** Texto de número sem notação científica (sem `e`), para não gravar `1e+21` numa fórmula. */
function textoSemExponente(x: number, motivo: string): string {
  const t = String(x);
  if (!Number.isFinite(x) || /e/i.test(t)) throw new Error(motivo);
  return t;
}

/**
 * Devolve a nova fórmula da origem no `eixo` (0 = X, 1 = Y, 2 = Z) somando `dMm` (mm).
 * `dMm` 0 (depois de arredondado a 0,001 mm) devolve a própria expressão, sem alterá-la.
 * Erros: `deslocamento inválido` (não finito), `eixo inválido`, `origem inválida` (não faz parse, ou sem parâmetros e
 * não avalia a um número).
 */
export function deslocarOrigemAninhado(origem: [Expr, Expr, Expr], eixo: 0 | 1 | 2, dMm: number): Expr {
  if (!Number.isFinite(dMm)) throw new Error('deslocamento inválido');
  if (!Number.isInteger(eixo) || eixo < 0 || eixo > 2) throw new Error('eixo inválido');
  const expr = origem[eixo];
  const c = compilar(expr);
  if ('erro' in c) throw new Error('origem inválida');
  const d = arredondarMm(dMm);
  if (d === 0) return expr;
  if (referencias(c.no).length === 0) {
    const r = tentar(expr, {});
    if (!r.ok || typeof r.valor !== 'number') throw new Error('origem inválida');
    return textoSemExponente(arredondarMm(r.valor + d), 'origem inválida');
  }
  return d > 0
    ? `(${expr}) + ${textoSemExponente(d, 'deslocamento inválido')}`
    : `(${expr}) - ${textoSemExponente(-d, 'deslocamento inválido')}`;
}

/** Aplica `deslocarOrigemAninhado` nos três eixos, pulando os de delta 0 (a expressão fica idêntica). Devolve nova tupla. */
export function deslocarOrigem(origem: [Expr, Expr, Expr], delta: [number, number, number]): [Expr, Expr, Expr] {
  const out: [Expr, Expr, Expr] = [origem[0], origem[1], origem[2]];
  for (const eixo of [0, 1, 2] as const) {
    if (delta[eixo] === 0) continue;
    out[eixo] = deslocarOrigemAninhado(out, eixo, delta[eixo]);
  }
  return out;
}
