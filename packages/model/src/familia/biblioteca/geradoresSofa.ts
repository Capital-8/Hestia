import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { bloco, nova, placaX, placaY } from './novosApoio.ts';
import { botao, caixa, cilindro, pernaConica, pernaQuadrada, placaInclinada } from './geradoresFormas.ts';
import {
  acabamento, CAMURCA, LA, alca, comCorposNo3d, OPCOES_ESTRUTURA, calc, contar, estofado, medida, MADEIRA, numero, angulo, opcao, simNao,
} from './geradoresApoio.ts';

/*
 * Gerador de SOFÁ e POLTRONA (0.2.9): assentos, chaise, braço reto/curvo/fino/largo/sem, encosto alto/baixo/almofadas,
 * assento único/dividido, pés, costura/vivo/capitonê e almofadas soltas. A estrutura é de chapas; as almofadas, braços
 * curvos e almofadas soltas são corpos de estofado congelado (com botão "Refazer estofado" no painel do corpo).
 */

const LADOS: ReadonlyArray<readonly [string, string]> = [['nenhuma', 'Sem chaise'], ['esquerda', 'Chaise à esquerda'], ['direita', 'Chaise à direita']];
const BRACOS: ReadonlyArray<readonly [string, string]> = [['reto', 'Direito'], ['curvo', 'Curvo'], ['fino', 'Fino'], ['largo', 'Largo'], ['sem', 'Sem braço']];
const ENCOSTOS: ReadonlyArray<readonly [string, string]> = [['alto', 'Alto'], ['baixo', 'Baixo'], ['almofadas', 'Almofadas soltas']];
const ASSENTOS: ReadonlyArray<readonly [string, string]> = [['unico', 'Único'], ['dividido', 'Dividido']];
const PES: ReadonlyArray<readonly [string, string]> = [['palito', 'Palito'], ['quadrado', 'Quadrado'], ['embutido', 'Embutido'], ['base', 'Base']];
const COSTURAS: ReadonlyArray<readonly [string, string]> = [['nenhuma', 'Nenhuma'], ['vivo', 'Vivo'], ['capitone', 'Capitonê']];


function parametros(poltrona: boolean): Parametro[] {
  return [
    medida('L', 'Largura', poltrona ? 800 : 2000, poltrona ? 650 : 1200, poltrona ? 1100 : 3200),
    medida('A', 'Altura total', 850, 720, 1050),
    medida('P', 'Profundidade', poltrona ? 850 : 900, poltrona ? 700 : 800, poltrona ? 1150 : 1800),
    contar('lugares', 'Lugares', poltrona ? 1 : 3, 1, poltrona ? 1 : 4),
    opcao('chaise', 'Chaise', 'nenhuma', LADOS),
    opcao('braco', 'Braço', 'reto', BRACOS),
    opcao('encosto', 'Encosto', 'alto', ENCOSTOS),
    opcao('assento', 'Assento', 'dividido', ASSENTOS),
    opcao('pes', 'Pés', 'palito', PES),
    opcao('costura', 'Costura', 'vivo', COSTURAS),
    simNao('almofadas', 'Almofadas soltas', true),
    acabamento('acab', 'Estrutura e assento', LA),
    acabamento('acabAlmofada', 'Almofadas de encosto', CAMURCA),
    opcao('acabPes', 'Material dos pés', MADEIRA, OPCOES_ESTRUTURA),
    numero('fofo', 'Fofura do estofado', 0.35, 0, 1, 0.05),
    angulo('inclinacaoEncosto', 'Inclinação do encosto', 8, -5, 30),
    medida('curvaBraco', 'Curva do braço', 80, 0, 220),
    medida('raioQuina', 'Raio das quinas', 35, 0, 120, 5),
    calc('bracoL', 'Largura do braço', 'braco == "fino" ? 100 : (braco == "largo" ? 220 : (braco == "sem" ? 0 : 160))'),
    calc('encostoP', 'Espessura do encosto', 'encosto == "almofadas" ? 110 : (encosto == "baixo" ? 170 : 200)'),
    calc('hAssento', 'Altura da almofada', '160'),
    calc('hp', 'Altura dos pés', 'pes == "base" ? 0 : (pes == "embutido" ? 60 : (pes == "quadrado" ? 110 : 160))'),
    calc('zAss', 'Topo da base', '440 - hAssento'),
    calc('hBase', 'Altura da base', 'zAss - hp'),
    calc('bE', 'Braço esquerdo (largura)', 'chaise == "esquerda" ? 0 : bracoL'),
    calc('bD', 'Braço direito (largura)', 'chaise == "direita" ? 0 : bracoL'),
    calc('wChaise', 'Largura da chaise', 'chaise == "nenhuma" ? 0 : min(800, L * 0.35)'),
    calc('x0Assento', 'Início dos assentos', 'chaise == "esquerda" ? wChaise : bE'),
    calc('nAssentos', 'Número de assentos', 'assento == "dividido" ? lugares : 1'),
    calc('wLugar', 'Largura de cada lugar', '(L - bE - bD - wChaise) / nAssentos'),
    calc('pChaise', 'Avanço da chaise', 'chaise == "nenhuma" ? 0 : max(260, P * 0.28)'),
    calc('pMain', 'Profundidade da ala principal', 'P - pChaise'),
    calc('yMain', 'Início da ala principal', 'pChaise'),
    calc('hEncosto', 'Altura do encosto', 'encosto == "baixo" ? A - 120 : A'),
    calc('hArm', 'Altura do braço', 'braco == "largo" ? 600 : 640'),
    calc('pAssento', 'Profundidade da almofada', 'pMain - encostoP - 40'),
    calc('hCostas', 'Altura útil das costas', 'hEncosto - zAss'),
  ];
}

/**
 * Peças de referência (lista de corte, caixa nominal e orçamento). No 3D, quem aparece são os corpos estofados: a família
 * marca `corposSubstituemPecas3d`, então estas chapas ficam só como estrutura de fábrica.
 */
function pecas(): Peca[] {
  return [
    bloco('baseEstr', 'Base (estrutura)', 'bE', 'yMain', 'hp', 'L - bE - bD', 'pMain', 'hBase', 'acab', { papel: 'base' }),
    bloco('baseChaiseEstr', 'Base da chaise (estrutura)', 'chaise == "esquerda" ? 0 : L - wChaise', '0', 'hp', 'wChaise', 'yMain', 'hBase', 'acab', { papel: 'base', quando: 'chaise != "nenhuma"' }),
    bloco('pe1Estr', 'Pé frontal esquerdo', '40', 'yMain + 40', '0', '40', '40', 'hp', 'acabPes', { quando: 'pes != "base"' }),
    bloco('pe2Estr', 'Pé frontal direito', 'L - 80', 'yMain + 40', '0', '40', '40', 'hp', 'acabPes', { quando: 'pes != "base"' }),
    bloco('pe3Estr', 'Pé traseiro esquerdo', '40', 'P - 80', '0', '40', '40', 'hp', 'acabPes', { quando: 'pes != "base"' }),
    bloco('pe4Estr', 'Pé traseiro direito', 'L - 80', 'P - 80', '0', '40', '40', 'hp', 'acabPes', { quando: 'pes != "base"' }),
    placaY('costasEstr', 'Estrutura das costas', 'painel', 'x0Assento', 'P - encostoP', 'zAss', 'wLugar * nAssentos', 'hEncosto - zAss', 'encostoP', 'acab'),
    placaX('bracoEstrE', 'Estrutura do braço esquerdo', 'painel', '0', 'yMain', 'hp', 'pMain', 'hArm - hp', 'bracoL', 'acab', { quando: 'braco != "sem" && bE > 0' }),
    placaX('bracoEstrD', 'Estrutura do braço direito', 'painel', 'L - bracoL', 'yMain', 'hp', 'pMain', 'hArm - hp', 'bracoL', 'acab', { quando: 'braco != "sem" && bD > 0' }),
  ];
}

const MAT_PES = 'acabPes';

function corpos(): Corpo[] {
  const rq = 'raioQuina';
  const inc = 'inclinacaoEncosto';
  const out: Corpo[] = [
    // Base (caixa estofada) da ala principal e, com chaise, da ponta da chaise.
    caixa('base', 'Base estofada', 'L / 2', 'yMain + pMain / 2', 'hp', 'L', 'pMain', 'hBase', rq, '25', 'acab'),
    caixa('baseChaise', 'Base da chaise', 'chaise == "esquerda" ? wChaise / 2 : L - wChaise / 2', '(yMain + 80) / 2', 'hp', 'wChaise', 'yMain + 80', 'hBase', rq, '25', 'acab', { quando: 'chaise != "nenhuma"' }),
    // Pés
    ...pesDoSofa(),
    // Braços retos/finos/largos/curvos: corpo estofado de arestas boleadas, com almofada de braço (coxim) por cima e vivo na face da frente.
    ...[['E', 'bracoL / 2', 'bE'], ['D', 'L - bracoL / 2', 'bD']].flatMap(([lado, x, larguraDoLado]): Corpo[] => {
      const tem = `braco != "sem" && ${larguraDoLado} > 0`;
      const coxim = `braco != "curvo" && ${tem}`;
      return [
        {
          id: `braco${lado}`, nome: lado === 'E' ? 'Braço esquerdo' : 'Braço direito', papel: 'corpo',
          forma: {
            tipo: 'extrusao',
            perfil: {
              tipo: 'retangulo', largura: 'bracoL', altura: 'braco == "curvo" ? hArm - hp : hArm - hp - 60',
              raioCanto: 'braco == "curvo" ? bracoL / 2 - 1 : min(max(raioQuina, 40), bracoL / 2 - 1)',
            },
            comprimento: 'pMain',
            arredondarArestas: 'min(40, bracoL / 2 - 2)',
          },
          quadro: { origem: [x!, 'P', 'braco == "curvo" ? hp + (hArm - hp) / 2 : hp + (hArm - hp - 60) / 2'], rotacao: ['90', '0', '0'] },
          material: 'acab', quando: tem,
        },
        // Coxim do braço: estofado macio sobre o topo (costura aparente), do tamanho do braço.
        estofado(`coximBraco${lado}`, lado === 'E' ? 'Coxim do braço esquerdo' : 'Coxim do braço direito', {
          largura: 'bracoL', profundidade: 'pMain', altura: '90', fofo: '0.65', costura: 'costura != "nenhuma"', quadrado: '0.9',
        }, { larguraM: 0.16, profundidadeM: 0.7, alturaM: 0.09, fofo: 0.65, costura: true, quadrado: 0.9 }, {
          material: 'acab', quando: coxim, quadro: { origem: [`(${x!}) - bracoL / 2`, 'yMain', 'hArm - 90'] },
        }),
        // Vivo (cordão) numa costura recuada da face da frente do braço: rente, sem sair da silhueta.
        {
          id: `vivoBraco${lado}`, nome: lado === 'E' ? 'Vivo do braço esquerdo' : 'Vivo do braço direito', papel: 'corpo',
          forma: {
            tipo: 'extrusao',
            perfil: { tipo: 'retanguloOco', largura: 'bracoL - 44', altura: 'hArm - hp - 44', espessura: '10', raioCanto: 'braco == "curvo" ? (bracoL - 44) / 2 : max(10, min(raioQuina, (bracoL - 44) / 2)) ' },
            comprimento: '10', arredondarArestas: '4.9',
          },
          quadro: { origem: [x!, 'yMain + 4', 'hp + (hArm - hp) / 2'], rotacao: ['90', '0', '0'] },
          material: 'acab', quando: `${tem} && costura != "nenhuma"`,
        },
      ];
    }),
    // Encosto (alto/baixo): um painel por lugar, encostados e inclinados.
    placaInclinada('costas', 'Encosto', 'x0Assento + (i - 0.5) * wLugar', 'P', 'zAss + 60', 'wLugar - 3', 'hCostas - 60', 'encostoP', inc, rq, '35', 'acab', {
      quando: 'encosto != "almofadas"', repetir: 'nAssentos',
    }),
    // Fundo das costas: painel contínuo atrás das almofadas do encosto (por trás o sofá é fechado, sem vãos entre os lugares).
    placaInclinada('costasFundo', 'Fundo das costas', 'x0Assento + wLugar * nAssentos / 2', 'P - 6', 'zAss + 60', 'wLugar * nAssentos', 'hCostas - 90', '60', inc, rq, '20', 'acab', {
      quando: 'encosto != "almofadas"',
    }),
    // Encosto de almofadas: painel baixo de apoio e uma almofada por lugar.
    placaInclinada('costasApoio', 'Apoio do encosto', 'x0Assento + wLugar * nAssentos / 2', 'P', 'zAss + 60', 'wLugar * nAssentos', 'hCostas - 160', 'encostoP', inc, rq, '25', 'acab', {
      quando: 'encosto == "almofadas"',
    }),
    estofado('costasAlmofada', 'Almofada do encosto', {
      largura: 'wLugar - 8', profundidade: 'min(500, hCostas - 40)', altura: '170', fofo: 'fofo', costura: 'costura != "nenhuma"', quadrado: '0.85',
    }, { larguraM: 0.62, profundidadeM: 0.45, alturaM: 0.17, fofo: 0.4, costura: true, quadrado: 0.85 }, {
      material: 'acabAlmofada', repetir: 'nAssentos', quando: 'encosto == "almofadas"',
      quadro: { origem: ['x0Assento + (i - 1) * wLugar + 4', 'P - encostoP * cos(' + inc + ') + (hAssento - 65) * tan(' + inc + ') - 3', 'zAss + hAssento - 5'], rotacao: ['90 - ' + inc, '0', '0'] },
    }),
    // Almofadas de assento, alinhadas e encostadas, e a da chaise.
    estofado('assento1', 'Almofada de assento', {
      largura: 'wLugar - 2', profundidade: 'pAssento', altura: 'hAssento', fofo: 'fofo', costura: 'costura != "nenhuma"', quadrado: '0.85',
    }, { larguraM: 0.62, profundidadeM: 0.58, alturaM: 0.16, fofo: 0.35, costura: true, quadrado: 0.85 }, {
      material: 'acab', repetir: 'nAssentos',
      quadro: { origem: ['x0Assento + (i - 1) * wLugar + 1', 'yMain + 8', 'zAss'] },
    }),
    estofado('assentoChaise', 'Almofada da chaise', {
      largura: 'wChaise - 2', profundidade: 'P - encostoP - 40', altura: 'hAssento', fofo: 'fofo', costura: 'costura != "nenhuma"', quadrado: '0.85',
    }, { larguraM: 0.7, profundidadeM: 1.1, alturaM: 0.16, fofo: 0.35, costura: true, quadrado: 0.85 }, {
      material: 'acab', quando: 'chaise != "nenhuma"',
      quadro: { origem: ['chaise == "esquerda" ? 1 : L - wChaise + 1', '8', 'zAss'] },
    }),
    // Almofada de encosto solta, uma por assento e todas iguais (no capitonê o próprio encosto é o estofado trabalhado).
    estofado('almofadaEncosto', 'Almofada de encosto solta', {
      largura: 'wLugar - 70', profundidade: 'min(430, hCostas - 140)', altura: '130', fofo: '0.7', costura: 'costura != "nenhuma"', travesseiro: '1',
    }, { larguraM: 0.55, profundidadeM: 0.43, alturaM: 0.13, fofo: 0.7, costura: true, travesseiro: true }, {
      material: 'acabAlmofada', quando: 'almofadas && encosto != "almofadas" && costura != "capitone"', repetir: 'nAssentos',
      quadro: { origem: ['x0Assento + (i - 1) * wLugar + 35', 'P - encostoP * cos(' + inc + ') + (hAssento - 65) * tan(' + inc + ') - 3', 'zAss + hAssento - 5'], rotacao: ['90 - ' + inc, '0', '0'] },
    }),
  ];
  // Capitonê: duas fileiras de botões na face do encosto (3 por lugar).
  for (const [id, nome, f] of [['botaoA', 'Botões do capitonê (fileira de cima)', 0.8], ['botaoB', 'Botões do capitonê (fileira de baixo)', 0.55]] as const) {
    const col = '(i - 3 * floor((i - 1) / 3))';
    const lug = 'floor((i - 1) / 3)';
    const v = `((hCostas - 60) / cos(${inc}) * ${f})`;
    out.push(botao(id, nome,
      `x0Assento + ${lug} * wLugar + ${col} * wLugar / 4`,
      `P - ${v} * sin(${inc}) - encostoP * cos(${inc})`,
      `zAss + 60 + ${v} * cos(${inc}) + encostoP * sin(${inc})`,
      '34', inc, 'acab',
      { quando: f > 0.5 ? 'costura == "capitone" && encosto == "alto"' : 'costura == "capitone" && encosto != "almofadas"', repetir: 'nAssentos * 3' }));
  }
  return out;
}

function pesDoSofa(): Corpo[] {
  const pes: Corpo[] = [];
  for (const [n, x, y] of [['1', '60', 'yMain + 60'], ['2', 'L - 60', 'yMain + 60'], ['3', '60', 'P - 60'], ['4', 'L - 60', 'P - 60']] as const) {
    pes.push(
      pernaConica(`peP${n}`, `Pé palito ${n}`, x, y, '0', '42', '26', 'hp + 10', MAT_PES, { quando: 'pes == "palito"' }),
      pernaQuadrada(`peQ${n}`, `Pé quadrado ${n}`, x, y, '0', '60', '45', 'hp + 10', MAT_PES, { quando: 'pes == "quadrado"' }),
      cilindro(`peE${n}`, `Pé embutido ${n}`, x, y, '0', '60', 'hp + 10', '6', MAT_PES, { quando: 'pes == "embutido"' }),
    );
  }
  return pes;
}

function alcas(): Familia['alcas'] {
  return [
    alca('alcaBraco', 'curvaBraco', ['L - bracoL / 2', 'P / 2', 'A - 10'], 'x', 1000, { quando: 'braco == "curvo"', passo: 5 }),
    alca('alcaEncosto', 'inclinacaoEncosto', ['L / 2', 'P - encostoP', 'A - 10'], 'y', 180, { passo: 1 }),
    alca('alcaQuina', 'raioQuina', ['L', '0', 'hp + 50'], 'x', 1000, { sentido: -1, passo: 5 }),
    alca('alcaFofo', 'fofo', ['L / 2', 'P / 2', 'hp + 100 + hAssento + 30'], 'z', 0.5, { passo: 0.05 }),
  ];
}

function gerar(poltrona: boolean): Familia {
  return comCorposNo3d(nova({
    id: poltrona ? 'fam_gerador_poltrona' : 'fam_gerador_sofa',
    nome: poltrona ? 'Poltrona' : 'Sofá',
    categoria: 'mobiliario',
    descricao: poltrona
      ? 'Poltrona paramétrica com braço reto/curvo/fino/largo/sem, encosto alto/baixo/almofadas, pés e estofado congelado. As opções refazem a forma; as alças na tela ajustam braço, encosto, quinas e fofura.'
      : 'Sofá paramétrico de 1 a 4 lugares, com chaise à esquerda ou à direita, braço reto/curvo/fino/largo/sem, encosto alto/baixo/almofadas, assento único/dividido, pés, costura/vivo/capitonê e almofadas soltas. Tudo paramétrico.',
    parametros: parametros(poltrona),
    pecas: pecas(),
    corpos: corpos(),
    alcas: alcas(),
    ferragens: [{ id: 'pe', nome: 'Pé regulável', quantidade: '4' }, { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' }],
    tipos: poltrona
      ? [
        { id: 'poltrona_padrao', nome: 'Poltrona 800 × 850', valores: { L: 800, P: 850, lugares: 1 } },
        { id: 'poltrona_larga', nome: 'Poltrona larga 950 × 900', valores: { L: 950, P: 900, lugares: 1, braco: 'largo' } },
        { id: 'poltrona_curva', nome: 'Poltrona de braço curvo', valores: { L: 880, P: 880, lugares: 1, braco: 'curvo' } },
      ]
      : [
        { id: 'sofa2', nome: 'Sofá 2 lugares (1600 × 900)', valores: { L: 1600, P: 900, lugares: 2 } },
        { id: 'sofa3', nome: 'Sofá 3 lugares (2000 × 900)', valores: { L: 2000, P: 900, lugares: 3 } },
        { id: 'sofa4', nome: 'Sofá 4 lugares (2600 × 950)', valores: { L: 2600, P: 950, lugares: 4 } },
        { id: 'sofa_chaise', nome: 'Sofá com chaise (2400 × 1600)', valores: { L: 2400, P: 1600, lugares: 2, chaise: 'direita' } },
        { id: 'sofa_capitone', nome: 'Sofá capitonê (2000 × 900)', valores: { L: 2000, P: 900, lugares: 3, costura: 'capitone', encosto: 'alto' } },
      ],
    tipoPadrao: poltrona ? 'poltrona_padrao' : 'sofa3',
  }));
}

export const FAMILIA_GERADOR_SOFA: Familia = gerar(false);
export const FAMILIA_GERADOR_POLTRONA: Familia = gerar(true);
export const GERADORES_SOFA: Familia[] = [FAMILIA_GERADOR_SOFA, FAMILIA_GERADOR_POLTRONA];
