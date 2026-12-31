import type { Peca } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { bloco, contornoOctogono, placaX } from './novosApoio.ts';
import { pernaQuadrada } from './geradoresFormas.ts';
import { emPe, madeira, veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';

/*
 * Bases das mesas da Biblioteca, montadas como na marcenaria: quatro pés ligados por saias, pedestal com sapata e cruzeta sob
 * o tampo, cavalete e trapézio de painéis cheios com travessa, cruz de barras encaixadas a meia madeira e laterais em painel.
 * Cada base devolve as peças de corte e os corpos do 3D. Nada se atravessa. Medidas em mm; as fórmulas usam `xo`, `ix`, `iy`,
 * `ic`, `ip`, `eP`, `eC`, `eT` e `hB` do gerador de mesas.
 */

export type BaseMesa = 'pes4' | 'pedestal' | 'cavalete' | 'trapezio' | 'cruz' | 'laterais' | 'prateleira';

/** Acabamento da base (parâmetro da mesa). */
export const MAD_BASE = 'acabMad';
const M = MAD_BASE;

type Ponto = [string, string];

/** Corpo com o contorno desenhado de lado (plano da profundidade × altura) e espessura na largura, a partir de `x`. */
function perfilDeLado(id: string, nome: string, x: string, esp: string, pontos: Ponto[], quando: string): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos, raioCanto: '4' }, comprimento: esp, arredondarArestas: '3' },
    quadro: { origem: [x, '0', '0'], rotacao: ['90', '0', '90'] }, material: M, quando,
  };
}

/** Corpo com o contorno desenhado de frente (largura × altura) e espessura na profundidade, a partir de `y` até `y + esp`. */
function perfilDeFrente(id: string, nome: string, y: string, esp: string, pontos: Ponto[], quando: string): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos, raioCanto: '4' }, comprimento: esp, arredondarArestas: '3' },
    quadro: { origem: ['0', `(${y}) + (${esp})`, '0'], rotacao: ['90', '0', '0'] }, material: M, quando,
  };
}

/** Quatro pés afunilados ligados por saias, com prateleira apoiada em travessas quando a base pede. */
function pesComSaia(quando: string, prateleira: string | null): PecaDeMadeira[] {
  const pes = ([
    ['pe1', 'Pé frontal esquerdo', 'xo + ix', 'iy'], ['pe2', 'Pé frontal direito', 'xo + L - ix - eP', 'iy'],
    ['pe3', 'Pé traseiro esquerdo', 'xo + ix', 'P - iy - eP'], ['pe4', 'Pé traseiro direito', 'xo + L - ix - eP', 'P - iy - eP'],
  ] as const).map(([id, nome, x, y]): PecaDeMadeira => ({
    peca: bloco(id, nome, x, y, '0', 'eP', 'eP', 'hB', M, { quando }),
    corpo: veioEmPe(pernaQuadrada(`${id}Corpo`, nome, `${x} + eP / 2`, `${y} + eP / 2`, '0', 'eP', 'eP * 0.62', 'hB', M, { quando })),
  }));
  const wX = 'L - 2 * ix - 2 * eP';
  const wY = 'P - 2 * iy - 2 * eP';
  const saia = { quando, raio: '2', aresta: '1.5' };
  const out = [
    ...pes,
    madeira('saiaF', 'Saia da frente', 'y', 'xo + ix + eP', 'iy + 6', 'hB - hS', wX, '22', 'hS', M, { ...saia, espiga: { eixo: 'x', mm: 4 } }),
    madeira('saiaT', 'Saia de trás', 'y', 'xo + ix + eP', 'P - iy - 28', 'hB - hS', wX, '22', 'hS', M, { ...saia, espiga: { eixo: 'x', mm: 4 } }),
    madeira('saiaE', 'Saia lateral esquerda', 'x', 'xo + ix + 6', 'iy + eP', 'hB - hS', '22', wY, 'hS', M, { ...saia, espiga: { eixo: 'y', mm: 4 } }),
    madeira('saiaD', 'Saia lateral direita', 'x', 'xo + L - ix - 28', 'iy + eP', 'hB - hS', '22', wY, 'hS', M, { ...saia, espiga: { eixo: 'y', mm: 4 } }),
  ];
  if (prateleira !== null) {
    const zP = 'hB * 0.25';
    const t = { quando: prateleira, espiga: { eixo: 'y' as const, mm: 8 } };
    out.push(
      madeira('travPratE', 'Travessa da prateleira, esquerda', 'x', 'xo + ix + (eP - 20) / 2', 'iy + eP', `${zP} - 35`, '20', wY, '35', M, t),
      madeira('travPratD', 'Travessa da prateleira, direita', 'x', 'xo + L - ix - (eP + 20) / 2', 'iy + eP', `${zP} - 35`, '20', wY, '35', M, t),
      madeira('prateleiraBase', 'Prateleira inferior', 'z', 'xo + ix + 4', 'iy + eP + 2', zP, 'L - 2 * ix - 8', `${wY} - 4`, '18', M, { quando: prateleira, papel: 'prateleira', aresta: '3', raio: '4' }),
    );
  }
  return out;
}

/** Cruzeta parafusada sob o tampo: uma barra inteira e duas metades, no mesmo nível. */
function cruzeta(quando: string): PecaDeMadeira[] {
  const c = 'min(L, P) * 0.62';
  return [
    madeira('cruzetaX', 'Cruzeta sob o tampo (barra inteira)', 'y', `xo + L / 2 - ${c} / 2`, 'P / 2 - 30', 'hB - 40', c, '60', '40', M, { quando }),
    madeira('cruzetaY', 'Cruzeta sob o tampo (meia barra)', 'x', 'xo + L / 2 - 30', `P / 2 - ${c} / 2 + (i - 1) * (${c} / 2 + 30)`, 'hB - 40', '60', `${c} / 2 - 30`, '40', M, { quando, repetir: '2' }),
  ];
}

/** Perfil torneado da coluna do pedestal, da sapata à cruzeta: base larga, garganta e alargamento no topo. */
function perfilTorneado(h: string): Perfil {
  const p: Array<[number, number]> = [[70, 0], [70, 0.03], [62, 0.06], [50, 0.12], [43, 0.22], [40, 0.4], [40, 0.62], [44, 0.8], [52, 0.92], [62, 0.97], [62, 1]];
  return { tipo: 'poligono', pontos: [['0', '0'], ...p.map(([r, t]): Ponto => [String(r), `(${h}) * ${t}`]), ['0', h]] };
}

function pedestal(quando: string): { pecas: Peca[]; corpos: Corpo[] } {
  const d = 'min(L, P) * 0.5';
  return {
    pecas: [
      bloco('sapata', 'Sapata redonda do pedestal', `xo + L / 2 - ${d} / 2`, `P / 2 - ${d} / 2`, '0', d, d, '30', M, { quando }),
      bloco('coluna', 'Coluna torneada (bruto de 140 × 140)', 'xo + L / 2 - 70', 'P / 2 - 70', '30', '140', '140', 'hB - 70', M, { quando, contorno: contornoOctogono(140) }),
    ],
    corpos: [
      {
        id: 'sapataCorpo', nome: 'Sapata redonda do pedestal', papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '48' }, comprimento: '30', arredondarArestas: '10' },
        quadro: { origem: ['xo + L / 2', 'P / 2', '0'] }, material: M, quando,
      },
      {
        id: 'colunaCorpo', nome: 'Coluna torneada', papel: 'corpo',
        forma: { tipo: 'revolucao', perfil: perfilTorneado('hB - 70'), angulo: '360', segmentos: '28' },
        quadro: { origem: ['xo + L / 2', 'P / 2', '30'] }, material: M, quando, variarVeio: 'cruzado',
      },
    ],
  };
}

const LADOS = [['E', 'esquerdo', 'xo + ic'], ['D', 'direito', 'xo + L - ic - eT']] as const;

/** Dois painéis cheios em pé, retos ou em trapézio (`topo` = fração da largura que sobra em cima), de 45 mm ou mais. */
function paineisEmPe(prefixo: string, nome: string, topo: string, quando: string): { pecas: Peca[]; corpos: Corpo[] } {
  const w = '(P - 2 * ip)';
  const rec = `${w} * (1 - ${topo}) / 2`;
  const contorno: Ponto[] = [['0', '0'], [w, '0'], [`${w} - ${rec}`, 'hB'], [rec, 'hB']];
  const pecas: Peca[] = [];
  const corpos: Corpo[] = [];
  for (const [s, lado, x] of LADOS) {
    pecas.push(placaX(`${prefixo}${s}`, `${nome} ${lado}`, 'lateral', x, 'ip', '0', w, 'hB', 'eT', M, {
      quando, veio: 'b', ...(topo === '1' ? {} : { contorno: { tipo: 'poligono' as const, pontos: contorno } }),
    }));
    corpos.push(veioEmPe(perfilDeLado(`${prefixo}${s}Corpo`, `${nome} ${lado}`, x, 'eT', contorno.map(([y, z]): Ponto => [`ip + ${y}`, z]), quando)));
  }
  return { pecas, corpos };
}

/** Cavalete de painéis cheios, ligados à meia altura por uma travessa larga encaixada neles. */
function cavalete(quando: string): { pecas: Peca[]; corpos: Corpo[] } {
  const h = 'min(125, hB * 0.18)';
  const liga = madeira('travCav', 'Travessa do cavalete', 'y', 'xo + ic + eT', 'P / 2 - 17.5', `hB * 0.53 - ${h} / 2`, 'L - 2 * ic - 2 * eT', '35', h, M, { quando, espiga: { eixo: 'x', mm: 4 } });
  const p = paineisEmPe('cav', 'Painel do cavalete', '1', quando);
  return { pecas: [...p.pecas, liga.peca], corpos: [...p.corpos, liga.corpo] };
}

/** Trapézio de painéis cheios, mais largos no piso, ligados por uma travessa presa sob o tampo. */
function trapezio(quando: string): { pecas: Peca[]; corpos: Corpo[] } {
  const h = 'min(90, hB * 0.14)';
  const liga = madeira('travTrap', 'Travessa do trapézio', 'y', 'xo + ic + eT', 'P / 2 - 20', `hB - ${h}`, 'L - 2 * ic - 2 * eT', '40', h, M, { quando, espiga: { eixo: 'x', mm: 4 } });
  const p = paineisEmPe('trap', 'Painel em trapézio', '0.5', quando);
  return { pecas: [...p.pecas, liga.peca], corpos: [...p.corpos, liga.corpo] };
}

/** Pé em cruz: barra inteira e duas metades no mesmo nível (meia madeira), coluna e cruzeta. */
function cruz(quando: string): { pecas: Peca[]; corpos: Corpo[] } {
  const col = emPe(madeira('colunaCruz', 'Coluna da cruz', 'x', 'xo + L / 2 - 50', 'P / 2 - 50', '60', '100', '100', 'hB - 100', M, { quando, papel: 'bloco', raio: '10', aresta: '3' }));
  const barra = (a: string, b: string): Ponto[] => [[a, '0'], [b, '0'], [b, '60'], [a, '60']];
  return {
    pecas: [
      bloco('barraX', 'Barra da cruz (inteira)', 'xo + L * 0.1', 'P / 2 - 40', '0', 'L * 0.8', '80', '60', M, { quando }),
      bloco('barraY', 'Barra da cruz (meia, encaixada)', 'xo + L / 2 - 40', 'P * 0.1 + (i - 1) * (P * 0.4 + 40)', '0', '80', 'P * 0.4 - 40', '60', M, { quando, repetir: '2' }),
      col.peca,
    ],
    corpos: [
      perfilDeFrente('barraXCorpo', 'Barra da cruz (inteira)', 'P / 2 - 40', '80', barra('xo + L * 0.1', 'xo + L * 0.9'), quando),
      perfilDeLado('barraYCorpo', 'Barra da cruz (atravessada)', 'xo + L / 2 - 40', '80', barra('P * 0.1', 'P * 0.9'), quando),
      col.corpo,
    ],
  };
}

/** Laterais em painel com travessa de fundo entre elas. */
function laterais(quando: string): PecaDeMadeira[] {
  const q = { quando, raio: '2', aresta: '1.5' };
  return [
    emPe(madeira('latE', 'Lateral esquerda', 'x', 'xo + ic', '0', '0', 'eC', 'P', 'hB', M, { ...q, papel: 'lateral' })),
    emPe(madeira('latD', 'Lateral direita', 'x', 'xo + L - ic - eC', '0', '0', 'eC', 'P', 'hB', M, { ...q, papel: 'lateral' })),
    madeira('fundoLat', 'Travessa de fundo', 'y', 'xo + ic + eC', 'P - 18', 'hB - min(250, hB * 0.6)', 'L - 2 * ic - 2 * eC', '18', 'min(250, hB * 0.6)', M, q),
  ];
}

/** Peças e corpos de todas as bases oferecidas por uma mesa. */
export function basesDaMesa(bases: readonly BaseMesa[]): { pecas: Peca[]; corpos: Corpo[] } {
  const q = (b: BaseMesa): string => `base == "${b}"`;
  const pecas: Peca[] = [];
  const corpos: Corpo[] = [];
  const junta = (r: { pecas: Peca[]; corpos: Corpo[] } | PecaDeMadeira[]): void => {
    const lista = Array.isArray(r) ? { pecas: r.map((p) => p.peca), corpos: r.map((p) => p.corpo) } : r;
    pecas.push(...lista.pecas);
    corpos.push(...lista.corpos);
  };
  const comPes = bases.filter((b) => b === 'pes4' || b === 'prateleira');
  if (comPes.length > 0) junta(pesComSaia(comPes.length === 2 ? `(${comPes.map(q).join(' || ')})` : q(comPes[0]!), bases.includes('prateleira') ? q('prateleira') : null));
  if (bases.includes('pedestal')) junta(pedestal(q('pedestal')));
  if (bases.includes('cavalete')) junta(cavalete(q('cavalete')));
  if (bases.includes('trapezio')) junta(trapezio(q('trapezio')));
  if (bases.includes('cruz')) junta(cruz(q('cruz')));
  const comCruzeta = bases.filter((b) => b === 'pedestal' || b === 'cruz');
  if (comCruzeta.length > 0) junta(cruzeta(comCruzeta.length === 2 ? `(${comCruzeta.map(q).join(' || ')})` : q(comCruzeta[0]!)));
  if (bases.includes('laterais')) junta(laterais(q('laterais')));
  return { pecas, corpos };
}
