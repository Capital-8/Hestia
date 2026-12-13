import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { bloco, nova } from './novosApoio.ts';
import { caixa, cilindro } from './geradoresFormas.ts';
import {
  acabamento, alca, OPCOES_ESTRUTURA, angulo, calc, comVeio, estofado, MADEIRA, TECIDO, medida, numero, opcao, simNao, veio,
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
    acabamento('acab', 'Estofado (tecido ou couro)', TECIDO),
    opcao('acabPes', 'Material da estrutura (pernas)', MADEIRA, OPCOES_ESTRUTURA),
    veio(),
    numero('fofo', 'Fofura do estofado', 0.55, 0, 1, 0.05),
    ...(banqueta ? [] : [angulo('inclinacaoEncosto', 'Inclinação do encosto', 6, -5, 25), medida('raioQuina', 'Raio das quinas', 20, 0, 80, 5), medida('curvaEncosto', 'Curva do encosto', 70, 0, 160, 5)]),
    calc('ePerna', 'Espessura da perna', 'pernas == "torneadas" ? 34 : 40'),
    calc('zAssento', 'Base do assento', banqueta ? 'A - 40' : 'hA - 40'),
    calc('zEncosto', 'Base do encosto', banqueta ? 'A' : 'hA'),
    calc('rPerna', 'Raio da perna torneada', 'max(18, ePerna / 2)'),
    ...(banqueta ? [] : [calc('hEnc', 'Altura útil do encosto', 'A - hA - 40')]),
  ];
}

function pecas(banqueta: boolean): Peca[] {
  const E = 'acabPes';
  const out: Peca[] = [
    bloco('assentoMadeira', 'Assento de madeira', '0', '0', 'zAssento', 'L', 'P', '40', E, {
      quando: 'assento == "madeira"', ...(banqueta ? {} : { contorno: { tipo: 'retangulo', raioCanto: 'raioQuina' } }), veio: 'a',
    }),
    bloco('perna1', 'Perna frontal esquerda', '0', '0', '0', 'ePerna', 'ePerna', 'zAssento', E, { quando: 'pernas == "retas"' }),
    bloco('perna2', 'Perna frontal direita', 'L - ePerna', '0', '0', 'ePerna', 'ePerna', 'zAssento', E, { quando: 'pernas == "retas"' }),
    bloco('perna3', 'Perna traseira esquerda', '0', 'P - ePerna', '0', 'ePerna', 'ePerna', 'zAssento', E, { quando: 'pernas == "retas"' }),
    bloco('perna4', 'Perna traseira direita', 'L - ePerna', 'P - ePerna', '0', 'ePerna', 'ePerna', 'zAssento', E, { quando: 'pernas == "retas"' }),
    bloco('travessaF', 'Travessa frontal', 'ePerna', '0', 'zAssento - 100', 'L - 2 * ePerna', '20', '30', E, { quando: 'pernas == "retas"' }),
    bloco('travessaT', 'Travessa traseira', 'ePerna', 'P - 20', 'zAssento - 100', 'L - 2 * ePerna', '20', '30', E, { quando: 'pernas == "retas"' }),
    bloco('travessaLE', 'Travessa lateral esquerda', '0', 'ePerna', 'zAssento - 100', '20', 'P - 2 * ePerna', '30', E, { quando: 'pernas == "retas"' }),
    bloco('travessaLD', 'Travessa lateral direita', 'L - 20', 'ePerna', 'zAssento - 100', '20', 'P - 2 * ePerna', '30', E, { quando: 'pernas == "retas"' }),
    // Pernas em X: trilho sob o assento e sapata no piso de cada lado, onde as duas barras terminam (junção limpa).
    bloco('trilhoE', 'Trilho esquerdo sob o assento', '0', '0', 'zAssento - 45', 'ePerna', 'P', '45', E, { quando: 'pernas == "emX"' }),
    bloco('trilhoD', 'Trilho direito sob o assento', 'L - ePerna', '0', 'zAssento - 45', 'ePerna', 'P', '45', E, { quando: 'pernas == "emX"' }),
    bloco('sapataE', 'Sapata esquerda no piso', '0', '0', '0', 'ePerna', 'P', '20', E, { quando: 'pernas == "emX"' }),
    bloco('sapataD', 'Sapata direita no piso', 'L - ePerna', '0', '0', 'ePerna', 'P', '20', E, { quando: 'pernas == "emX"' }),
  ];
  if (!banqueta) {
    out.push(
      bloco('montanteE', 'Montante esquerdo', '0', 'P - 40', 'zEncosto', '40', '40', 'A - hA', E, { quando: 'pernas == "retas" || encosto != "curvo"', inclinacao: '-inclinacaoEncosto' }),
      bloco('montanteD', 'Montante direito', 'L - 40', 'P - 40', 'zEncosto', '40', '40', 'A - hA', E, { quando: 'pernas == "retas" || encosto != "curvo"', inclinacao: '-inclinacaoEncosto' }),
      bloco('encostoReto', 'Encosto reto', '40', 'P - 40', 'hA + 40', 'L - 80', '30', 'hEnc - 40', E, {
        quando: 'encosto == "reto"', inclinacao: '-inclinacaoEncosto', veio: 'a',
      }),
      bloco('encostoVazado', 'Travessa do encosto vazado', '40', 'P - 40', 'A - 90', 'L - 80', '30', '70', E, {
        quando: 'encosto == "vazado"', inclinacao: '-inclinacaoEncosto',
      }),
      bloco('encostoVazado2', 'Travessa do meio do encosto vazado', '40', 'P - 40', 'A - 190', 'L - 80', '30', '60', E, {
        quando: 'encosto == "vazado"', inclinacao: '-inclinacaoEncosto',
      }),
      bloco('bracoE', 'Braço esquerdo', '0', '0', 'hA + 160', 'ePerna', 'P', '30', E, { quando: 'bracos' }),
      bloco('bracoD', 'Braço direito', 'L - ePerna', '0', 'hA + 160', 'ePerna', 'P', '30', E, { quando: 'bracos' }),
      bloco('apoioBE', 'Apoio do braço esquerdo', '0', '0', 'hA', 'ePerna', 'ePerna', '160', E, { quando: 'bracos' }),
      bloco('apoioBD', 'Apoio do braço direito', 'L - ePerna', '0', 'hA', 'ePerna', 'ePerna', '160', E, { quando: 'bracos' }),
    );
  }
  return out;
}

function corpos(banqueta: boolean): Corpo[] {
  const ponteiras: Corpo[] = [
    ['1', 'ePerna / 2', 'ePerna / 2'], ['2', 'L - ePerna / 2', 'ePerna / 2'], ['3', 'ePerna / 2', 'P - ePerna / 2'], ['4', 'L - ePerna / 2', 'P - ePerna / 2'],
  ].map(([n, x, y]) => cilindro(`ponteira${n}`, `Ponteira da perna ${n}`, x!, y!, '0', 'ePerna * 0.92', '8', '3', 'acabPes', { quando: 'pernas == "retas"' }));
  const out: Corpo[] = [
    ...ponteiras,
    // Moldura sob o assento estofado (de madeira) e travessas; a almofada fica por cima.
    caixa('saiaAssento', 'Moldura do assento', 'L / 2', 'P / 2', 'zAssento - 10', 'L', 'P', '50', 'min(20, min(L, P) / 4)', '6', 'acabPes', { quando: 'assento == "estofado"' }),
    estofado('assentoEstofado', 'Almofada do assento', {
      largura: 'L - 20', profundidade: 'P - 20', altura: '65', fofo: 'fofo', costura: 'true', quadrado: '0.85',
    }, { larguraM: 0.43, profundidadeM: 0.44, alturaM: 0.065, fofo: 0.35, costura: true, quadrado: 0.85 }, {
      material: 'acab', quando: 'assento == "estofado"',
      quadro: { origem: ['10', '10', 'zAssento + 35'] },
    }),
  ];
  if (!banqueta) {
    // Almofada do encosto: deitada na malha e posta em pé, encostada na peça do encosto reto.
    out.push(estofado('encostoEstofado', 'Almofada do encosto', {
      largura: 'L - 100', profundidade: 'hEnc - 60', altura: '50', fofo: 'fofo', costura: 'true', quadrado: '0.85',
    }, { larguraM: 0.35, profundidadeM: 0.35, alturaM: 0.05, fofo: 0.35, costura: true, quadrado: 0.85 }, {
      material: 'acab', quando: 'assento == "estofado" && encosto == "reto"',
      quadro: { origem: ['50', 'P - 40 - 8 - 0.5 * 0', 'hA + 60'], rotacao: ['90 - inclinacaoEncosto', '0', '0'] },
    }));
    // Encosto curvo de verdade: varredura de um retângulo (altura do encosto × 26 mm) numa trajetória em arco.
    out.push({
      id: 'encostoCurvoCorpo', nome: 'Encosto curvo', papel: 'corpo',
      forma: {
        tipo: 'varredura',
        perfil: { tipo: 'retangulo', largura: '26', altura: 'hEnc - 20', raioCanto: '6' },
        caminho: {
          pontos: [['30', '-curvaEncosto', '(hEnc - 20) / 2'], ['L / 2', '0', '(hEnc - 20) / 2'], ['L - 30', '-curvaEncosto', '(hEnc - 20) / 2']],
          raios: ['L * 0.9'], segmentosPorCurva: '16',
        },
      },
      quadro: { origem: ['0', 'P - 20', 'hA + 40'], rotacao: ['-inclinacaoEncosto', '0', '0'] },
      material: 'acabPes', quando: 'encosto == "curvo"',
    });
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
      quadro: { origem: [x, y, '0'] }, material: 'acabPes', quando: 'pernas == "torneadas"',
    });
  }
  // Pernas em X: em cada lado, duas barras que se cruzam no meio (com parafuso) e terminam dentro do trilho (em cima) e da
  // sapata (no piso), sem atravessar nem deixar vão.
  const m = '45';
  const dz = '(zAssento - 32)';
  const comp = `sqrt((P - 2 * ${m}) * (P - 2 * ${m}) + ${dz} * ${dz})`;
  const ang = `atan2(P - 2 * ${m}, ${dz})`;
  for (const [id, nome, x, y, rz] of [
    ['pernaXE1', 'Barra em X esquerda (frente ao fundo)', 'ePerna / 2', m, `-${ang}`],
    ['pernaXE2', 'Barra em X esquerda (fundo à frente)', 'ePerna / 2', `P - ${m}`, ang],
    ['pernaXD1', 'Barra em X direita (frente ao fundo)', 'L - ePerna / 2', m, `-${ang}`],
    ['pernaXD2', 'Barra em X direita (fundo à frente)', 'L - ePerna / 2', `P - ${m}`, ang],
  ] as const) {
    out.push({
      id, nome, papel: 'corpo',
      forma: {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: 'ePerna', altura: '26', raioCanto: '2' },
        comprimento: comp,
      },
      quadro: { origem: [x, y, '10'], rotacao: [rz, '0', '0'] },
      material: 'acabPes', quando: 'pernas == "emX"',
    });
  }
  for (const [id, nome, x] of [['pivoE', 'Parafuso do X esquerdo', '-4'], ['pivoD', 'Parafuso do X direito', 'L - ePerna - 4']] as const) {
    out.push({
      id, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '30', segmentos: '20' }, comprimento: 'ePerna + 8', arredondarArestas: '3' },
      quadro: { origem: [x, 'P / 2', '(10 + zAssento - 22) / 2'], rotacao: ['0', '90', '0'] },
      material: 'acabPes', quando: 'pernas == "emX"',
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
