import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { bloco, nova } from './novosApoio.ts';
import {
  acabamento, alca, angulo, calc, comVeio, estofado, medida, numero, opcao, simNao, veio,
} from './geradoresApoio.ts';

/*
 * Gerador de CADEIRA e BANQUETA (0.2.9): assento de madeira/estofado, encosto reto/curvo/vazado, pernas retas/torneadas/
 * em X e braços. Pernas torneadas e assento estofado são corpos (revolução e malha de estofado congelada); o restante é
 * chapa. As opções refazem o móvel; as alças ajustam encosto, quinas e fofura.
 */

const ASSENTOS: ReadonlyArray<readonly [string, string]> = [['madeira', 'Madeira'], ['estofado', 'Estofado']];
const ENCOSTOS: ReadonlyArray<readonly [string, string]> = [['reto', 'Reto'], ['curvo', 'Curvo'], ['vazado', 'Vazado']];
const PERNAS: ReadonlyArray<readonly [string, string]> = [['retas', 'Retas'], ['torneadas', 'Torneadas'], ['emX', 'Em X']];

function parametros(banqueta: boolean): Parametro[] {
  return [
    medida('L', 'Largura', banqueta ? 380 : 450, 300, banqueta ? 480 : 620),
    medida('A', 'Altura total', banqueta ? 650 : 900, banqueta ? 550 : 760, banqueta ? 800 : 1100),
    medida('P', 'Profundidade', banqueta ? 380 : 460, 300, banqueta ? 480 : 620),
    medida('hA', 'Altura do assento', banqueta ? 650 : 450, 380, banqueta ? 800 : 520),
    opcao('assento', 'Assento', 'madeira', ASSENTOS),
    ...(banqueta ? [] : [opcao('encosto', 'Encosto', 'reto', ENCOSTOS)]),
    opcao('pernas', 'Pernas', 'retas', PERNAS),
    ...(banqueta ? [] : [simNao('bracos', 'Braços', false)]),
    acabamento(),
    veio(),
    numero('fofo', 'Fofura do estofado', 0.55, 0, 1, 0.05),
    ...(banqueta ? [] : [angulo('inclinacaoEncosto', 'Inclinação do encosto', 6, -5, 25), medida('raioQuina', 'Raio das quinas', 20, 0, 80, 5)]),
    calc('ePerna', 'Espessura da perna', 'pernas == "retas" ? 40 : 34'),
    calc('zAssento', 'Base do assento', banqueta ? 'A - 40' : 'hA - 40'),
    calc('zEncosto', 'Base do encosto', banqueta ? 'A' : 'hA'),
    calc('rPerna', 'Raio da perna torneada', 'max(18, ePerna / 2)'),
  ];
}

function pecas(banqueta: boolean): Peca[] {
  const out: Peca[] = [
    bloco('assentoMadeira', 'Assento de madeira', '0', '0', 'zAssento', 'L', 'P', '40', 'acab', {
      quando: 'assento == "madeira"', ...(banqueta ? {} : { contorno: { tipo: 'retangulo', raioCanto: 'raioQuina' } }), veio: 'a',
    }),
    bloco('perna1', 'Perna frontal esquerda', '0', '0', '0', 'ePerna', 'ePerna', 'zAssento', 'acab', { quando: 'pernas == "retas"' }),
    bloco('perna2', 'Perna frontal direita', 'L - ePerna', '0', '0', 'ePerna', 'ePerna', 'zAssento', 'acab', { quando: 'pernas == "retas"' }),
    bloco('perna3', 'Perna traseira esquerda', '0', 'P - ePerna', '0', 'ePerna', 'ePerna', 'zAssento', 'acab', { quando: 'pernas == "retas"' }),
    bloco('perna4', 'Perna traseira direita', 'L - ePerna', 'P - ePerna', '0', 'ePerna', 'ePerna', 'zAssento', 'acab', { quando: 'pernas == "retas"' }),
    bloco('travessaF', 'Travessa frontal', 'ePerna', '0', 'zAssento - 100', 'L - 2 * ePerna', '20', '30', 'acab', { quando: 'pernas == "retas" && assento == "madeira"' }),
    bloco('travessaT', 'Travessa traseira', 'ePerna', 'P - 20', 'zAssento - 100', 'L - 2 * ePerna', '20', '30', 'acab', { quando: 'pernas == "retas" && assento == "madeira"' }),
  ];
  if (!banqueta) {
    out.push(
      bloco('montanteE', 'Montante esquerdo', '0', 'P - 40', 'zEncosto', '40', '40', 'A - hA', 'acab'),
      bloco('montanteD', 'Montante direito', 'L - 40', 'P - 40', 'zEncosto', '40', '40', 'A - hA', 'acab'),
      bloco('encostoReto', 'Encosto reto', '40', 'P - 40', 'hA + 40', 'L - 80', '36', 'A - hA - 80', 'acab', {
        quando: 'encosto == "reto"', inclinacao: '-inclinacaoEncosto', veio: 'a',
      }),
      bloco('encostoVazado', 'Travessa do encosto vazado', '40', 'P - 40', 'A - 80', 'L - 80', '36', '80', 'acab', {
        quando: 'encosto == "vazado"',
      }),
      bloco('encostoCurvo', 'Encosto curvo', '0', 'P - 60', 'hA + 40', 'L', '60', 'A - hA - 80', 'acab', {
        quando: 'encosto == "curvo"',
        contorno: {
          tipo: 'poligono',
          pontos: [
            ['0', '0'], ['L', '0'], ['L', '60'],
            ['L * 0.75', '20'], ['L * 0.5', '32'], ['L * 0.25', '20'], ['0', '60'],
          ],
        },
      }),
      bloco('bracoE', 'Braço esquerdo', '0', '0', 'hA + 160', '40', 'P - 40', '30', 'acab', { quando: 'bracos' }),
      bloco('bracoD', 'Braço direito', 'L - 40', '0', 'hA + 160', '40', 'P - 40', '30', 'acab', { quando: 'bracos' }),
      bloco('apoioBE', 'Apoio do braço esquerdo', '0', '0', 'hA', '40', '40', '160', 'acab', { quando: 'bracos' }),
      bloco('apoioBD', 'Apoio do braço direito', 'L - 40', '0', 'hA', '40', '40', '160', 'acab', { quando: 'bracos' }),
    );
  }
  return out;
}

function corpos(banqueta: boolean): Corpo[] {
  const out: Corpo[] = [
    {
      id: 'saiaAssento', nome: 'Saia do assento', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L - 6', altura: 'P - 6', raioCanto: 'min(20, min(L, P) / 4)' }, comprimento: '30', arredondarArestas: '8' },
      quadro: { origem: ['L / 2', 'P / 2', 'zAssento - 10'] }, material: 'acab',
    },
    estofado('assentoEstofado', 'Almofada do assento', {
      largura: 'L - 10', profundidade: 'P - 10', altura: '55', fofo: 'fofo', costura: 'true',
    }, { larguraM: 0.45, profundidadeM: 0.46, alturaM: 0.055, fofo: 0.6, costura: true }, {
      material: 'acab', quando: 'assento == "estofado"',
      quadro: { origem: ['5', '5', 'zAssento'] },
    }),
  ];
  if (!banqueta) {
    out.push(estofado('encostoEstofado', 'Almofada do encosto', {
      largura: 'L - 90', profundidade: '70', altura: 'min(380, A - hA - 120)', fofo: 'fofo', costura: 'true',
    }, { larguraM: 0.36, profundidadeM: 0.07, alturaM: 0.35, fofo: 0.7, costura: true }, {
      material: 'acab', quando: 'assento == "estofado" && encosto != "vazado"',
      quadro: { origem: ['45', 'P - 100', 'hA + 60'], rotacao: ['-inclinacaoEncosto', '0', '0'] },
    }));
  }
  // Pernas torneadas (cadeira e banqueta): uma revolução com perfil de torneado clássico em cada canto.
  const perfilTorneado: Perfil = {
    tipo: 'poligono',
    pontos: [
      ['1', '0'], ['rPerna', '0'], ['rPerna', '60'], ['rPerna * 0.62', '110'], ['rPerna', '160'],
      ['rPerna', 'zAssento - 40'], ['rPerna * 0.8', 'zAssento - 20'], ['rPerna', 'zAssento'], ['1', 'zAssento'],
    ],
  };
  for (const [id, nome, x, y] of [
    ['pernaT1', 'Perna torneada frontal esquerda', 'rPerna', 'rPerna'],
    ['pernaT2', 'Perna torneada frontal direita', 'L - rPerna', 'rPerna'],
    ['pernaT3', 'Perna torneada traseira esquerda', 'rPerna', 'P - rPerna'],
    ['pernaT4', 'Perna torneada traseira direita', 'L - rPerna', 'P - rPerna'],
  ] as const) {
    out.push({
      id, nome, papel: 'corpo', forma: { tipo: 'revolucao', perfil: perfilTorneado, angulo: '360', segmentos: '24' },
      quadro: { origem: [x, y, '0'] }, material: 'acab', quando: 'pernas == "torneadas"',
    });
  }
  // Pernas em X: duas lâminas diagonais cruzadas de cada lado (vista lateral em X), do piso ao assento.
  const diagonal = 'sqrt(P * P + zAssento * zAssento)';
  for (const [id, nome, x, y, rz] of [
    ['pernaXFE1', 'Perna em X esquerda (frente ao fundo)', 'ePerna / 2', '0', '-atan2(P, zAssento)'],
    ['pernaXFE2', 'Perna em X esquerda (fundo à frente)', 'ePerna / 2', 'P', 'atan2(P, zAssento)'],
    ['pernaXFD1', 'Perna em X direita (frente ao fundo)', 'L - ePerna / 2', '0', '-atan2(P, zAssento)'],
    ['pernaXFD2', 'Perna em X direita (fundo à frente)', 'L - ePerna / 2', 'P', 'atan2(P, zAssento)'],
  ] as const) {
    out.push({
      id, nome, papel: 'corpo',
      forma: {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: 'ePerna', altura: '26', raioCanto: '6' },
        comprimento: diagonal,
        arredondarArestas: '4',
      },
      quadro: { origem: [x, y, '0'], rotacao: [rz, '0', '0'] },
      material: 'acab', quando: 'pernas == "emX"',
    });
  }
  return out;
}

function alcas(banqueta: boolean): Familia['alcas'] {
  if (banqueta) return [alca('alcaFofoBanqueta', 'fofo', ['L / 2', 'P / 2', 'A + 20'], 'z', 0.5, { passo: 0.05 })];
  return [
    alca('alcaEncostoCadeira', 'inclinacaoEncosto', ['L / 2', 'P - 20', 'A - 10'], 'y', 180, { passo: 1 }),
    alca('alcaQuinaCadeira', 'raioQuina', ['L', '0', 'zAssento'], 'x', 1000, { sentido: -1, passo: 5 }),
    alca('alcaFofo', 'fofo', ['L / 2', 'P / 2', 'zAssento + 60'], 'z', 0.5, { passo: 0.05 }),
  ];
}

function gerar(banqueta: boolean): Familia {
  return nova({
    id: banqueta ? 'fam_gerador_banqueta' : 'fam_gerador_cadeira',
    nome: banqueta ? 'Banqueta (gerador)' : 'Cadeira (gerador)',
    categoria: 'mobiliario',
    descricao: banqueta
      ? 'Banqueta paramétrica com assento de madeira ou estofado e pernas retas, torneadas ou em X. As opções refazem a forma; o estofado fica congelado e pode ser refeito.'
      : 'Cadeira paramétrica com assento de madeira/estofado, encosto reto/curvo/vazado, pernas retas/torneadas/em X e braços opcionais. O encosto inclina e o estofado é gerado e congelado (refaça pelo painel do corpo).',
    parametros: parametros(banqueta),
    pecas: pecas(banqueta).map((p) => comVeio(p)),
    corpos: corpos(banqueta),
    alcas: alcas(banqueta),
    ferragens: [{ id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' }, { id: 'pe', nome: 'Pé regulável', quantidade: '4' }],
    tipos: banqueta
      ? [
        { id: 'banqueta_balcao', nome: 'Banqueta de balcão (650)', valores: { A: 650, hA: 650 } },
        { id: 'banqueta_alta', nome: 'Banqueta de bancada alta (750)', valores: { A: 750, hA: 750 } },
        { id: 'banqueta_estofada', nome: 'Banqueta estofada (650)', valores: { A: 650, hA: 650, assento: 'estofado' } },
        { id: 'banqueta_torneada', nome: 'Banqueta de pernas torneadas', valores: { A: 650, hA: 650, pernas: 'torneadas' } },
      ]
      : [
        { id: 'cadeira_jantar', nome: 'Cadeira de jantar (450 × 460)', valores: { L: 450, P: 460, A: 900, hA: 450 } },
        { id: 'cadeira_estofada', nome: 'Cadeira estofada', valores: { L: 460, P: 470, A: 920, assento: 'estofado' } },
        { id: 'cadeira_curva', nome: 'Cadeira de encosto curvo', valores: { L: 460, P: 480, A: 920, encosto: 'curvo' } },
        { id: 'cadeira_torneada', nome: 'Cadeira de pernas torneadas', valores: { pernas: 'torneadas' } },
        { id: 'cadeira_bracos', nome: 'Cadeira com braços', valores: { L: 580, P: 540, A: 900, bracos: true } },
      ],
    tipoPadrao: banqueta ? 'banqueta_balcao' : 'cadeira_jantar',
  });
}

export const FAMILIA_GERADOR_CADEIRA: Familia = gerar(false);
export const FAMILIA_GERADOR_BANQUETA: Familia = gerar(true);
export const GERADORES_CADEIRA: Familia[] = [FAMILIA_GERADOR_CADEIRA, FAMILIA_GERADOR_BANQUETA];
