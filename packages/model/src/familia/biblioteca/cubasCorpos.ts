import type { Corpo, Laco, Perfil, Ponto2 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpo, CR, PR } from './mepCorposComum.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';

/*
 * Cubas de inox estampadas e bancada de pedra com cuba por baixo. A chapa tem a espessura `e`, cantos e fundo em raio, aba, válvula
 * rebaixada e ladrão. Nada é recortado (sem corpo vazio): a seção da chapa corre em volta do vão. Só dados e fórmulas da família.
 *
 * Medidas de ficha (loja, dez/2026): cuba Tramontina Quadrum 40 U, chapa de 1 mm, 205 mm de profundidade, válvula de 4 1/2" e
 * ladrão; cuba Tramontina Lavínia 40, 400 × 340 × 170, chapa de 0,6 mm e válvula de 3 1/2" (a usada aqui).
 * ESTIMATIVAS: raios dos cantos (32 e 55) e do fundo (22 e 30), abas de 24 e 30 mm, rebaixo da válvula de 4 mm e lugar do ladrão;
 * na bancada, saia de 20 mm de espessura, pedra 3 mm sobre a cuba e furo de 35 mm da torneira.
 */

export const INOX_CUBA = 'comp_inox_escovado';

const ret = (largura: string, altura: string, raioCanto: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto });
const circ = (diametro: string, segmentos = '48'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

/** Quarto de círculo do fundo, do piso à parede: [recuo da parede, subida] como frações do raio. */
const ARCO: ReadonlyArray<readonly [string, string]> = [['1', '0'], ['0.691', '0.0489'], ['0.4122', '0.191'], ['0.191', '0.4122'], ['0.0489', '0.691'], ['0', '1']];

export interface DadosCubaInox {
  /** Centro da cuba em planta e cota da face de baixo da válvula. */
  x: string;
  y: string;
  z0: string;
  /** Vão interno da cuba no topo e cota do topo da aba. */
  largura: string;
  comprimento: string;
  zTopo: string;
  e: string;
  /** Raio dos cantos verticais (maior que o do fundo) e raio do fundo, internos. */
  raioCanto: string;
  raioFundo: string;
  aba: string;
  /** Diâmetro da válvula: 89 (3 1/2") ou 114 (4 1/2"). */
  valvula: string;
  material: string;
  /** Aba dobrada para baixo na borda (cuba de sobrepor). */
  dobra?: boolean;
}

/**
 * Cuba estampada sem recorte: a seção da chapa (raio do fundo, parede, aba) corre em volta do vão, o piso é uma chapa com furo e o
 * rebaixo da válvula é um anel cônico. A válvula tem crivo de inox sobre corpo escuro; o ladrão é uma roseta na parede de trás.
 */
export function corposCubaInox(d: DadosCubaInox): Corpo[] {
  const { z0, zTopo, e, valvula, aba } = d;
  const rf = d.raioFundo;
  const zPiso = `(${z0}) + 8 + (${e})`;
  const h = `(${zTopo}) - (${zPiso})`;
  const [mx, my] = [`(${d.largura}) / 2`, `(${d.comprimento}) / 2`];
  const dentro = ARCO.map(([rec, sobe]): Ponto2 => [`0 - (${rf}) * ${rec}`, `(${rf}) * ${sobe}`]);
  const fora = ARCO.map(([rec, sobe]): Ponto2 => [`(${e}) - ((${rf}) + (${e})) * ${rec}`, `((${rf}) + (${e})) * ${sobe} - (${e})`]).reverse();
  const borda: Ponto2[] = d.dobra
    ? [[aba, `${h} - 1`], [aba, `${h} - 6 - (${e})`], [`(${aba}) - (${e})`, `${h} - 6 - (${e})`], [`(${aba}) - (${e})`, `${h} - (${e})`]]
    : [[aba, `${h} - (${e}) * 0.4`], [aba, `${h} - (${e})`]];
  const chapa: Ponto2[] = [
    ...dentro, ['0', `${h} - 4`], ['1.2', `${h} - 1.2`], ['4', h], [`(${aba}) - 1`, h], ...borda, [`(${e}) + 3`, `${h} - (${e})`], [e, `${h} - (${e}) - 3`], ...fora,
  ];
  const piso = (furo: string): Perfil => ({
    tipo: 'contorno',
    externo: { tipo: 'retangulo', largura: `(${d.largura}) - 2 * (${rf}) + 0.4`, altura: `(${d.comprimento}) - 2 * (${rf}) + 0.4`, raio: `(${d.raioCanto}) - (${rf})` },
    furos: [{ tipo: 'circulo', diametro: furo, segmentos: '48' }],
  });
  const ladraoZ = `(${zTopo}) - 46`;
  const paredeY = `(${d.y}) + ${my}`;
  return [
    corpo('cuba', 'Paredes, raio do fundo e aba', 'corpo', {
      tipo: 'varredura', perfil: { tipo: 'poligono', pontos: chapa },
      caminho: { fechado: true, pontos: [[mx, `0 - ${my}`, '0'], [`0 - ${mx}`, `0 - ${my}`, '0'], [`0 - ${mx}`, my, '0'], [mx, my, '0']], raios: [d.raioCanto, d.raioCanto, d.raioCanto, d.raioCanto], segmentosPorCurva: '10' },
    }, [d.x, d.y, zPiso], d.material),
    corpo('fundoCorpo', 'Fundo da cuba', 'corpo', { tipo: 'extrusao', perfil: piso(`${valvula} + 26`), comprimento: e }, [d.x, d.y, `${zPiso} - (${e})`], d.material),
    corpo('rebaixoValvula', 'Rebaixo da válvula', 'corpo', {
      tipo: 'revolucao', angulo: '360', segmentos: '48',
      perfil: { tipo: 'poligono', pontos: [[`${valvula} / 2`, '4'], [`${valvula} / 2 + 2.5`, '4.3'], [`${valvula} / 2 + 10`, '7.7'], [`${valvula} / 2 + 13.2`, '8'], [`${valvula} / 2 + 13.2`, `8 + (${e})`], [`${valvula} / 2 + 10`, `7.7 + (${e})`], [`${valvula} / 2 + 2.5`, `4.3 + (${e})`], [`${valvula} / 2`, `4 + (${e})`]] },
    }, [d.x, d.y, z0], d.material),
    corpo('crivo', 'Crivo da válvula', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: `${valvula} + 6`, segmentos: '48' }, espessura: '1.4', margem: '14', padrao: 'furos',
      passo: '9', abertura: '5', alternado: true, bordas: 'inteiros',
    }, [d.x, d.y, `(${z0}) + 2.5`], CR),
    corpo('corpoValvula', 'Corpo da válvula', 'conexao', { tipo: 'extrusao', perfil: circ(`${valvula} + 6`), comprimento: '2.45' }, [d.x, d.y, z0], PR),
    corpo('fundoLadrao', 'Fundo do ladrão', 'conexao', { tipo: 'extrusao', perfil: circ('26', '32'), comprimento: '1' }, [d.x, `${paredeY} + 0.5`, ladraoZ], PR, ['90', '0', '0']),
    corpo('ladrao', 'Roseta do ladrão', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '30', segmentos: '32' }, espessura: '2', margem: '5', padrao: 'rasgos', passo: '6', abertura: '3', arredondarArestas: '0.5',
    }, [d.x, `${paredeY} - 0.6`, ladraoZ], CR, ['90', '0', '0']),
  ];
}

/** Cuba quadrada de sobrepor, com aba de 24 mm dobrada na borda. */
export const corposCubaSobrepor = (): Corpo[] => corposCubaInox({
  x: 'L / 2', y: 'P / 2', z0: '0', largura: 'L - 48', comprimento: 'P - 48', zTopo: 'A', e: 'e', raioCanto: '32', raioFundo: '22',
  aba: '24', valvula: '89', material: INOX_CUBA, dobra: true,
});

/** Cuba de embutir com aba reta de 30 mm e cantos largos de estampagem funda. */
export const corposCubaEmbutir = (): Corpo[] => corposCubaInox({
  x: 'L / 2', y: 'P / 2', z0: '0', largura: 'L - 60', comprimento: 'P - 60', zTopo: 'A', e: 'e', raioCanto: '55', raioFundo: '30',
  aba: '30', valvula: '89', material: 'materialCuba',
});

const PEDRA = 'mat_quartzo';

/**
 * Bancada: tampo de 30 mm com arestas polidas, recorte com a pedra 3 mm sobre a cuba, rodabanca, saia frontal e furo da
 * torneira opcionais, e cuba de inox de 1 mm colada por baixo.
 */
export function corposBancadaCuba(): Corpo[] {
  const yCuba = 'cy + cuP / 2';
  const recorte: Laco = { tipo: 'retangulo', centro: ['0', `${yCuba} - P / 2`], largura: 'cuW', altura: 'cuP', raio: '45' };
  const furo: Laco = { tipo: 'circulo', centro: ['0', 'P / 2 - 55'], diametro: '35', segmentos: '32' };
  const tampo = (id: string, furos: Laco[], quando: string): Corpo => ({
    ...corpo(id, 'Tampo de pedra', 'tampa', {
      tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L', altura: 'P', raio: '3' }, furos }, comprimento: '30', arredondarArestas: '2',
    }, ['L / 2', 'P / 2', 'prof'], PEDRA), quando,
  });
  return [
    tampo('tampoPedra', [recorte], '!furoTorneira'),
    tampo('tampoPedraFurado', [recorte, furo], 'furoTorneira'),
    { ...corpo('rodabancaPedra', 'Rodabanca', 'tampa', { tipo: 'extrusao', perfil: ret('L', '20', '2'), comprimento: 'hRb', arredondarArestas: 'min(2, hRb / 3)' }, ['L / 2', 'P - 10', 'prof + 30'], PEDRA), quando: 'hRb > 0' },
    { ...corpo('saiaPedra', 'Saia frontal', 'tampa', { tipo: 'extrusao', perfil: ret('L', '20', '2'), comprimento: 'hSaia + 5', arredondarArestas: '2' }, ['L / 2', '10', 'prof - hSaia'], PEDRA), quando: 'hSaia > 0' },
    ...corposCubaInox({
      x: 'L / 2', y: yCuba, z0: '0', largura: 'cuW + 6', comprimento: 'cuP + 6', zTopo: 'prof - 0.1', e: '1', raioCanto: '48', raioFundo: '28', aba: '15', valvula: '89', material: INOX_CUBA,
    }),
  ];
}

/** Retângulo de quinas suaves em planta, raio `r`. */
function quinasSuaves(x0: string, y0: string, x1: string, y1: string, r: string): Primitivo2D {
  // Quarto de círculo em cinco pontos: distâncias às duas faces, como frações do raio.
  const de = (f: string): string => `(${r}) * ${f}`;
  const [k0, k1, k2] = ['0.0761', '0.2929', '0.6173'].map(de) as [string, string, string];
  return {
    tipo: 'polilinha', fechada: true,
    pontos: [
      [`${x1} - ${r}`, y0], [`${x1} - ${k2}`, `${y0} + ${k0}`], [`${x1} - ${k1}`, `${y0} + ${k1}`], [`${x1} - ${k0}`, `${y0} + ${k2}`], [x1, `${y0} + ${r}`],
      [x1, `${y1} - ${r}`], [`${x1} - ${k0}`, `${y1} - ${k2}`], [`${x1} - ${k1}`, `${y1} - ${k1}`], [`${x1} - ${k2}`, `${y1} - ${k0}`], [`${x1} - ${r}`, y1],
      [`${x0} + ${r}`, y1], [`${x0} + ${k2}`, `${y1} - ${k0}`], [`${x0} + ${k1}`, `${y1} - ${k1}`], [`${x0} + ${k0}`, `${y1} - ${k2}`], [x0, `${y1} - ${r}`],
      [x0, `${y0} + ${r}`], [`${x0} + ${k0}`, `${y0} + ${k2}`], [`${x0} + ${k1}`, `${y0} + ${k1}`], [`${x0} + ${k2}`, `${y0} + ${k0}`], [`${x0} + ${r}`, y0],
    ],
  };
}

const valvulaPlanta = (x: string, y: string): Primitivo2D[] => [{ tipo: 'circulo', centro: [x, y], raio: '44' }, { tipo: 'circulo', centro: [x, y], raio: '26' }];

/** Cuba em planta: aba, vão de quinas suaves e válvula. */
export function simboloCubaPlanta(aba: string, raio: string): Simbolo2D {
  return simboloComMascara([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [quinasSuaves(aba, aba, `L - ${aba}`, `P - ${aba}`, raio), ...valvulaPlanta('L / 2', 'P / 2')]);
}

/** Bancada em planta: contorno, linha da rodabanca, recorte da cuba e válvula. */
export function simboloBancadaPlanta(): Simbolo2D {
  return simboloComMascara([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [
    { tipo: 'linha', de: ['0', 'P - 20'], ate: ['L', 'P - 20'] },
    quinasSuaves('cx', 'cy', 'cx + cuW', 'cy + cuP', '45'),
    ...valvulaPlanta('L / 2', 'cy + cuP / 2'),
  ]);
}
