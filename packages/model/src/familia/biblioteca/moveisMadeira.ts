import type { Corpo } from '../tiposCorpo.ts';
import type { PapelPeca, Peca } from '../tipos.ts';
import { caixa } from './geradoresFormas.ts';
import { bloco, placaX, placaY } from './novosApoio.ts';

/*
 * Peça de madeira dos móveis montados como na marcenaria: cada régua, travessa ou perna entra na lista de corte (`Peca`) e no
 * 3D (`Corpo` com arestas quebradas) com as mesmas medidas. A menor medida vira a espessura da peça. Fórmulas em mm.
 */

/** `espiga` prolonga só o corpo 3D nas duas pontas, para entrar na perna afunilada (a peça mantém a medida de corte). */
type Extra = { quando?: string; repetir?: string; papel?: PapelPeca; raio?: string; aresta?: string; espiga?: { eixo: 'x' | 'y'; mm: number } };

export interface PecaDeMadeira { peca: Peca; corpo: Corpo }

/** Direção da menor medida da peça (a espessura, na lista de corte). */
export type Espessura = 'x' | 'y' | 'z';

export function madeira(
  id: string, nome: string, esp: Espessura, x: string, y: string, z: string, dx: string, dy: string, dz: string, material: string, extra: Extra = {},
): PecaDeMadeira {
  const { quando, repetir, papel = 'travessa', raio = '3', aresta = '2', espiga } = extra;
  const q = { ...(quando === undefined ? {} : { quando }), ...(repetir === undefined ? {} : { repetir }) };
  const peca = esp === 'x'
    ? placaX(id, nome, papel, x, y, z, dy, dz, dx, material, q)
    : esp === 'y' ? placaY(id, nome, papel, x, y, z, dx, dz, dy, material, q) : bloco(id, nome, x, y, z, dx, dy, dz, material, { papel, ...q });
  const cx = espiga?.eixo === 'x' ? `(${dx}) + ${2 * espiga.mm}` : dx;
  const cy = espiga?.eixo === 'y' ? `(${dy}) + ${2 * espiga.mm}` : dy;
  return { peca, corpo: caixa(`${id}Corpo`, nome, `(${x}) + (${dx}) / 2`, `(${y}) + (${dy}) / 2`, z, cx, cy, dz, raio, aresta, material, q) };
}

export const pecasDe = (ps: readonly PecaDeMadeira[]): Peca[] => ps.map((p) => p.peca);
export const corposDe = (ps: readonly PecaDeMadeira[]): Corpo[] => ps.map((p) => p.corpo);

/** Corpo de peça em pé (perna, montante, coluna, lateral): o veio da madeira sobe com a peça em vez de atravessá-la. */
export const veioEmPe = (c: Corpo): Corpo => ({ ...c, variarVeio: 'cruzado' });
export const emPe = (p: PecaDeMadeira): PecaDeMadeira => ({ peca: p.peca, corpo: veioEmPe(p.corpo) });
