import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { MalhaControle } from '../malhaEditavel.ts';
import { COLCHA_EXTRA_TOPO_DOBRA_MM, COLCHA_EXTRA_TOPO_MM, COLCHA_MARGEM_MM, simularColcha, simularTravesseiro } from '../estofadoSimulacao.ts';
import { bloco, nova, placaY } from './novosApoio.ts';
import { botao, caixa, cilindro, pernaConica, pernaQuadrada, placaInclinada } from './geradoresFormas.ts';
import { ALGODAO, CAMURCA, CHENILLE, acabamento, alca, comCorposNo3d, OPCOES_ESTRUTURA, angulo, calc, comVeio, estofado, MADEIRA, medida, METAL, numero, opcao, simNao, veio } from './geradoresApoio.ts';

const COURO_METAL = METAL;

/*
 * Geradores de CAMA, COLCHÃO e TRAVESSEIRO/ALMOFADA (0.2.9). A cama tem cabeceira estofada/madeira/capitonê, baú, pés e
 * colchão; o colchão e o travesseiro têm espessura, borda arredondada, costura e "fofo" (malha de estofado congelada).
 * As alças na tela ajustam a inclinação da cabeceira, as quinas e a fofura.
 */

const CABECEIRAS: ReadonlyArray<readonly [string, string]> = [['estofada', 'Estofada'], ['madeira', 'Madeira'], ['capitone', 'Capitonê']];
const PES_CAMA: ReadonlyArray<readonly [string, string]> = [['palito', 'Palito'], ['quadrado', 'Quadrado'], ['embutido', 'Embutido']];
const COSTURAS: ReadonlyArray<readonly [string, string]> = [['nenhuma', 'Nenhuma'], ['pesponto', 'Pesponto'], ['vivo', 'Vivo']];

export const MALHA_TRAVESSEIRO = simularTravesseiro({
  larguraM: 0.65, profundidadeM: 0.4, alturaM: 0.13, espessuraBordaM: 0.04, pressaoM: 0.09,
  vincos: 1, semente: 1, limiteTriangulos: 3000,
});
const MALHA_COLCHA = simularColcha({
  larguraM: 1.38, profundidadeM: 1.88, alturaColchaoM: 0.25, quedaM: 0.3,
  dobraCabeca: false, semente: 0, limiteTriangulos: 4000,
});
export const MALHA_COLCHA_DOBRADA = simularColcha({
  larguraM: 1.38, profundidadeM: 1.88, alturaColchaoM: 0.25, quedaM: 0.3,
  dobraCabeca: true, semente: 5, limiteTriangulos: 4000,
});

/** Corpo de malha editável congelada (gerador de travesseiro/colcha): medidas podem ser fórmulas; vértices normalizados. */
export function corpoSimulado(
  id: string,
  nome: string,
  medidas: { largura: string; profundidade: string; altura: string },
  malha: MalhaControle,
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma'>> = {},
): Corpo {
  return {
    id,
    nome,
    papel: 'estofado',
    quadro: { origem: ['0', '0', '0'] },
    forma: {
      tipo: 'malhaEditavel',
      largura: medidas.largura,
      profundidade: medidas.profundidade,
      altura: medidas.altura,
      vertices: malha.vertices,
      faces: malha.faces,
    },
    material: 'mat_estofado',
    ...extra,
  };
}


function parametrosCama(): Parametro[] {
  return [
    medida('L', 'Largura', 1380, 880, 2000),
    medida('A', 'Altura da cabeceira', 1000, 800, 1300),
    medida('P', 'Comprimento', 1940, 1900, 2150),
    medida('hp', 'Altura dos pés', 120, 60, 200),
    medida('hBase', 'Altura da base', 200, 100, 320),
    medida('hColchao', 'Altura do colchão', 250, 150, 350),
    opcao('cabeceira', 'Cabeceira', 'estofada', CABECEIRAS),
    opcao('pes', 'Pés', 'palito', PES_CAMA),
    simNao('bau', 'Baú sob a base', false),
    simNao('travesseiros', 'Travesseiros', true),
    simNao('colcha', 'Colcha sobre a cama', false),
    simNao('dobraColcha', 'Dobra da colcha na cabeceira', true),
    acabamento('acabColcha', 'Colcha', CAMURCA),
    acabamento('acab', 'Cabeceira e base (estofado)', CHENILLE),
    acabamento('acabColchao', 'Colchão', ALGODAO),
    simNao('lencol', 'Lençol sobre o colchão', true),
    medida('caimento', 'Altura do caimento do lençol', 300, 100, 600, 10),
    simNao('dobraLencol', 'Dobra do lençol perto da cabeceira', true),
    acabamento('acabLencol', 'Lençol', ALGODAO),
    acabamento('acabManta', 'Edredom / manta', CAMURCA),
    simNao('almofadasDeco', 'Almofadas decorativas', true),
    acabamento('acabTrav', 'Travesseiros', ALGODAO),
    acabamento('acabAlmofada', 'Almofadas decorativas (tecido)', CAMURCA),
    opcao('acabPes', 'Material dos pés e da cabeceira de madeira', MADEIRA, OPCOES_ESTRUTURA),
    veio('veio', 'Direção do veio', 'b'),
    numero('fofo', 'Fofura do estofado', 0.35, 0, 1, 0.05),
    angulo('inclinacaoCabeceira', 'Inclinação da cabeceira', 5, -5, 20),
    medida('raioQuina', 'Raio das quinas', 30, 0, 120, 5),
    calc('ePe', 'Espessura do pé', 'pes == "palito" ? 40 : 60'),
    calc('recuoPe', 'Recuo dos pés', 'pes == "embutido" ? 80 : 40'),
    calc('espCab', 'Espessura da cabeceira', 'cabeceira == "madeira" ? 60 : 100'),
    calc('pColchao', 'Profundidade útil (frente da cabeceira na altura da base)', 'P - (A - hp) * tan(inclinacaoCabeceira) - espCab / cos(inclinacaoCabeceira)'),
    calc('zColchao', 'Topo da base', 'hp + hBase'),
    calc('pMat', 'Profundidade do colchão (rente à cabeceira)', 'P - (A - zColchao) * tan(inclinacaoCabeceira) - espCab / cos(inclinacaoCabeceira)'),
    calc('zTopC', 'Topo do colchão', 'zColchao + hColchao'),
    calc('caimE', 'Caimento efetivo do lençol', 'min(caimento, zTopC - 15)'),
    calc('zApoio', 'Cota onde os travesseiros apoiam', 'lencol ? (dobraLencol ? zTopC + 6 : zTopC - 7) : zTopC - 12'),
    calc('nTrav', 'Número de travesseiros', 'L > 1100 ? 2 : 1'),
    calc('wTrav', 'Largura do travesseiro', 'min(650, (L - 120 - 30 * (nTrav - 1)) / nTrav)'),
  ];
}

function pecasCama(): Peca[] {
  return [
    bloco('baseEstr', 'Base da cama (estrutura)', '0', '0', 'hp', 'L', 'pColchao', 'hBase', 'acab', { papel: 'base', veio: 'a' }),
    bloco('pe1Estr', 'Pé frontal esquerdo', 'recuoPe', 'recuoPe', '0', 'ePe', 'ePe', 'hp', 'acabPes'),
    bloco('pe2Estr', 'Pé frontal direito', 'L - recuoPe - ePe', 'recuoPe', '0', 'ePe', 'ePe', 'hp', 'acabPes'),
    bloco('pe3Estr', 'Pé traseiro esquerdo', 'recuoPe', 'pColchao - recuoPe - ePe', '0', 'ePe', 'ePe', 'hp', 'acabPes'),
    bloco('pe4Estr', 'Pé traseiro direito', 'L - recuoPe - ePe', 'pColchao - recuoPe - ePe', '0', 'ePe', 'ePe', 'hp', 'acabPes'),
    placaY('cabeceiraMadeira', 'Cabeceira de madeira', 'painel', '0', 'P - 60', '0', 'L', 'A', '60', 'acabPes', { quando: 'cabeceira == "madeira"', veio: 'b' }),
    placaY('cabeceiraPainel', 'Painel da cabeceira estofada', 'painel', '0', 'P - espCab', '0', 'L', 'A', 'espCab', 'acab', { quando: 'cabeceira != "madeira"' }),
  ];
}


/**
 * Colchão como o real: caixa de lados retos e quinas arredondadas (tecido), camada de topo estofada (pillow top) e dois
 * vivos (cordões) nítidos em volta, um na borda de cima e outro na de baixo. `idEst` é o corpo de estofado (refazível).
 */
/** Corpo de malha com pontas rígidas no esticamento: o pano mantém quinas, saliências e dobras do tamanho real ao mudar L/P/A. */
function comPontasRigidas(corpo: Corpo, ancoras: { xMin: number; xMax: number; yMin: number; yMax: number; zMin: number; zMax: number }): Corpo {
  if (corpo.forma.tipo === 'malha') corpo.forma.ancoras = ancoras;
  return corpo;
}

function partesColchao(
  idEst: string, nome: string, x0: string, y0: string, z0: string, w: string, d: string, h: string, rc: string, costura: string,
  iniciais: { larguraM: number; profundidadeM: number; alturaM: number },
  extra: { quando?: string; mat?: string } = {},
): Corpo[] {
  const hTop = 'min(60, (' + h + ') * 0.3)';
  const hBox = `(${h}) - ${hTop}`;
  const q = extra.quando === undefined ? {} : { quando: extra.quando };
  const mat = extra.mat ?? 'acab';
  const vivo = (id: string, nomeV: string, z: string): Corpo => ({
    id, nome: nomeV, papel: 'corpo',
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: `(${w}) + 9`, altura: `(${d}) + 9`, espessura: '10', raioCanto: `(${rc}) + 4.5` },
      comprimento: '12', arredondarArestas: '4.9',
    },
    quadro: { origem: [`(${x0}) + (${w}) / 2`, `(${y0}) + (${d}) / 2`, z] }, material: mat,
    quando: extra.quando === undefined ? `${costura}` : `(${extra.quando}) && ${costura}`,
  });
  return [
    caixa(`${idEst}Caixa`, `${nome} (lados)`, `(${x0}) + (${w}) / 2`, `(${y0}) + (${d}) / 2`, z0, w, d, hBox, rc, '3', mat, q),
    vivo(`${idEst}VivoBaixo`, 'Vivo da borda de baixo', `(${z0}) + 5`),
    vivo(`${idEst}VivoTopo`, 'Vivo da borda de cima', `(${z0}) + ${hBox} - 6.5`),
    estofado(idEst, nome, {
      largura: w, profundidade: d, altura: hTop, fofo: 'fofo', costura: 'false', quadrado: '0.97',
    }, { ...iniciais, alturaM: 0.06, fofo: 0.35, costura: false, quadrado: 0.97 }, {
      material: mat, quadro: { origem: [x0, y0, `(${z0}) + ${hBox}`] }, ...q,
    }),
  ];
}

function corposCama(): Corpo[] {
  const out: Corpo[] = [
    caixa('base', 'Base da cama', 'L / 2', 'pColchao / 2', 'hp', 'L', 'pColchao', 'hBase', 'raioQuina', '12', 'acab'),
    caixa('bauFrente', 'Frente do baú', 'L / 2', '-2', 'hp + 30', 'L - 120', '8', 'hBase - 60', '14', '3', 'acab', { quando: 'bau' }),
    caixa('bauPuxador', 'Puxador do baú', 'L / 2', '-12', 'hp + hBase / 2 - 10', '240', '14', '20', '8', '5', COURO_METAL, { quando: 'bau' }),
    // Cabeceira estofada (ou capitonê): placa inclinada, chegando ao piso.
    placaInclinada('cabeceiraEstofada', 'Cabeceira estofada', 'L / 2', 'P', '0', 'L', 'A', 'espCab', 'inclinacaoCabeceira', 'raioQuina', '30', 'acab', { quando: 'cabeceira != "madeira"' }),
    placaInclinada('cabeceiraMadeiraCorpo', 'Cabeceira de madeira', 'L / 2', 'P', '0', 'L', 'A', '60', 'inclinacaoCabeceira', '12', '6', 'acabPes', { quando: 'cabeceira == "madeira"' }),
    // Colchão (estofado congelado) e travesseiros.
    ...partesColchao('colchao', 'Colchão', '10', '0', 'zColchao', 'L - 20', 'pMat', 'hColchao', '40', '1 > 0', { larguraM: 1.36, profundidadeM: 1.88, alturaM: 0.25 }, { mat: 'acabColchao' }),
    // Lençol: pano caído sobre o colchão (topo, quina com raio pequeno, queda com dobras até `caimento`).
    comPontasRigidas(estofado('lencol', 'Lençol', {
      // Contorno do pano a 2 mm da borda do colchão, mais 20 de raio da quina e 45 de folga das dobras (nada entra no colchão).
      largura: 'L - 20 + 2 * (2 + 20 + 45)', profundidade: 'pMat - 14 + 2 * (20 + 45)', altura: 'caimE + 16', fofo: 'fofo', pano: '1', panoRaio: '42',
    }, { larguraM: 1.494, profundidadeM: 1.896, alturaM: 0.316, fofo: 0.35, pano: true, panoRaioM: 0.042 }, {
      material: 'acabLencol', quando: 'lencol',
      quadro: { origem: ['10 - 67', '-67', 'zTopC + 6 - (caimE + 16)'] },
    }), { xMin: 0.074, xMax: 0.926, yMin: 0.058, yMax: 0.942, zMin: 0, zMax: 0.84 }),
    // Dobra do lençol (virada para baixo perto da cabeceira): faixa arredondada sobre o pano.
    caixa('lencolDobra', 'Edredom (dobra sobre o lençol)', 'L / 2', 'pMat - 30 - 130', 'zTopC + 1', 'L - 20 - 40', '260', '16', '8', '7', 'acabManta', { quando: 'lencol && dobraLencol' }),
    // Travesseiros: inclinados, com a borda de baixo afundada no colchão e o alto encostado na cabeceira, dentro da largura.
    corpoSimulado('travesseiro', 'Travesseiro', { largura: 'wTrav', profundidade: '400', altura: '130' }, MALHA_TRAVESSEIRO, {
      material: 'acabTrav', quando: 'travesseiros', repetir: 'nTrav',
      quadro: {
        origem: [
          'L / 2 + (i - (nTrav + 1) / 2) * (wTrav + 30) - wTrav / 2',
          'P - (A - (zApoio - 22 + 400 * sin(62) + 65 * cos(62))) * tan(inclinacaoCabeceira) - espCab / cos(inclinacaoCabeceira) - 400 * cos(62) + 65 * sin(62) - 90',
          'zApoio',
        ],
        rotacao: ['62', '0', '0'],
      },
    }),
    // Colcha sobre o colchão: malha congelada do gerador (lisa ou com a dobra da cabeceira).
    corpoSimulado('colchaLisa', 'Colcha sobre o colchão', {
      largura: `(L - 20) + ${2 * COLCHA_MARGEM_MM}`,
      profundidade: `pMat + ${2 * COLCHA_MARGEM_MM}`,
      altura: `hColchao + ${COLCHA_EXTRA_TOPO_MM}`,
    }, MALHA_COLCHA, {
      material: 'acabColcha', quando: 'colcha && !dobraColcha',
      quadro: {
        origem: [`10 - ${COLCHA_MARGEM_MM}`, `-${COLCHA_MARGEM_MM}`, 'zColchao + (lencol ? 6 : 0)'],
      },
    }),
    corpoSimulado('colchaDobrada', 'Colcha dobrada sobre o colchão', {
      largura: `(L - 20) + ${2 * COLCHA_MARGEM_MM}`,
      profundidade: `pMat + ${2 * COLCHA_MARGEM_MM}`,
      altura: `hColchao + ${COLCHA_EXTRA_TOPO_DOBRA_MM}`,
    }, MALHA_COLCHA_DOBRADA, {
      material: 'acabColcha', quando: 'colcha && dobraColcha',
      quadro: {
        origem: [`10 - ${COLCHA_MARGEM_MM}`, `-${COLCHA_MARGEM_MM}`, 'zColchao + (lencol ? 6 : 0)'],
      },
    }),
    // Duas almofadas decorativas apoiadas sobre o edredom, na frente dos travesseiros, de outro tecido.
    estofado('almofadaDeco', 'Almofada decorativa', {
      largura: '400', profundidade: '300', altura: '110', fofo: '0.9', costura: 'true', travesseiro: '1',
    }, { larguraM: 0.4, profundidadeM: 0.3, alturaM: 0.11, fofo: 0.9, costura: true, travesseiro: true }, {
      material: 'acabAlmofada', quando: 'almofadasDeco && lencol && dobraLencol', repetir: '2',
      quadro: { origem: ['L / 2 + (i - 1.5) * 380 - 200', 'pMat - 560', 'zTopC + 12'], rotacao: ['14', '0', '0'] },
    }),
  ];
  // Pés.
  for (const [n, x, y] of [['1', 'recuoPe + ePe / 2', 'recuoPe + ePe / 2'], ['2', 'L - recuoPe - ePe / 2', 'recuoPe + ePe / 2'], ['3', 'recuoPe + ePe / 2', 'pColchao - recuoPe - ePe / 2'], ['4', 'L - recuoPe - ePe / 2', 'pColchao - recuoPe - ePe / 2']] as const) {
    out.push(
      pernaConica(`peP${n}`, `Pé palito ${n}`, x, y, '0', 'ePe', '26', 'hp + 10', 'acabPes', { quando: 'pes == "palito"' }),
      pernaQuadrada(`peQ${n}`, `Pé quadrado ${n}`, x, y, '0', 'ePe', '44', 'hp + 10', 'acabPes', { quando: 'pes == "quadrado"' }),
      cilindro(`peE${n}`, `Pé embutido ${n}`, x, y, '0', 'ePe', 'hp + 10', '6', 'acabPes', { quando: 'pes == "embutido"' }),
    );
  }
  // Capitonê: botões em losango na face da cabeceira (4 por fileira, 3 fileiras).
  const fil = [['A', 0.92, 0], ['B', 0.85, 1], ['C', 0.78, 0]] as const;
  for (const [id, f, desloca] of fil) {
    const v = `(A * ${f} / cos(inclinacaoCabeceira))`;
    out.push(botao(`botaoCab${id}`, `Botões do capitonê (fileira ${id})`,
      `L / 2 + (i - 2.5${desloca === 1 ? ' + 0.5' : ''}) * L / 5`,
      `P - ${v} * sin(inclinacaoCabeceira) - espCab * cos(inclinacaoCabeceira)`,
      `${v} * cos(inclinacaoCabeceira) + espCab * sin(inclinacaoCabeceira)`,
      '38', 'inclinacaoCabeceira', 'acab', { quando: 'cabeceira == "capitone"', repetir: '4' }));
  }
  return out;
}

export const FAMILIA_GERADOR_CAMA: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_cama',
  nome: 'Cama',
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
}));

function parametrosColchao(): Parametro[] {
  return [
    medida('L', 'Largura', 1380, 880, 2000),
    medida('P', 'Comprimento', 1880, 1800, 2100),
    medida('A', 'Espessura', 250, 120, 400),
    simNao('bordaArredondada', 'Borda arredondada', true),
    opcao('costura', 'Costura', 'vivo', COSTURAS),
    acabamento('acab', 'Tecido', ALGODAO),
    numero('fofo', 'Fofura', 0.35, 0, 1, 0.05),
    simNao('travesseiros', 'Travesseiros', false),
    simNao('colcha', 'Colcha sobre o colchão', false),
    simNao('dobraColcha', 'Dobra da colcha na cabeceira', true),
    acabamento('acabTrav', 'Travesseiros', ALGODAO),
    acabamento('acabColcha', 'Colcha', CAMURCA),
    calc('raioBorda', 'Raio da borda', 'bordaArredondada ? min(80, A / 2) : 0'),
    calc('nTrav', 'Número de travesseiros', 'L > 1100 ? 2 : 1'),
    calc('wTrav', 'Largura do travesseiro', 'min(650, (L - 120 - 30 * (nTrav - 1)) / nTrav)'),
    calc('dTrav', 'Profundidade do travesseiro', 'min(400, P * 0.25)'),
  ];
}

export const FAMILIA_GERADOR_COLCHAO: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_colchao',
  nome: 'Colchão',
  categoria: 'mobiliario',
  descricao: 'Colchão paramétrico com espessura, borda arredondada, costura/pesponto e fofura. A malha é gerada e congelada; o botão "Refazer estofado" reconstrói a almofada com os valores atuais.',
  parametros: parametrosColchao(),
  pecas: [bloco('nucleo', 'Núcleo do colchão', '0', '0', '0', 'L', 'P', 'A', 'acab', { papel: 'base' })],
  corpos: [
    ...partesColchao('colchaoEstofado', 'Colchão estofado', '0', '0', '0', 'L', 'P', 'A', 'bordaArredondada ? 50 : 8', 'costura != "nenhuma"', { larguraM: 1.38, profundidadeM: 1.88, alturaM: 0.25 }),
    corpoSimulado('travesseiro', 'Travesseiro', { largura: 'wTrav', profundidade: 'dTrav', altura: '130' }, MALHA_TRAVESSEIRO, {
      material: 'acabTrav', quando: 'travesseiros', repetir: 'nTrav',
      quadro: {
        origem: [
          'L / 2 + (i - (nTrav + 1) / 2) * (wTrav + 30) - wTrav / 2',
          'P - dTrav - 80',
          `A + (colcha ? ${COLCHA_EXTRA_TOPO_MM} : 0)`,
        ],
      },
    }),
    corpoSimulado('colchaLisa', 'Colcha sobre o colchão', {
      largura: `L + ${2 * COLCHA_MARGEM_MM}`,
      profundidade: `P + ${2 * COLCHA_MARGEM_MM}`,
      altura: `A + ${COLCHA_EXTRA_TOPO_MM}`,
    }, MALHA_COLCHA, {
      material: 'acabColcha', quando: 'colcha && !dobraColcha',
      quadro: { origem: [`-${COLCHA_MARGEM_MM}`, `-${COLCHA_MARGEM_MM}`, '0'] },
    }),
    corpoSimulado('colchaDobrada', 'Colcha dobrada sobre o colchão', {
      largura: `L + ${2 * COLCHA_MARGEM_MM}`,
      profundidade: `P + ${2 * COLCHA_MARGEM_MM}`,
      altura: `A + ${COLCHA_EXTRA_TOPO_DOBRA_MM}`,
    }, MALHA_COLCHA_DOBRADA, {
      material: 'acabColcha', quando: 'colcha && dobraColcha',
      quadro: { origem: [`-${COLCHA_MARGEM_MM}`, `-${COLCHA_MARGEM_MM}`, '0'] },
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
}));

function parametrosTravesseiro(): Parametro[] {
  return [
    medida('L', 'Largura', 500, 250, 900),
    medida('A', 'Altura', 120, 60, 250),
    medida('P', 'Profundidade', 300, 180, 600),
    opcao('costura', 'Costura', 'vivo', COSTURAS),
    acabamento('acab', 'Tecido', ALGODAO),
    numero('fofo', 'Fofura', 0.8, 0, 1, 0.05),
  ];
}

export const FAMILIA_GERADOR_TRAVESSEIRO: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_travesseiro',
  nome: 'Travesseiro / almofada',
  categoria: 'mobiliario',
  descricao: 'Travesseiro ou almofada paramétrica: tamanho, altura, costura e fofura. A malha inflada é gerada e congelada, com a alça "fofo" na tela e o botão "Refazer estofado".',
  parametros: parametrosTravesseiro(),
  pecas: [bloco('nucleo', 'Núcleo do travesseiro', '0', '0', '0', 'L', 'P', 'A', 'acab', { papel: 'base' })],
  corpos: [
    estofado('almofadaEstofada', 'Almofada estofada', {
      largura: 'L', profundidade: 'P', altura: 'A', fofo: 'fofo', costura: 'costura != "nenhuma"', travesseiro: '1',
    }, { larguraM: 0.5, profundidadeM: 0.3, alturaM: 0.12, fofo: 0.8, costura: true, travesseiro: true }, {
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
}));

export const GERADORES_CAMA: Familia[] = [FAMILIA_GERADOR_CAMA, FAMILIA_GERADOR_COLCHAO, FAMILIA_GERADOR_TRAVESSEIRO];
