import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { bloco, nova, placaY } from './novosApoio.ts';
import { acabamento, alca, angulo, calc, comVeio, estofado, medida, numero, opcao, simNao, veio } from './geradoresApoio.ts';

/*
 * Geradores de CAMA, COLCHÃO e TRAVESSEIRO/ALMOFADA (0.2.9). A cama tem cabeceira estofada/madeira/capitonê, baú, pés e
 * colchão; o colchão e o travesseiro têm espessura, borda arredondada, costura e "fofo" (malha de estofado congelada).
 * As alças na tela ajustam a inclinação da cabeceira, as quinas e a fofura.
 */

const CABECEIRAS: ReadonlyArray<readonly [string, string]> = [['estofada', 'Estofada'], ['madeira', 'Madeira'], ['capitone', 'Capitonê']];
const PES_CAMA: ReadonlyArray<readonly [string, string]> = [['palito', 'Palito'], ['quadrado', 'Quadrado'], ['embutido', 'Embutido']];
const COSTURAS: ReadonlyArray<readonly [string, string]> = [['nenhuma', 'Nenhuma'], ['pesponto', 'Pesponto'], ['vivo', 'Vivo']];

function parametrosCama(): Parametro[] {
  return [
    medida('L', 'Largura', 1380, 880, 2000),
    medida('A', 'Altura da cabeceira', 1000, 700, 1300),
    medida('P', 'Comprimento', 1940, 1900, 2150),
    medida('hp', 'Altura dos pés', 120, 60, 200),
    medida('hBase', 'Altura da base', 200, 100, 320),
    medida('hColchao', 'Altura do colchão', 250, 150, 350),
    opcao('cabeceira', 'Cabeceira', 'estofada', CABECEIRAS),
    opcao('pes', 'Pés', 'palito', PES_CAMA),
    simNao('bau', 'Baú sob a base', false),
    acabamento('acab', 'Acabamento', 'mat_estofado'),
    veio('veio', 'Direção do veio', 'b'),
    numero('fofo', 'Fofura do estofado', 0.6, 0, 1, 0.05),
    angulo('inclinacaoCabeceira', 'Inclinação da cabeceira', 5, -5, 20),
    medida('raioQuina', 'Raio das quinas', 30, 0, 120, 5),
    calc('ePe', 'Espessura do pé', 'pes == "palito" ? 35 : 55'),
    calc('recuoPe', 'Recuo dos pés', 'pes == "embutido" ? 80 : 30'),
    calc('pColchao', 'Profundidade útil', 'P - 60'),
  ];
}

function pecasCama(): Peca[] {
  return [
    bloco('pe1', 'Pé frontal esquerdo', 'recuoPe', 'recuoPe', '0', 'ePe', 'ePe', 'hp', 'acab'),
    bloco('pe2', 'Pé frontal direito', 'L - recuoPe - ePe', 'recuoPe', '0', 'ePe', 'ePe', 'hp', 'acab'),
    bloco('pe3', 'Pé traseiro esquerdo', 'recuoPe', 'P - 60 - ePe', '0', 'ePe', 'ePe', 'hp', 'acab'),
    bloco('pe4', 'Pé traseiro direito', 'L - recuoPe - ePe', 'P - 60 - ePe', '0', 'ePe', 'ePe', 'hp', 'acab'),
    bloco('base', 'Base da cama', '0', '0', 'hp', 'L', 'pColchao', 'hBase', 'acab', { papel: 'base', contorno: { tipo: 'retangulo', raioCanto: 'raioQuina' }, veio: 'a' }),
    bloco('bauFrente', 'Frente do baú', '40', '0', 'hp + 40', 'L - 80', '18', 'hBase - 80', 'acab', { quando: 'bau', papel: 'frente_gaveta' }),
    bloco('bauPuxador', 'Puxador do baú', 'L / 2 - 120', '0', 'hp + hBase / 2', '240', '18', '20', 'mat_metal', { quando: 'bau' }),
    bloco('cabeceiraMadeira', 'Cabeceira de madeira', '0', 'P - 60', '0', 'L', 'A', '60', 'acab', { quando: 'cabeceira == "madeira"', papel: 'painel', veio: 'b' }),
    placaY('cabeceiraBase', 'Painel da cabeceira', 'painel', '0', 'P - 60', '0', 'L', 'A', '60', 'acab', { quando: 'cabeceira != "madeira"', inclinacao: '-inclinacaoCabeceira' }),
    bloco('botaoCab1', 'Botão do capitonê (linha 1)', 'L / 4 - 18', 'P - 70', 'A * 0.62', '36', '20', '36', 'acab', { quando: 'cabeceira == "capitone"', contorno: { tipo: 'retangulo', raioCanto: '9' } }),
    bloco('botaoCab2', 'Botão do capitonê (linha 2)', 'L / 2 - 18', 'P - 70', 'A * 0.62', '36', '20', '36', 'acab', { quando: 'cabeceira == "capitone"', contorno: { tipo: 'retangulo', raioCanto: '9' } }),
    bloco('botaoCab3', 'Botão do capitonê (linha 3)', '3 * L / 4 - 18', 'P - 70', 'A * 0.62', '36', '20', '36', 'acab', { quando: 'cabeceira == "capitone"', contorno: { tipo: 'retangulo', raioCanto: '9' } }),
  ];
}

function corposCama(): Corpo[] {
  return [
    estofado('colchao', 'Colchão', {
      largura: 'L - 20', profundidade: 'pColchao - 20', altura: 'hColchao', fofo: 'fofo', costura: 'true',
    }, { larguraM: 1.36, profundidadeM: 1.86, alturaM: 0.25, fofo: 0.55, costura: true }, {
      material: 'acab', quadro: { origem: ['10', '10', 'hp + hBase'] },
    }),
    estofado('cabeceiraEstofada', 'Almofada da cabeceira', {
      largura: 'L - 60', profundidade: '70', altura: 'A - 80', fofo: 'fofo', costura: 'cabeceira == "capitone"',
    }, { larguraM: 1.32, profundidadeM: 0.07, alturaM: 0.92, fofo: 0.7, costura: true }, {
      material: 'acab', quando: 'cabeceira != "madeira"',
      quadro: { origem: ['30', 'P - 150', '40'], rotacao: ['-inclinacaoCabeceira', '0', '0'] },
    }),
  ];
}

export const FAMILIA_GERADOR_CAMA: Familia = nova({
  id: 'fam_gerador_cama',
  nome: 'Cama (gerador)',
  categoria: 'mobiliario',
  descricao: 'Cama paramétrica de solteiro a king, com cabeceira estofada/madeira/capitonê, baú opcional, pés e colchão de estofado congelado. As opções refazem a forma; as alças ajustam a inclinação e as quinas.',
  parametros: parametrosCama(),
  pecas: pecasCama().map((p) => comVeio(p)),
  corpos: corposCama(),
  alcas: [
    alca('alcaCabeceira', 'inclinacaoCabeceira', ['L / 2', 'P - 60', 'A - 10'], 'y', 180, { passo: 1 }),
    alca('alcaQuinaCama', 'raioQuina', ['L', '0', 'hp + hBase / 2'], 'x', 1000, { sentido: -1, passo: 5 }),
    alca('alcaFofo', 'fofo', ['L / 2', 'P / 2', 'hp + hBase + hColchao'], 'z', 0.5, { passo: 0.05 }),
  ],
  ferragens: [{ id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' }, { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '12' }],
  tipos: [
    { id: 'solteiro', nome: 'Solteiro (880 × 1940)', valores: { L: 880, P: 1940 } },
    { id: 'casal', nome: 'Casal (1380 × 1940)', valores: { L: 1380, P: 1940 } },
    { id: 'queen', nome: 'Queen (1580 × 2040)', valores: { L: 1580, P: 2040 } },
    { id: 'king', nome: 'King (1930 × 2090)', valores: { L: 1930, P: 2090 } },
    { id: 'casal_bau', nome: 'Casal com baú', valores: { L: 1380, P: 1940, bau: true } },
    { id: 'queen_capitone', nome: 'Queen capitonê', valores: { L: 1580, P: 2040, cabeceira: 'capitone' } },
  ],
  tipoPadrao: 'casal',
});

function parametrosColchao(): Parametro[] {
  return [
    medida('L', 'Largura', 1380, 880, 2000),
    medida('P', 'Comprimento', 1880, 1800, 2100),
    medida('A', 'Espessura', 250, 120, 400),
    simNao('bordaArredondada', 'Borda arredondada', true),
    opcao('costura', 'Costura', 'vivo', COSTURAS),
    acabamento(),
    numero('fofo', 'Fofura', 0.55, 0, 1, 0.05),
    calc('raioBorda', 'Raio da borda', 'bordaArredondada ? min(80, A / 2) : 0'),
  ];
}

function pecasColchao(): Peca[] {
  return [
    bloco('nucleo', 'Núcleo do colchão', '0', '0', '0', 'L', 'P', 'A - 8', 'acab', { papel: 'base', contorno: { tipo: 'retangulo', raioCanto: 'raioBorda' }, detalhe3d: ['grosso'] }),
    bloco('vivoE', 'Vivo esquerdo', '0', '0', 'A - 12', '8', 'P', '12', 'acab', { quando: 'costura != "nenhuma"' }),
    bloco('vivoD', 'Vivo direito', 'L - 8', '0', 'A - 12', '8', 'P', '12', 'acab', { quando: 'costura != "nenhuma"' }),
    bloco('vivoF', 'Vivo frontal', '8', '0', 'A - 12', 'L - 16', '8', '12', 'acab', { quando: 'costura != "nenhuma"' }),
    bloco('vivoT', 'Vivo traseiro', '8', 'P - 8', 'A - 12', 'L - 16', '8', '12', 'acab', { quando: 'costura != "nenhuma"' }),
  ];
}

export const FAMILIA_GERADOR_COLCHAO: Familia = nova({
  id: 'fam_gerador_colchao',
  nome: 'Colchão (gerador)',
  categoria: 'mobiliario',
  descricao: 'Colchão paramétrico com espessura, borda arredondada, costura/pesponto e fofura. A malha é gerada e congelada; o botão "Refazer estofado" reconstrói a almofada com os valores atuais.',
  parametros: parametrosColchao(),
  pecas: pecasColchao(),
  corpos: [
    estofado('colchaoEstofado', 'Colchão estofado', {
      largura: 'L', profundidade: 'P', altura: 'A', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 1.38, profundidadeM: 1.88, alturaM: 0.25, fofo: 0.55, costura: true }, {
      material: 'acab',
    }),
  ],
  alcas: [alca('alcaFofoColchao', 'fofo', ['L / 2', 'P / 2', 'A + 20'], 'z', 0.5, { passo: 0.05 })],
  ferragens: [],
  tipos: [
    { id: 'colchao_solteiro', nome: 'Solteiro (880 × 1880)', valores: { L: 880, P: 1880, A: 220 } },
    { id: 'colchao_casal', nome: 'Casal (1380 × 1880)', valores: { L: 1380, P: 1880, A: 250 } },
    { id: 'colchao_queen', nome: 'Queen (1580 × 1980)', valores: { L: 1580, P: 1980, A: 280 } },
    { id: 'colchao_king', nome: 'King (1930 × 2030)', valores: { L: 1930, P: 2030, A: 300 } },
  ],
  tipoPadrao: 'colchao_casal',
});

function parametrosTravesseiro(): Parametro[] {
  return [
    medida('L', 'Largura', 500, 250, 900),
    medida('A', 'Altura', 120, 60, 250),
    medida('P', 'Profundidade', 300, 180, 600),
    opcao('costura', 'Costura', 'vivo', COSTURAS),
    acabamento(),
    numero('fofo', 'Fofura', 0.8, 0, 1, 0.05),
  ];
}

export const FAMILIA_GERADOR_TRAVESSEIRO: Familia = nova({
  id: 'fam_gerador_travesseiro',
  nome: 'Travesseiro / almofada (gerador)',
  categoria: 'mobiliario',
  descricao: 'Travesseiro ou almofada paramétrica: tamanho, altura, costura e fofura. A malha inflada é gerada e congelada, com a alça "fofo" na tela e o botão "Refazer estofado".',
  parametros: parametrosTravesseiro(),
  pecas: [
    bloco('nucleo', 'Núcleo do travesseiro', '0', '0', '0', 'L', 'P', 'A - 12', 'acab', { papel: 'base', contorno: { tipo: 'retangulo', raioCanto: 'min(60, A / 2)' }, detalhe3d: ['grosso'] }),
    bloco('vivo', 'Vivo do travesseiro', '6', '6', 'A - 10', 'L - 12', '10', '10', 'acab', { quando: 'costura != "nenhuma"' }),
  ],
  corpos: [
    estofado('almofadaEstofada', 'Almofada estofada', {
      largura: 'L', profundidade: 'P', altura: 'A', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.5, profundidadeM: 0.3, alturaM: 0.12, fofo: 0.8, costura: true }, {
      material: 'acab',
    }),
  ],
  alcas: [alca('alcaFofoTravesseiro', 'fofo', ['L / 2', 'P / 2', 'A + 20'], 'z', 0.5, { passo: 0.05 })],
  ferragens: [],
  tipos: [
    { id: 'travesseiro_50x30', nome: 'Travesseiro 500 × 300 × 120', valores: { L: 500, P: 300, A: 120 } },
    { id: 'almofada_45x45', nome: 'Almofada 450 × 450 × 150', valores: { L: 450, P: 450, A: 150, fofo: 0.9 } },
    { id: 'almofada_60x40', nome: 'Almofada 600 × 400 × 160', valores: { L: 600, P: 400, A: 160 } },
    { id: 'travesseiro_kids', nome: 'Travesseiro infantil 400 × 250 × 90', valores: { L: 400, P: 250, A: 90 } },
  ],
  tipoPadrao: 'travesseiro_50x30',
});

export const GERADORES_CAMA: Familia[] = [FAMILIA_GERADOR_CAMA, FAMILIA_GERADOR_COLCHAO, FAMILIA_GERADOR_TRAVESSEIRO];
