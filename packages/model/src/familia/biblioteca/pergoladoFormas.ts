import type { Corpo, Ponto2 } from '../tiposCorpo.ts';

/*
 * Barra deitada do pergolado (viga, caibro ou ripa): o perfil é a vista de lado da barra, com as duas pontas cortadas e os
 * entalhes de baixo, e a extrusão é a espessura. As fórmulas de sentido deixam um corpo só valer para vigas em X ou em Y.
 */

export const MAD = 'madeira';

/** Face de início do caibro `i` ao longo da viga. */
export const POS_CAIBRO = '100 + (i - 1) * passoC';

/** Face de início do pilar `k` (0..): ao longo da viga e atravessado a ela (fila da frente ou de trás). */
export const pilarX = (k: string): string => `bv + (${k} - floor(${k} / pilaresPorViga) * pilaresPorViga) * passoPil`;
export const pilarV = (k: string): string => `(${k} < pilaresPorViga ? vFrente : vFundo)`;

/** Mão-francesa de um dos lados do vão `i`: face do pilar de onde sai, eixo dela e sentido em que sobe. */
export interface LadoMao { id: string; nome: string; face: string; meio: string; sinal: 1 | -1 }
const VAO = '((i - 1) - floor((i - 1) / (pilaresPorViga - 1)) * (pilaresPorViga - 1))';
const MEIO = '(i < pilaresPorViga ? vFrente : vFundo) + secPilar / 2';
export const MAOS: readonly LadoMao[] = [
  { id: 'E', nome: 'Mão-francesa do lado esquerdo', face: `bv + ${VAO} * passoPil + secPilar`, meio: MEIO, sinal: 1 },
  { id: 'D', nome: 'Mão-francesa do lado direito', face: `bv + (${VAO} + 1) * passoPil`, meio: MEIO, sinal: -1 },
];

/** `ini`/`comp` ao longo da barra; `trans`/`esp` na direção atravessada; `z`/`alt` na altura. */
export interface Medidas { ini: string; trans: string; z: string; comp: string; alt: string; esp: string }

interface Acabamento {
  /** Comprimento do corte decorativo das pontas; ausente = ponta no esquadro. */
  corte?: string;
  /** Início de cada entalhe de baixo; a largura é a da viga (`vb`) e a altura é `ent`. */
  entalhes: readonly string[];
  /** A ponta de trás morre na parede, apoiada na viga de parede. */
  parede?: boolean;
  quando?: string;
  repetir?: string;
  aresta?: string;
}

const TRECHOS = 7;
const f = (v: number): string => String(Math.round(v * 1e5) / 1e5);

/** Ponta: face de topo com 45 % da altura e, embaixo, chanfro reto ou meia-cana (côncava). Do canto de baixo até a face. */
function ponta(corte: string, alt: string): Array<[string, string]> {
  return Array.from({ length: TRECHOS + 1 }, (_, k): [string, string] => {
    const t = k / TRECHOS;
    const a = (t * Math.PI) / 2;
    return [
      `(${corte}) * (ponta == "concavo" ? ${f(Math.cos(a))} : ${f(1 - t)})`,
      `(${alt}) * 0.55 * (ponta == "concavo" ? ${f(Math.sin(a))} : ${f(t)})`,
    ];
  });
}

export function barra(id: string, nome: string, ao: 'viga' | 'caibro', m: Medidas, a: Acabamento): Corpo {
  const entalhes = a.entalhes.flatMap((e): Ponto2[] => [[e, '0'], [e, 'ent'], [`${e} + vb`, 'ent'], [`${e} + vb`, '0']]);
  const fim = `(${m.comp})`;
  const esquerda: Ponto2[] = a.corte === undefined ? [['0', m.alt], ['0', '0']] : [['0', m.alt], ...ponta(a.corte, m.alt).reverse()];
  const direita: Ponto2[] = a.parede
    ? [['compC - vb', '0'], ['compC - vb', 'ent'], [fim, 'ent'], [fim, m.alt]]
    : a.corte === undefined ? [[fim, '0'], [fim, m.alt]] : [...ponta(a.corte, m.alt).map(([x, z]): Ponto2 => [`${fim} - ${x}`, z]), [fim, m.alt]];
  const emX = ao === 'viga' ? 'vx == 1' : 'vx == 0';
  return {
    id, nome, papel: 'corpo',
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'poligono', pontos: [...esquerda, ...entalhes, ...direita] },
      comprimento: m.esp,
      chanfrarArestas: a.aresta ?? '3',
    },
    quadro: {
      origem: [`${emX} ? ${m.ini} : ${m.trans}`, `${emX} ? (${m.trans}) + ${m.esp} : ${m.ini}`, m.z],
      rotacao: ['90', '0', `${emX} ? 0 : 90`],
    },
    material: MAD,
    ...(a.quando === undefined ? {} : { quando: a.quando }),
    ...(a.repetir === undefined ? {} : { repetir: a.repetir }),
  };
}
