import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { bloco, booleano, comprimento, derivado, nova } from './novosApoio.ts';
import { acabamento, ALGODAO, comCorposNo3d, MADEIRA, numero, opcao, OPCOES_ESTRUTURA, TECIDO } from './geradoresApoio.ts';
import { COLCHA_EXTRA_TOPO_MM, COLCHA_MARGEM_MM, simularColcha } from '../estofadoSimulacao.ts';
import { corpoSimulado, MALHA_TRAVESSEIRO } from './geradoresCama.ts';
import { caixa } from './geradoresFormas.ts';
import { corposDe, emPe, madeira, pecasDe, type PecaDeMadeira } from './moveisMadeira.ts';
import { areaSuave, linha, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Cama e beliche da Biblioteca, montados como na marcenaria: barras laterais e testeiras, sarrafos de apoio, viga central com
 * pé (casal em diante), estrado de ripas e cabeceira de tábuas entre montantes. O colchão, os travesseiros e a colcha são
 * corpos macios. Medidas em mm.
 */

const MAD = 'acabMad';
/** Peça que fica sob o colchão: aresta viva, para a malha não pesar. */
const RETA = { raio: '0', aresta: '0' };
const COLCHAO = 'acabColchao';

const acabamentos = (): Parametro[] => [
  opcao(MAD, 'Madeira', MADEIRA, OPCOES_ESTRUTURA),
  acabamento(COLCHAO, 'Colchão', ALGODAO),
  acabamento('acabTrav', 'Travesseiros', ALGODAO),
  acabamento('acabColcha', 'Colcha', TECIDO),
  booleano('travesseiros', 'Travesseiros', true),
  booleano('colcha', 'Colcha sobre a cama', true),
  numero('fofo', 'Fofura do estofado', 0.35, 0, 1, 0.05),
];

/** Colchão de quinas e bordas arredondadas, com o vivo da costura em cima e embaixo. */
function corpoColchao(id: string, x: string, y: string, z: string, w: string, d: string, h: string): Corpo[] {
  const xc = `(${x}) + (${w}) / 2`;
  const yc = `(${y}) + (${d}) / 2`;
  const vivo = (s: string, nome: string, zV: string): Corpo => ({
    id: `${id}${s}`, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: `(${w}) + 5`, altura: `(${d}) + 5`, espessura: '9', raioCanto: '62' }, comprimento: '9', arredondarArestas: '4' },
    quadro: { origem: [xc, yc, zV] }, material: COLCHAO,
  });
  return [
    caixa(id, 'Colchão', xc, yc, z, w, d, h, '60', '14', COLCHAO),
    vivo('VivoB', 'Vivo de baixo do colchão', `(${z}) + 22`),
    vivo('VivoC', 'Vivo de cima do colchão', `(${z}) + (${h}) - 31`),
  ];
}

/** Travesseiros deitados e levemente inclinados, com a cabeça em `yCab` e o apoio em `z`. */
function travesseiros(id: string, xc: string, yCab: string, z: string, w: string, n: string): Corpo {
  return corpoSimulado(id, 'Travesseiro', { largura: w, profundidade: '420', altura: '140' }, MALHA_TRAVESSEIRO, {
    material: 'acabTrav', quando: 'travesseiros', repetir: n,
    quadro: { origem: [`${xc} + (i - ((${n}) + 1) / 2) * ((${w}) + 30) - (${w}) / 2`, `(${yCab}) - 440`, `(${z}) - 8`], rotacao: ['12', '0', '0'] },
  });
}

/** Recuo do colchão dentro da base: é onde cabem a grossura e as dobras do edredom. */
const RECUO = 36;
/** Onde o edredom acaba, perto dos travesseiros; o virado do lençol cobre a ponta. */
const FIM_EDREDOM = 'P - 575';
/** Folga do edredom sobre o colchão, para o pano arredondar na borda sem encostar nele. */
const FOLGA_EDREDOM = 24;

/** Medidas (mm) da colcha de casal, iguais aos campos de "Estofado > Colcha lisa" no criador. */
export const COLCHA_DA_CAMA = { larguraMm: 1346, profundidadeMm: 1348, alturaColchaoMm: 250, quedaCm: 20, semente: 5, limiteTriangulos: 2000 };
const MALHA_EDREDOM = simularColcha({
  larguraM: COLCHA_DA_CAMA.larguraMm / 1000, profundidadeM: COLCHA_DA_CAMA.profundidadeMm / 1000, alturaColchaoM: COLCHA_DA_CAMA.alturaColchaoMm / 1000,
  quedaM: COLCHA_DA_CAMA.quedaCm / 100, dobraCabeca: false, semente: COLCHA_DA_CAMA.semente, limiteTriangulos: COLCHA_DA_CAMA.limiteTriangulos,
});

/**
 * Edredom e virado do lençol feitos com o que o criador tem: o edredom é a colcha do gerador de estofado, com a subdivisão que
 * amacia as bordas, e o virado é uma faixa de tecido que sobe por um lado, atravessa a cama e desce pelo outro (varredura).
 */
function roupaDeCama(): Corpo[] {
  const edredom = corpoSimulado('colcha', 'Edredom', {
    largura: `L - 34 + ${2 * COLCHA_MARGEM_MM}`, profundidade: `${FIM_EDREDOM} - 17 + ${2 * COLCHA_MARGEM_MM}`, altura: `hColchao + ${COLCHA_EXTRA_TOPO_MM + FOLGA_EDREDOM}`,
  }, MALHA_EDREDOM, { quando: 'colcha', material: 'acabColcha', quadro: { origem: [`17 - ${COLCHA_MARGEM_MM}`, `17 - ${COLCHA_MARGEM_MM}`, 'zEst'] } });
  if (edredom.forma.tipo === 'malhaEditavel') edredom.forma.subdivisao = 2;
  const barra = 'zEst + hColchao * 0.2 + 10';
  const topo = `zEst + hColchao + ${FOLGA_EDREDOM} + 10`;
  const virado: Corpo = {
    id: 'virado', nome: 'Virado do lençol', papel: 'estofado', material: 'acabTrav', quando: 'colcha',
    forma: {
      tipo: 'varredura',
      perfil: { tipo: 'retangulo', largura: '5', altura: '270', raioCanto: '2.4' },
      caminho: { pontos: [['0', '0', barra], ['0', '0', topo], ['L - 5', '0', topo], ['L - 5', '0', barra]], raios: ['45', '45'], segmentosPorCurva: '14' },
    },
    quadro: { origem: ['2.5', `${FIM_EDREDOM} - 123`, '0'] },
  };
  return [edredom, virado];
}

// ───────────────────────── cama ─────────────────────────

const zRipa = 'zEst - 20';
const madeirasCama = (): PecaDeMadeira[] => {
  const pes = ([['pe1', 'Pé frontal esquerdo', '40', '40'], ['pe2', 'Pé frontal direito', 'L - 100', '40']] as const)
    .map(([id, nome, x, y]) => emPe(madeira(id, nome, 'x', x, y, '0', '60', '60', 'zEst - 50', MAD, { papel: 'bloco' })));
  return [
    ...pes,
    madeira('testeiraF', 'Testeira da frente', 'y', '0', '0', 'hp', 'L', '40', 'hBase', MAD),
    madeira('testeiraT', 'Testeira de trás', 'y', '0', 'P - 85', 'hp', 'L', '25', 'hBase', MAD),
    madeira('barraE', 'Barra lateral esquerda', 'x', '0', '40', 'hp', '40', 'P - 125', 'hBase', MAD, { papel: 'lateral' }),
    madeira('barraD', 'Barra lateral direita', 'x', 'L - 40', '40', 'hp', '40', 'P - 125', 'hBase', MAD, { papel: 'lateral' }),
    madeira('apoioE', 'Sarrafo de apoio do estrado (esquerdo)', 'x', '40', '40', 'zEst - 50', '25', 'P - 125', '30', MAD, RETA),
    madeira('apoioD', 'Sarrafo de apoio do estrado (direito)', 'x', 'L - 65', '40', 'zEst - 50', '25', 'P - 125', '30', MAD, RETA),
    madeira('viga', 'Viga central', 'x', 'L / 2 - 20', '40', 'zEst - 90', '40', 'P - 125', '70', MAD, { ...RETA, quando: 'L > 1100' }),
    madeira('peCentral', 'Pé central da viga', 'x', 'L / 2 - 25', 'P / 2 - 55', '0', '50', '50', 'zEst - 90', MAD, { papel: 'bloco', quando: 'L > 1100' }),
    madeira('ripa', 'Ripa do estrado', 'z', '40', '40 + (i - 1) * (P - 125 - 70) / (nRipas - 1)', zRipa, 'L - 80', '70', '20', MAD, { ...RETA, repetir: 'nRipas' }),
    emPe(madeira('montanteE', 'Montante esquerdo da cabeceira', 'x', '0', 'P - 60', '0', '60', '60', 'A', MAD, { papel: 'bloco', raio: '6', aresta: '4' })),
    emPe(madeira('montanteD', 'Montante direito da cabeceira', 'x', 'L - 60', 'P - 60', '0', '60', '60', 'A', MAD, { papel: 'bloco', raio: '6', aresta: '4' })),
    madeira('cabTopo', 'Travessa de cima da cabeceira', 'y', '60', 'P - 50', 'A - 90', 'L - 120', '40', '90', MAD, { raio: '5', aresta: '4' }),
    madeira('cabBase', 'Travessa de baixo da cabeceira', 'y', '60', 'P - 50', 'zEst - 20', 'L - 120', '40', '90', MAD),
    madeira('cabTabua', 'Tábua da cabeceira (encaixada nas travessas)', 'y', '60', 'P - 40', 'zEst + 70 + (i - 1) * hTab', 'L - 120', '20', 'hTab', MAD, { papel: 'painel', repetir: '3', raio: '4', aresta: '3' }),
  ];
};

const madCama = madeirasCama();

const simboloCama = (x0: string, x1: string, y1: string, w: string, n2: string, yPe = '0'): Primitivo2D[] => [
  linha(x0, y1, x1, y1),
  ...['1', '2'].map((k) => areaSuave(`(${x0} + ${x1}) / 2 + (min(${k}, ${n2}) - (${n2} + 1) / 2) * (${w} + 30) - ${w} / 2`, `${y1} - 420`, w, '390', '70')),
  // Edredom até perto dos travesseiros e a linha do virado do lençol.
  { tipo: 'mascara', pontos: [[x0, yPe], [x1, yPe], [x1, `${y1} - 520`], [x0, `${y1} - 520`]], borda: true },
  linha(x0, `${y1} - 760`, x1, `${y1} - 760`),
];

const CAMA: Familia = nova({
  id: 'fam_cama',
  nome: 'Cama',
  categoria: 'mobiliario',
  descricao: 'Cama de madeira de solteiro, casal, queen ou king, montada como na marcenaria: barras e testeiras, sarrafos de apoio, viga central com pé, estrado de ripas e cabeceira de tábuas entre montantes. Vem com colchão, travesseiros e colcha. A profundidade inclui 60 mm de cabeceira.',
  parametros: [
    comprimento('L', 'Largura', 1380, 880, 2000),
    comprimento('A', 'Altura da cabeceira', 1000, 700, 1300),
    comprimento('P', 'Comprimento', 1940, 1900, 2150),
    comprimento('hp', 'Altura dos pés', 120, 60, 200),
    comprimento('hBase', 'Altura da base', 180, 100, 300),
    comprimento('hColchao', 'Altura do colchão', 250, 150, 350),
    ...acabamentos(),
    derivado('zEst', 'Topo do estrado', 'hp + hBase'),
    derivado('nRipas', 'Número de ripas do estrado', 'round((P - 125) / 135)'),
    derivado('hTab', 'Largura das tábuas da cabeceira', 'floor((A - 90 - zEst - 70) / 3 * 10) / 10'),
    derivado('nTrav', 'Número de travesseiros', 'L > 1100 ? 2 : 1'),
    derivado('wTrav', 'Largura do travesseiro', 'min(650, (L - 80 - 30 * (nTrav - 1)) / nTrav)'),
  ],
  pecas: [...pecasDe(madCama), bloco('colchao', 'Colchão', '0', '0', 'zEst', 'L', 'P - 60', 'hColchao', COLCHAO, { papel: 'bloco' })],
  corpos: [
    ...roupaDeCama(),
    ...corpoColchao('colchaoCorpo', `${RECUO}`, `${RECUO}`, 'zEst', `L - ${2 * RECUO}`, `P - ${62 + RECUO}`, 'hColchao'),
    travesseiros('travesseiro', 'L / 2', 'P - 60', 'zEst + hColchao', 'wTrav', 'nTrav'),
    ...corposDe(madCama),
  ],
  ferragens: [
    { id: 'minifix', nome: 'Parafuso de cama M8 × 90 com porca cilíndrica', quantidade: '8' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: 'L > 1100 ? 5 : 4' },
  ],
  tipos: [
    { id: 'solteiro', nome: 'Solteiro (880 × 1940)', valores: { L: 880, P: 1940 } },
    { id: 'casal', nome: 'Casal (1380 × 1940)', valores: { L: 1380, P: 1940 } },
    { id: 'queen', nome: 'Queen (1580 × 2040)', valores: { L: 1580, P: 2040 } },
    { id: 'king', nome: 'King (1930 × 2090)', valores: { L: 1930, P: 2090 } },
  ],
  tipoPadrao: 'casal',
});

export const FAMILIA_CAMA: Familia = comCorposNo3d({
  ...CAMA,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], simboloCama('0', 'L', 'P - 60', 'wTrav', 'nTrav'))],
});

// ───────────────────────── beliche ─────────────────────────

/** Um andar do beliche, com o topo do estrado em `z`: barras, cabeceiras, sarrafos e ripas entre os montantes. */
function andar(s: string, nome: string, z: string): PecaDeMadeira[] {
  const n = `(${nome})`;
  return [
    madeira(`barraE${s}`, `Barra lateral esquerda ${n}`, 'x', '15', '60', `${z} - 90`, '25', 'P - 120', '130', MAD, { papel: 'lateral' }),
    madeira(`barraD${s}`, `Barra lateral direita ${n}`, 'x', 'L - 40', '60', `${z} - 90`, '25', 'P - 120', '130', MAD, { papel: 'lateral' }),
    madeira(`peseira${s}`, `Travessa dos pés ${n}`, 'y', '60', '15', `${z} - 90`, 'L - 120', '25', '130', MAD),
    madeira(`cabeceira${s}`, `Travessa da cabeça ${n}`, 'y', '60', 'P - 40', `${z} - 90`, 'L - 120', '25', '130', MAD),
    madeira(`cabTabua${s}`, `Tábua da cabeceira ${n}`, 'y', '60', 'P - 40', `${z} + 40 + 40 + (i - 1) * 130`, 'L - 120', '25', '90', MAD, { papel: 'painel', repetir: '2' }),
    madeira(`apoioE${s}`, `Sarrafo de apoio do estrado, esquerdo ${n}`, 'x', '40', '60', `${z} - 50`, '20', 'P - 120', '30', MAD, RETA),
    madeira(`apoioD${s}`, `Sarrafo de apoio do estrado, direito ${n}`, 'x', 'L - 60', '60', `${z} - 50`, '20', 'P - 120', '30', MAD, RETA),
    madeira(`ripa${s}`, `Ripa do estrado ${n}`, 'z', '40', '60 + (i - 1) * (P - 120 - 70) / (nRipas - 1)', `${z} - 20`, 'L - 80', '70', '20', MAD, { ...RETA, repetir: 'nRipas' }),
  ];
}

const madBeliche: PecaDeMadeira[] = [
  ...([['m1', 'Montante frontal esquerdo', '0', '0'], ['m2', 'Montante frontal direito', 'L - 60', '0'], ['m3', 'Montante traseiro esquerdo', '0', 'P - 60'], ['m4', 'Montante traseiro direito', 'L - 60', 'P - 60']] as const)
    .map(([id, nome, x, y]) => emPe(madeira(id, nome, 'x', x, y, '0', '60', '60', 'A', MAD, { papel: 'bloco', raio: '6', aresta: '4' }))),
  ...andar('B', 'cama de baixo', 'zBaixo'),
  ...andar('C', 'cama de cima', 'zTopoCima'),
  madeira('gradeD', 'Régua da grade de proteção, direita', 'x', 'L - 40', '60', 'A - 90 - (i - 1) * 120', '25', 'P - 120', '70', MAD, { papel: 'lateral', repetir: '2' }),
  madeira('gradeE', 'Régua da grade de proteção, esquerda', 'x', '15', '60', 'A - 90 - (i - 1) * 120', '25', 'P - 120', '70', MAD, { papel: 'lateral', repetir: '2' }),
  madeira('degrau', 'Degrau da escada na peseira', 'y', '60', '10', 'zBaixo + 40 + i * vaoDegrau - 20', 'L - 120', '40', '40', MAD, { repetir: '3', raio: '8', aresta: '6' }),
];

function camaDoBeliche(s: string, z: string): Corpo[] {
  return [
    ...corpoColchao(`colchao${s}`, '64', '64', z, 'L - 128', 'P - 128', '180'),
    travesseiros(`travesseiro${s}`, 'L / 2', 'P - 60', `${z} + 180`, 'min(600, L - 220)', '1'),
  ];
}

const BELICHE: Familia = nova({
  id: 'fam_beliche',
  nome: 'Beliche',
  categoria: 'mobiliario',
  descricao: 'Beliche de madeira montado como na marcenaria: montantes inteiros, barras laterais, estrados de ripas sobre sarrafos, grade de proteção nos dois lados da cama de cima e escada de degraus na peseira.',
  parametros: [
    comprimento('L', 'Largura', 1000, 800, 1100),
    comprimento('A', 'Altura total', 1650, 1500, 1900),
    comprimento('P', 'Comprimento', 2000, 1900, 2150),
    ...acabamentos().filter((p) => p.id !== 'colcha' && p.id !== 'acabColcha'),
    derivado('zCima', 'Altura do estrado de cima', 'A - 500'),
    derivado('zBaixo', 'Topo do estrado de baixo', '280'),
    derivado('zTopoCima', 'Topo do estrado de cima', 'zCima + 30'),
    derivado('nRipas', 'Número de ripas de cada estrado', 'round((P - 120) / 135)'),
    derivado('vaoDegrau', 'Distância entre degraus', '(zTopoCima - 90 - zBaixo - 40) / 4'),
  ],
  pecas: [
    ...pecasDe(madBeliche),
    bloco('colchaoBaixo', 'Colchão de baixo', '60', '60', 'zBaixo', 'L - 120', 'P - 120', '180', COLCHAO),
    bloco('colchaoCima', 'Colchão de cima', '60', '60', 'zTopoCima', 'L - 120', 'P - 120', '180', COLCHAO),
  ],
  corpos: [...camaDoBeliche('B', 'zBaixo'), ...camaDoBeliche('C', 'zTopoCima'), ...corposDe(madBeliche)],
  ferragens: [
    { id: 'minifix', nome: 'Parafuso de cama M8 × 90 com porca cilíndrica', quantidade: '16' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '32' },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  tipos: [
    { id: 'beliche_solteiro', nome: 'Beliche solteiro (1000 × 2000)', valores: { L: 1000, P: 2000, A: 1650 } },
    { id: 'beliche_alto', nome: 'Beliche alto (1000 × 2000 × 1800)', valores: { L: 1000, P: 2000, A: 1800 } },
  ],
  tipoPadrao: 'beliche_solteiro',
});

export const FAMILIA_BELICHE: Familia = comCorposNo3d({
  ...BELICHE,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [
    ...simboloCama('60', 'L - 60', 'P - 60', 'min(600, L - 220)', '1', '60'),
    linha('60', '0', '60', 'P'), linha('L - 60', '0', 'L - 60', 'P'),
    ...['0.3', '0.5', '0.7'].map((f) => linha(`L * ${f}`, '0', `L * ${f}`, '60')),
  ])],
});
