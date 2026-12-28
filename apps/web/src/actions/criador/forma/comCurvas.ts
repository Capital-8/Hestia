/** `forma.curva`: a forma usa a curva traçada pelo nome, já dentro dos limites de pontos, sem redigitar coordenadas. */

import { ActionError, type JsonValue } from '@hestia/action-api';
import type { JsonObject } from '../../content/common.ts';
import { comprimento, reamostrar } from './curva.ts';
import { doEspaco } from './planos.ts';
import { lerCurva, type Curva } from './sessao.ts';

const MAX_CONTORNO = 200;
const MAX_BARRA = 64;

const arred = (p: readonly number[]): number[] => p.map((v) => Math.round(v * 10) / 10);

function emMm(id: string): Curva & { mm: NonNullable<Curva['mm']> } {
  const c = lerCurva(id);
  if (!c.mm || !c.plano) throw new ActionError('invalid_params', `a curva "${id}" só tem pixels: trace com "plano" para usá-la numa forma`);
  return c as Curva & { mm: NonNullable<Curva['mm']> };
}

/** Une várias curvas num caminho só, virando a seguinte quando a ponta final dela está mais perto. */
function unir(listas: number[][][]): number[][] {
  const d = (a: number[], b: number[]): number => Math.hypot(...a.map((v, i) => v - b[i]!));
  return listas.reduce((tudo, l) => {
    if (tudo.length === 0) return l;
    const fim = tudo[tudo.length - 1]!;
    return [...tudo, ...(d(fim, l[0]!) <= d(fim, l[l.length - 1]!) ? l : [...l].reverse())];
  }, [] as number[][]);
}

/** Troca `curva` por `pontos`; sem `curva`, devolve a forma como veio. */
export function comCurvas(valor: JsonValue | undefined): JsonValue | undefined {
  const o = valor as JsonObject | undefined;
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.curva === undefined) return valor;
  const ids = (Array.isArray(o.curva) ? o.curva : [o.curva]).map(String);
  const curvas = ids.map(emMm);
  const resto: Record<string, JsonValue> = { ...o };
  delete resto.curva;
  if (o.tipo === 'barra') {
    const linha = unir(curvas.map((c) => c.mm));
    const fechada = o.fechado === true || (curvas.length === 1 && curvas[0]!.fechada);
    const n = Math.max(2, Math.min(MAX_BARRA, Math.ceil(comprimento(linha, fechada) / 25) + 1));
    return { ...resto, fechado: fechada, pontos: reamostrar(linha, n, fechada).map(arred), suave: false } as JsonValue;
  }
  if (o.tipo === 'contorno') {
    const eixo = curvas[0]!.plano!.eixo;
    if (curvas.some((c) => c.plano!.eixo !== eixo)) throw new ActionError('invalid_params', 'as curvas de um contorno precisam estar em planos do mesmo eixo');
    if (o.eixo !== undefined && o.eixo !== eixo) throw new ActionError('invalid_params', `a curva foi traçada num plano do eixo ${eixo}: omita "eixo" ou use "${eixo}"`);
    const linha = unir(curvas.map((c) => c.mm.map((q) => doEspaco(q, eixo))));
    const n = Math.max(3, Math.min(MAX_CONTORNO, Math.ceil(comprimento(linha, true) / 10)));
    const inicio = o.inicio ?? (typeof o.comprimento === 'number' ? curvas[0]!.plano!.valor - o.comprimento / 2 : 0);
    return { ...resto, eixo, inicio, pontos: reamostrar(linha, n, true).map(arred), suave: false } as JsonValue;
  }
  throw new ActionError('invalid_params', '"curva" vale nas formas "contorno" e "barra"');
}
