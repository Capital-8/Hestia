import type { Familia } from '../tipos.ts';
import { bloco, booleano, chapa, comprimento, derivado, nova } from './novosApoio.ts';
import { acabamento, comCorposNo3d, estofado, MADEIRA, numero, opcao, OPCOES_ESTRUTURA, TECIDO } from './geradoresApoio.ts';
import { caixa, pernaConica } from './geradoresFormas.ts';
import { FAMILIA_BANQUETA, FAMILIA_CADEIRA, FAMILIA_CADEIRA_BRACOS } from './cadeiras.ts';
import { corposDe, madeira, pecasDe } from './moveisMadeira.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

export { FAMILIA_BANQUETA, FAMILIA_CADEIRA, FAMILIA_CADEIRA_BRACOS };

/*
 * Banco corrido e puff da Biblioteca (as cadeiras e a banqueta estão em `cadeiras.ts`). O banco tem assento de tábuas coladas
 * sobre dois painéis com travessa dos dois lados; o puff é uma caixa de chapa com espuma, revestida, sobre pés torneados.
 */

const MAD = 'acabMad';

const partesBanco = [
  madeira('assento', 'Tábua do assento (colada)', 'z', '0', '(i - 1) * pAss / 2', 'hA - 40', 'L', 'pAss / 2', '40', MAD, { papel: 'painel', repetir: '2', raio: '4', aresta: '3' }),
  madeira('encostoP', 'Encosto', 'y', '0', 'P - 40', 'hA - 40', 'L', '40', 'A - hA + 40', MAD, { papel: 'painel', quando: 'encosto && A > hA + 100', raio: '8', aresta: '6' }),
  madeira('lateralE', 'Painel lateral esquerdo', 'x', '60', '40', '0', '40', 'P - 80', 'hA - 40', MAD, { papel: 'lateral', raio: '6', aresta: '3' }),
  madeira('lateralD', 'Painel lateral direito', 'x', 'L - 100', '40', '0', '40', 'P - 80', 'hA - 40', MAD, { papel: 'lateral', raio: '6', aresta: '3' }),
  madeira('travessa', 'Travessa de trás sob o assento', 'y', '100', 'P - 90', 'hA - 120', 'L - 200', '30', '80', MAD),
  madeira('travessaF', 'Travessa da frente sob o assento', 'y', '100', '60', 'hA - 120', 'L - 200', '30', '80', MAD),
];

const BANCO: Familia = nova({
  id: 'fam_banco_corrido',
  nome: 'Banco corrido',
  categoria: 'mobiliario',
  descricao: 'Banco corrido comprido (mesa de jantar, hall ou sapateira) com assento de duas tábuas coladas a 450 mm, dois painéis laterais e travessas na frente e atrás; encosto opcional quando a altura passa de 550 mm.',
  parametros: [
    comprimento('L', 'Comprimento', 1500, 800, 2600),
    comprimento('A', 'Altura total', 450, 450, 950),
    comprimento('P', 'Profundidade', 350, 300, 500),
    booleano('encosto', 'Encosto', false),
    opcao(MAD, 'Madeira', MADEIRA, OPCOES_ESTRUTURA),
    derivado('hA', 'Altura do assento', '450'),
    derivado('pAss', 'Profundidade do assento', 'encosto && A > hA + 100 ? P - 40 : P'),
  ],
  pecas: pecasDe(partesBanco),
  corpos: corposDe(partesBanco).map((c) => (c.id === 'assentoCorpo' ? { ...c, variarVeio: 'tabuas' as const } : c)),
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '20' },
    { id: 'parafuso', nome: 'Parafuso para madeira 5 × 60', quantidade: '8' },
    { id: 'sapata', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  tipos: [
    { id: 'banco150', nome: 'Banco 1,50 m (1500 × 350)', valores: { L: 1500, P: 350, A: 450 } },
    { id: 'banco_encosto', nome: 'Banco com encosto (1800 × 450)', valores: { L: 1800, P: 450, A: 850, encosto: true } },
    { id: 'banco100', nome: 'Banco curto 1,00 m', valores: { L: 1000, P: 350, A: 450 } },
  ],
  tipoPadrao: 'banco150',
});

export const FAMILIA_BANCO_CORRIDO: Familia = comCorposNo3d({
  ...BANCO,
  simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '6'), [linha('0', 'pAss / 2', 'L', 'pAss / 2'), linha('0', 'pAss', 'L', 'pAss')])],
});

const PES_PUFF = [['pe1', '35', '35'], ['pe2', 'L - 75', '35'], ['pe3', '35', 'P - 75'], ['pe4', 'L - 75', 'P - 75']] as const;

const PUFF: Familia = nova({
  id: 'fam_puff',
  nome: 'Puff quadrado',
  categoria: 'mobiliario',
  descricao: 'Puff estofado de quinas arredondadas com vivo na costura, sobre pés de madeira. Por dentro é uma caixa de chapa de 15 mm com tampo, forrada de espuma.',
  parametros: [
    comprimento('L', 'Largura', 450, 350, 700),
    comprimento('A', 'Altura', 420, 300, 500),
    comprimento('P', 'Profundidade', 450, 350, 700),
    acabamento('acab', 'Revestimento', TECIDO),
    opcao(MAD, 'Material dos pés', MADEIRA, OPCOES_ESTRUTURA),
    numero('fofo', 'Fofura do estofado', 0.35, 0, 1, 0.05),
    chapa('corpoChapa', 'Chapa da caixa', 'mdf15', ['mdf15', 'mdf18']),
    derivado('e', 'Espessura da chapa', 'corpoChapa.esp'),
    derivado('hC', 'Altura da caixa', 'A - 70 - 60'),
  ],
  pecas: [
    ...PES_PUFF.map(([id, x, y]) => bloco(id, 'Pé de madeira', x, y, '0', '40', '40', '70', MAD)),
    bloco('fundo', 'Fundo da caixa', '10', '10', '70', 'L - 20', 'P - 20', 'e', 'corpoChapa', { papel: 'base' }),
    bloco('ladoF', 'Frente da caixa', '10', '10', '70 + e', 'L - 20', 'e', 'hC - 2 * e', 'corpoChapa', { papel: 'painel' }),
    bloco('ladoT', 'Traseira da caixa', '10', 'P - 10 - e', '70 + e', 'L - 20', 'e', 'hC - 2 * e', 'corpoChapa', { papel: 'painel' }),
    bloco('ladoE', 'Lateral esquerda da caixa', '10', '10 + e', '70 + e', 'e', 'P - 20 - 2 * e', 'hC - 2 * e', 'corpoChapa', { papel: 'lateral' }),
    bloco('ladoD', 'Lateral direita da caixa', 'L - 10 - e', '10 + e', '70 + e', 'e', 'P - 20 - 2 * e', 'hC - 2 * e', 'corpoChapa', { papel: 'lateral' }),
    bloco('topo', 'Tampo da caixa', '10', '10', '70 + hC - e', 'L - 20', 'P - 20', 'e', 'corpoChapa', { papel: 'topo' }),
    bloco('corpo', 'Espuma do assento (60 mm)', '0', '0', '70 + hC', 'L', 'P', '60', 'mat_estofado', { papel: 'painel' }),
  ],
  corpos: [
    ...PES_PUFF.map(([id, x, y]) => pernaConica(`${id}Corpo`, 'Pé torneado', `${x} + 20`, `${y} + 20`, '0', '40', '26', '72', MAD)),
    caixa('corpoRevestido', 'Corpo revestido', 'L / 2', 'P / 2', '70', 'L - 6', 'P - 6', 'hC + 6', '34', '10', 'acab'),
    { id: 'vivo', nome: 'Vivo da costura', papel: 'corpo', forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: '9', raioCanto: '37' }, comprimento: '9', arredondarArestas: '4' }, quadro: { origem: ['L / 2', 'P / 2', '70 + hC - 4'] }, material: 'acab' },
    estofado('assentoPuff', 'Assento estofado', { largura: 'L - 4', profundidade: 'P - 4', altura: '120', fofo: 'fofo', costura: 'false', quadrado: '0.88' },
      { larguraM: 0.446, profundidadeM: 0.446, alturaM: 0.12, fofo: 0.35, costura: false, quadrado: 0.88 },
      { material: 'acab', quadro: { origem: ['2', '2', 'A - 120'] } }),
  ],
  ferragens: [
    { id: 'parafuso', nome: 'Parafuso para madeira 4 × 40', quantidade: '20' },
    { id: 'sapata', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  tipos: [
    { id: 'puff45', nome: 'Puff 450 × 450', valores: { L: 450, P: 450, A: 420 } },
    { id: 'puff60', nome: 'Puff 600 × 600', valores: { L: 600, P: 600, A: 400 } },
    { id: 'puff_retangular', nome: 'Puff retangular 700 × 400', valores: { L: 700, P: 400, A: 380 } },
  ],
  tipoPadrao: 'puff45',
});

export const FAMILIA_PUFF: Familia = comCorposNo3d({
  ...PUFF,
  simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '37'), [areaSuave('25', '25', 'L - 50', 'P - 50', '28')])],
});

export const ASSENTOS_NOVOS: Familia[] = [FAMILIA_CADEIRA, FAMILIA_CADEIRA_BRACOS, FAMILIA_BANQUETA, FAMILIA_BANCO_CORRIDO, FAMILIA_PUFF];
