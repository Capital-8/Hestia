import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { bloco, nova } from './novosApoio.ts';
import {
  acabamento, alca, calc, contar, estofado, medida, numero, angulo, opcao, simNao,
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
    acabamento(),
    numero('fofo', 'Fofura do estofado', 0.6, 0, 1, 0.05),
    angulo('inclinacaoEncosto', 'Inclinação do encosto', 8, -5, 30),
    medida('curvaBraco', 'Curva do braço', 80, 0, 220),
    medida('raioQuina', 'Raio das quinas', 35, 0, 120, 5),
    calc('bracoL', 'Largura do braço', 'braco == "fino" ? 100 : (braco == "largo" ? 220 : (braco == "sem" ? 0 : 160))'),
    calc('encostoP', 'Espessura do encosto', 'encosto == "baixo" ? 160 : 200'),
    calc('hAssento', 'Altura da almofada', '160'),
    calc('wChaise', 'Largura da chaise', 'chaise == "nenhuma" ? 0 : min(800, L * 0.35)'),
    calc('x0Assento', 'Início dos assentos', 'chaise == "esquerda" ? wChaise : 0'),
    calc('nAssentos', 'Número de assentos', 'assento == "dividido" ? lugares : 1'),
    calc('wLugar', 'Largura de cada lugar', '(L - 2 * bracoL - wChaise) / nAssentos'),
    calc('pChaise', 'Avanço da chaise', 'chaise == "nenhuma" ? 0 : max(260, P * 0.28)'),
    calc('pMain', 'Profundidade do assento', 'P - pChaise'),
    calc('yMain', 'Início da ala principal', 'pChaise'),
    calc('hp', 'Altura dos pés', 'pes == "base" ? 0 : (pes == "embutido" ? 70 : 100)'),
    calc('hEncosto', 'Altura do encosto', 'encosto == "alto" ? A : (encosto == "baixo" ? A - 160 : A - 100)'),
  ];
}

function pecas(): Peca[] {
  const out: Peca[] = [
    bloco('base', 'Base estofada', '0', '0', 'hp', 'L', 'P', '100', 'acab', {
      papel: 'base', contorno: { tipo: 'retangulo', raioCanto: 'raioQuina' }, veio: 'a',
    }),
    bloco('pe1', 'Pé frontal esquerdo', '30', '30', '0', '50', '50', 'hp', 'acab', { quando: 'pes != "base"' }),
    bloco('pe2', 'Pé frontal direito', 'L - 80', '30', '0', '50', '50', 'hp', 'acab', { quando: 'pes != "base"' }),
    bloco('pe3', 'Pé traseiro esquerdo', '30', 'P - 80', '0', '50', '50', 'hp', 'acab', { quando: 'pes != "base"' }),
    bloco('pe4', 'Pé traseiro direito', 'L - 80', 'P - 80', '0', '50', '50', 'hp', 'acab', { quando: 'pes != "base"' }),
    bloco('bracoE', 'Braço esquerdo', '0', 'yMain', 'hp + 100', 'bracoL', 'pMain', 'A - hp - 140', 'acab', { quando: 'braco != "sem"' }),
    bloco('bracoD', 'Braço direito', 'L - bracoL', 'yMain', 'hp + 100', 'bracoL', 'pMain', 'A - hp - 140', 'acab', { quando: 'braco != "sem"' }),
    bloco('costas', 'Costas', 'bracoL', 'P - encostoP', 'hp + 100', 'L - 2 * bracoL', 'encostoP', 'hEncosto - hp - 100', 'acab', {
      papel: 'painel', inclinacao: '-inclinacaoEncosto', veio: 'a',
    }),
    bloco('topoCostas', 'Topo das costas', 'bracoL', 'P - encostoP', 'hEncosto - 20', 'L - 2 * bracoL', 'encostoP', '20', 'acab'),
    bloco('vivoAssento', 'Vivo do assento', 'bracoL + x0Assento + (i - 1) * wLugar + 6', 'yMain + 6', 'hp + 100 + hAssento', 'wLugar - 12', '10', '10', 'acab', { quando: 'costura == "vivo"', repetir: 'nAssentos' }),
    bloco('botaoCostasA', 'Botão do capitonê (linha 1)', 'bracoL + (i - 0.5) * (L - 2 * bracoL) / nAssentos - 18', 'P - encostoP - 6', 'hp + 100 + (hEncosto - hp - 100) * 0.62', '36', '36', '8', 'acab', { quando: 'costura == "capitone" && encosto != "baixo"', repetir: 'nAssentos', contorno: { tipo: 'retangulo', raioCanto: '18' } }),
    bloco('botaoCostasB', 'Botão do capitonê (linha 2)', 'bracoL + (i - 0.5) * (L - 2 * bracoL) / nAssentos - 18', 'P - encostoP - 6', 'hp + 100 + (hEncosto - hp - 100) * 0.32', '36', '36', '8', 'acab', { quando: 'costura == "capitone" && encosto == "alto"', repetir: 'nAssentos', contorno: { tipo: 'retangulo', raioCanto: '18' } }),
    bloco('travessa', 'Travessa de apoio', 'bracoL', 'yMain + 20', 'hp + 100', 'L - 2 * bracoL', '60', '60', 'acab', { quando: 'braco != "sem"' }),
  ];
  // Pés mais estreitos no palito e recuados no embutido.
  for (const id of ['pe1', 'pe2', 'pe3', 'pe4']) {
    const pe = out.find((x) => x.id === id);
    if (pe !== undefined) {
      pe.tamanho = ['pes == "palito" ? 30 : 50', 'pes == "palito" ? 30 : 50'];
      pe.origem = [
        id === 'pe1' || id === 'pe3' ? '40' : 'L - 40 - 50',
        id === 'pe1' || id === 'pe2' ? '40' : 'P - 40 - 50',
        '0',
      ];
    }
  }
  return out;
}

function corpos(): Corpo[] {
  const out: Corpo[] = [
    estofado('assento1', 'Almofada de assento', {
      largura: 'wLugar - 14', profundidade: 'pMain - encostoP - 14', altura: 'hAssento', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.55, profundidadeM: 0.5, alturaM: 0.16, fofo: 0.6, costura: true }, {
      material: 'acab', repetir: 'nAssentos',
      quadro: { origem: ['bracoL + x0Assento + (i - 1) * wLugar + 7', 'yMain + 7', 'hp + 100'] },
    }),
    estofado('assentoChaise', 'Almofada da chaise', {
      largura: 'wChaise - 14', profundidade: 'P - 14', altura: 'hAssento', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.7, profundidadeM: 0.85, alturaM: 0.16, fofo: 0.6, costura: true }, {
      material: 'acab', quando: 'chaise != "nenhuma"',
      quadro: { origem: ['chaise == "esquerda" ? 7 : L - wChaise + 7', '7', 'hp + 100'] },
    }),
    estofado('costasAlmofada', 'Almofada do encosto', {
      largura: 'wLugar - 24', profundidade: '140', altura: 'min(430, hEncosto - hp - 120)', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.5, profundidadeM: 0.14, alturaM: 0.4, fofo: 0.65, costura: true }, {
      material: 'acab', repetir: 'nAssentos', quando: 'encosto == "almofadas"',
      quadro: { origem: ['bracoL + x0Assento + (i - 1) * wLugar + 12', 'P - encostoP - 140', 'hp + 100 + hAssento'] },
    }),
    estofado('almofada1', 'Almofada solta esquerda', {
      largura: 'min(420, wLugar * 0.8)', profundidade: '420', altura: '150', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.4, profundidadeM: 0.4, alturaM: 0.15, fofo: 0.8, costura: true }, {
      material: 'acab', quando: 'almofadas',
      quadro: { origem: ['bracoL + 30', 'P - encostoP - 300', 'hp + 100 + hAssento'] },
    }),
    estofado('almofada2', 'Almofada solta direita', {
      largura: 'min(420, wLugar * 0.8)', profundidade: '420', altura: '150', fofo: 'fofo', costura: 'costura != "nenhuma"',
    }, { larguraM: 0.4, profundidadeM: 0.4, alturaM: 0.15, fofo: 0.8, costura: true }, {
      material: 'acab', quando: 'almofadas',
      quadro: { origem: ['L - bracoL - min(420, wLugar * 0.8) - 30', 'P - encostoP - 300', 'hp + 100 + hAssento'] },
    }),
  ];
  // Braço curvo: varredura de perfil retangular numa trajetória que se afasta do móvel.
  const perfil = { tipo: 'retangulo' as const, largura: 'bracoL * 0.6', altura: '70', raioCanto: '24' };
  out.push(
    {
      id: 'bracoCurvoE', nome: 'Braço curvo esquerdo', papel: 'corpo', forma: {
        tipo: 'varredura', perfil, caminho: {
          pontos: [['bracoL / 2', 'yMain + 20', 'A - 50'], ['bracoL / 2 - curvaBraco', 'yMain + pMain / 2', 'A - 20'], ['bracoL / 2', 'yMain + pMain - 20', 'A - 50']],
          raios: ['min(220, pMain / 2)'], segmentosPorCurva: '10',
        },
      }, quadro: { origem: ['0', '0', '0'] }, material: 'acab', quando: 'braco == "curvo"',
    },
    {
      id: 'bracoCurvoD', nome: 'Braço curvo direito', papel: 'corpo', forma: {
        tipo: 'varredura', perfil, caminho: {
          pontos: [['L - bracoL / 2', 'yMain + 20', 'A - 50'], ['L - bracoL / 2 + curvaBraco', 'yMain + pMain / 2', 'A - 20'], ['L - bracoL / 2', 'yMain + pMain - 20', 'A - 50']],
          raios: ['min(220, pMain / 2)'], segmentosPorCurva: '10',
        },
      }, quadro: { origem: ['0', '0', '0'] }, material: 'acab', quando: 'braco == "curvo"',
    },
    {
      id: 'bracoRetoE', nome: 'Travessa do braço esquerdo', papel: 'corpo', forma: {
        tipo: 'extrusao', perfil, comprimento: 'pMain', arredondarArestas: '18',
      }, quadro: { origem: ['bracoL / 2', 'yMain', 'A - 70'], rotacao: ['90', '0', '0'] }, material: 'acab', quando: 'braco == "reto" || braco == "fino" || braco == "largo"',
    },
    {
      id: 'bracoRetoD', nome: 'Travessa do braço direito', papel: 'corpo', forma: {
        tipo: 'extrusao', perfil, comprimento: 'pMain', arredondarArestas: '18',
      }, quadro: { origem: ['L - bracoL / 2', 'yMain', 'A - 70'], rotacao: ['90', '0', '0'] }, material: 'acab', quando: 'braco == "reto" || braco == "fino" || braco == "largo"',
    },
  );
  return out;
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
  return nova({
    id: poltrona ? 'fam_gerador_poltrona' : 'fam_gerador_sofa',
    nome: poltrona ? 'Poltrona (gerador)' : 'Sofá (gerador)',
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
  });
}

export const FAMILIA_GERADOR_SOFA: Familia = gerar(false);
export const FAMILIA_GERADOR_POLTRONA: Familia = gerar(true);
export const GERADORES_SOFA: Familia[] = [FAMILIA_GERADOR_SOFA, FAMILIA_GERADOR_POLTRONA];
