import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { bloco, comprimento, contornoElipse, derivado, enumerado, nova, placaX, placaY } from './novosApoio.ts';
import { acabamento, comCorposNo3d, estofado, MADEIRA, numero, opcao, OPCOES_ESTRUTURA, TECIDO } from './geradoresApoio.ts';
import { pernaQuadrada } from './geradoresFormas.ts';
import { corposDe, madeira, pecasDe, type PecaDeMadeira } from './moveisMadeira.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Cadeira de jantar, cadeira com braços e banqueta da Biblioteca, montadas como na marcenaria: perna traseira em peça única
 * até o alto do encosto (reta até o assento e reclinada acima dele), pernas da frente afuniladas, saia e travessas com
 * espiga, encosto de réguas curvas. Medidas em mm; assento da cadeira a 450 mm.
 */

const MAD = 'acabMad';
const ASSENTOS: ReadonlyArray<readonly [string, string]> = [['madeira', 'Madeira'], ['estofado', 'Estofado']];
/** Seção da perna traseira (profundidade do bruto) e o quanto o topo dela recua. */
const DP = 65;
const RECUO = 30;
const T_REGUA = 18;

const comuns = (): Parametro[] => [
  opcao(MAD, 'Madeira', MADEIRA, OPCOES_ESTRUTURA),
  acabamento('acab', 'Estofado (tecido ou couro)', TECIDO),
  numero('fofo', 'Fofura do estofado', 0.4, 0, 1, 0.05),
];

const reto = 'assento == "madeira"';
const macio = 'assento == "estofado"';

/** Perna traseira de peça única: o bruto entra na lista e o 3D mostra o recorte reclinado. */
function pernaTraseira(id: string, nome: string, x: string): PecaDeMadeira {
  const f = `P - ${DP}`;
  const pontos: Array<[string, string]> = [
    [`${f} + 5`, '0'], [`${f} + 32`, '0'], [`${f} + 38`, 'hA'], ['P', 'A'], [`P - ${DP - RECUO - 5}`, 'A'], [f, 'hA'],
  ];
  return {
    peca: placaX(id, nome, 'bloco', x, f, '0', `${DP}`, 'A', '36', MAD, { veio: 'b' }),
    corpo: {
      id: `${id}Corpo`, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos, raioCanto: '4' }, comprimento: '36', arredondarArestas: '3' },
      quadro: { origem: [x, '0', '0'], rotacao: ['90', '0', '90'] }, material: MAD,
    },
  };
}

/** Régua curva do encosto entre as pernas traseiras, de `z` a `z + h`, reclinada com elas. */
function reguaEncosto(id: string, nome: string, z: string, h: string, repetir?: string): PecaDeMadeira {
  const q = repetir === undefined ? {} : { repetir };
  const N = 12;
  const w = '(L - 72 + 12)';
  const atras: Array<[string, string]> = [];
  const frente: Array<[string, string]> = [];
  for (let k = 0; k <= N; k++) {
    const s = k / N;
    const curva = `12 * sin(${180 * s})`;
    atras.push([`${w} * ${s}`, `${curva} + ${T_REGUA}`]);
    frente.unshift([`${w} * ${s}`, curva]);
  }
  const incl = `atan2(${RECUO}, A - hA)`;
  return {
    peca: placaY(id, nome, 'travessa', '36', `P - ${DP - 8}`, z, 'L - 72', h, '30', MAD, { veio: 'a', ...q }),
    corpo: {
      id: `${id}Corpo`, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [...frente.reverse(), ...atras.reverse()] }, comprimento: h, arredondarArestas: '4' },
      quadro: { origem: ['30', `P - ${DP - 4} + (${z} - hA) * tan(${incl})`, z], rotacao: [`-${incl}`, '0', '0'] }, material: MAD, ...q,
    },
  };
}

/** Assento de madeira de quinas arredondadas na frente, ou base de chapa com almofada. */
function assentos(x: string, w: string, d: string): { pecas: Peca[]; corpos: Corpo[] } {
  const meio = { origem: [`${x} + (${w}) / 2`, `(${d}) / 2`, 'hP'] as [string, string, string] };
  const placa = (id: string, nome: string, esp: string, aresta: string, quando: string): Corpo => ({
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: '16' }, comprimento: esp, arredondarArestas: aresta },
    quadro: meio, material: MAD, quando,
  });
  return {
    pecas: [
      bloco('assento', 'Assento de madeira', x, '0', 'hP', w, d, '30', MAD, { papel: 'painel', veio: 'a', quando: reto }),
      bloco('baseEstofada', 'Base do assento (chapa de 18 mm)', x, '0', 'hP', w, d, '18', MAD, { papel: 'base', quando: macio }),
      bloco('almofada', 'Espuma do assento', x, '0', 'hP + 18', w, d, '30', 'mat_estofado', { papel: 'painel', quando: macio }),
    ],
    corpos: [
      placa('assentoCorpo', 'Assento de madeira', '30', '9', reto),
      placa('baseEstofadaCorpo', 'Base do assento', '18', '3', macio),
      estofado('almofadaCorpo', 'Almofada do assento', { largura: w, profundidade: d, altura: '46', fofo: 'fofo', costura: 'false', quadrado: '0.9' },
        { larguraM: 0.45, profundidadeM: 0.4, alturaM: 0.046, fofo: 0.4, costura: false, quadrado: 0.9 },
        { material: 'acab', quando: macio, quadro: { origem: [x, '0', 'hP + 10'] } }),
    ],
  };
}

function cadeira(bracos: boolean): Familia {
  const df = `P - ${DP}`;
  const vaoY = `${df} - 40`;
  const altura = bracos ? 'hA + 195' : 'hP';
  const frentes = ([['perna1', 'Perna frontal esquerda', '0'], ['perna2', 'Perna frontal direita', 'L - 40']] as const).map(([id, nome, x]): PecaDeMadeira => ({
    peca: bloco(id, bracos ? `${nome} (sobe até o braço)` : nome, x, '0', '0', '40', '40', altura, MAD, { veio: 'livre' }),
    corpo: pernaQuadrada(`${id}Corpo`, nome, `${x} + 20`, '20', '0', '40', '30', bracos ? altura : 'hP', MAD),
  }));
  const espY = { espiga: { eixo: 'y' as const, mm: 6 } };
  const espX = { espiga: { eixo: 'x' as const, mm: 6 } };
  const partes: PecaDeMadeira[] = [
    ...frentes,
    pernaTraseira('perna3', 'Perna traseira esquerda (peça única até o encosto)', '0'),
    pernaTraseira('perna4', 'Perna traseira direita (peça única até o encosto)', 'L - 36'),
    madeira('saiaF', 'Saia da frente', 'y', '40', '8', 'hP - 60', 'L - 80', '20', '60', MAD, espX),
    madeira('saiaT', 'Saia de trás', 'y', '36', `${df} + 8`, 'hP - 60', 'L - 72', '20', 'hA - 3 - hP + 60', MAD, espX),
    ...(bracos
      ? [
        madeira('saiaE', 'Saia lateral esquerda', 'x', '12', '40', 'hP - 50', '28', vaoY, 'hA - 4 - hP + 50', MAD, espY),
        madeira('saiaD', 'Saia lateral direita', 'x', 'L - 40', '40', 'hP - 50', '28', vaoY, 'hA - 4 - hP + 50', MAD, espY),
        madeira('bracoE', 'Braço esquerdo', 'z', '0', '0', 'hA + 195', '52', df, '26', MAD, { raio: '14', aresta: '8', espiga: { eixo: 'y', mm: 0 } }),
        madeira('bracoD', 'Braço direito', 'z', 'L - 52', '0', 'hA + 195', '52', df, '26', MAD, { raio: '14', aresta: '8', espiga: { eixo: 'y', mm: 0 } }),
      ]
      : [
        madeira('saiaE', 'Saia lateral esquerda', 'x', '8', '40', 'hP - 60', '20', vaoY, '60', MAD, espY),
        madeira('saiaD', 'Saia lateral direita', 'x', 'L - 28', '40', 'hP - 60', '20', vaoY, '60', MAD, espY),
      ]),
    madeira('travE', 'Travessa lateral esquerda', 'x', '10', '40', '150', '20', vaoY, '26', MAD, { espiga: { eixo: 'y', mm: 8 } }),
    madeira('travD', 'Travessa lateral direita', 'x', 'L - 30', '40', '150', '20', vaoY, '26', MAD, { espiga: { eixo: 'y', mm: 8 } }),
    madeira('travM', 'Travessa do meio', 'y', '30', `40 + (${vaoY}) / 2 - 10`, '150', 'L - 60', '20', '26', MAD, espX),
    reguaEncosto('travessaTopo', 'Régua de cima do encosto', 'A - 85', '80'),
    reguaEncosto('encosto', 'Régua do encosto', 'hA + 110 + (i - 1) * (A - hA - 85 - 110) / 2', '48', '2'),
  ];
  const s = bracos ? assentos('40', 'L - 80', df) : assentos('0', 'L', df);
  const f = nova({
    id: bracos ? 'fam_cadeira_bracos' : 'fam_cadeira',
    nome: bracos ? 'Cadeira com braços' : 'Cadeira de jantar',
    categoria: 'mobiliario',
    descricao: bracos
      ? 'Cadeira de madeira com braços: pernas da frente que sobem até o apoio, pernas traseiras em peça única até o encosto, saias e travessas com espiga e encosto de réguas curvas. Assento de madeira ou estofado, a 450 mm.'
      : 'Cadeira de jantar de madeira: pernas traseiras em peça única até o encosto, pernas da frente afuniladas, saias e travessas com espiga e encosto de réguas curvas. Assento de madeira ou estofado, a 450 mm.',
    parametros: [
      comprimento('L', 'Largura', bracos ? 580 : 450, bracos ? 520 : 380, bracos ? 700 : 560),
      comprimento('A', 'Altura total', 900, 800, 1100),
      comprimento('P', 'Profundidade', bracos ? 540 : 460, 400, 620),
      comprimento('hA', 'Altura do assento', 450, 400, 500),
      enumerado('assento', 'Assento', 'madeira', ASSENTOS),
      ...comuns(),
      derivado('hP', 'Topo das saias (apoio do assento)', 'assento == "madeira" ? hA - 30 : hA - 48'),
    ],
    pecas: [...pecasDe(partes), ...s.pecas],
    corpos: [...corposDe(partes), ...s.corpos],
    ferragens: [
      { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '20' },
      { id: 'parafuso', nome: 'Parafuso para madeira 4 × 40', quantidade: '6' },
      { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' },
    ],
    tipos: bracos
      ? [
        { id: 'bracos', nome: 'Com braços (580 × 540)', valores: { L: 580, P: 540, A: 900 } },
        { id: 'bracos_estofada', nome: 'Com braços estofada', valores: { L: 600, P: 560, A: 920, assento: 'estofado' } },
      ]
      : [
        { id: 'jantar', nome: 'Cadeira de jantar (450 × 460)', valores: { L: 450, P: 460, A: 900 } },
        { id: 'estofada', nome: 'Cadeira estofada', valores: { L: 460, P: 470, A: 920, assento: 'estofado' } },
        { id: 'compacta', nome: 'Cadeira compacta', valores: { L: 400, P: 420, A: 850 } },
      ],
    tipoPadrao: bracos ? 'bracos' : 'jantar',
  });
  const internos: Primitivo2D[] = [
    areaSuave('0', `P - ${DP}`, 'L', '45', '12'),
    ...(bracos ? [linha('52', '0', '52', df), linha('L - 52', '0', 'L - 52', df)] : []),
  ];
  return comCorposNo3d({ ...f, simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '22'), internos)] });
}

export const FAMILIA_CADEIRA: Familia = cadeira(false);
export const FAMILIA_CADEIRA_BRACOS: Familia = cadeira(true);

// ───────────────────────── banqueta ─────────────────────────

const quadrado = 'assento == "quadrado"';
const redondo = 'assento == "redondo"';
const pernasBanqueta = ([['perna1', 'Perna frontal esquerda', 'ix', 'iy'], ['perna2', 'Perna frontal direita', 'L - ix - 36', 'iy'], ['perna3', 'Perna traseira esquerda', 'ix', 'P - iy - 36'], ['perna4', 'Perna traseira direita', 'L - ix - 36', 'P - iy - 36']] as const)
  .map(([id, nome, x, y]): PecaDeMadeira => ({
    peca: bloco(id, nome, x, y, '0', '36', '36', 'A - 40', MAD, { veio: 'livre' }),
    corpo: pernaQuadrada(`${id}Corpo`, nome, `${x} + 18`, `${y} + 18`, '0', '36', '27', 'A - 40', MAD),
  }));
const travessa = (id: string, nome: string, eixo: 'x' | 'y', lado: string, z: string, h: string, mm: number): PecaDeMadeira => (eixo === 'x'
  ? madeira(id, nome, 'y', 'ix + 36', lado, z, 'L - 2 * ix - 72', '20', h, MAD, { espiga: { eixo, mm } })
  : madeira(id, nome, 'x', lado, 'iy + 36', z, '20', 'P - 2 * iy - 72', h, MAD, { espiga: { eixo, mm } }));
const partesBanqueta: PecaDeMadeira[] = [
  ...pernasBanqueta,
  travessa('saiaF', 'Saia da frente', 'x', 'iy + 8', 'A - 95', '55', 4),
  travessa('saiaT', 'Saia de trás', 'x', 'P - iy - 28', 'A - 95', '55', 4),
  travessa('saiaE', 'Saia esquerda', 'y', 'ix + 8', 'A - 95', '55', 4),
  travessa('saiaD', 'Saia direita', 'y', 'L - ix - 28', 'A - 95', '55', 4),
  travessa('travF', 'Travessa da frente (apoio dos pés)', 'x', 'iy + 8', 'zT', '30', 7),
  travessa('travT', 'Travessa de trás', 'x', 'P - iy - 28', 'zT', '30', 7),
  travessa('travE', 'Travessa esquerda', 'y', 'ix + 8', 'zT + 50', '30', 7),
  travessa('travD', 'Travessa direita', 'y', 'L - ix - 28', 'zT + 50', '30', 7),
];
const pontosElipse = contornoElipse('L', 'P', 48) as { pontos: Array<[string, string]> };

const BANQUETA: Familia = nova({
  id: 'fam_banqueta',
  nome: 'Banqueta de bancada',
  categoria: 'mobiliario',
  descricao: 'Banqueta alta de madeira com assento quadrado ou redondo de bordas boleadas, 4 pernas afuniladas, saias sob o assento e travessas em duas alturas para o apoio dos pés, com espiga.',
  parametros: [
    comprimento('L', 'Largura', 380, 300, 480),
    comprimento('A', 'Altura do assento', 650, 550, 800),
    comprimento('P', 'Profundidade', 380, 300, 480),
    enumerado('assento', 'Assento', 'quadrado', [['quadrado', 'Quadrado'], ['redondo', 'Redondo']]),
    opcao(MAD, 'Madeira', MADEIRA, OPCOES_ESTRUTURA),
    derivado('ix', 'Recuo X das pernas', 'L * (assento == "redondo" ? 0.19 : 0.12)'),
    derivado('iy', 'Recuo Y das pernas', 'P * (assento == "redondo" ? 0.19 : 0.12)'),
    derivado('zT', 'Altura da travessa', 'A * 0.3'),
  ],
  pecas: [
    bloco('assentoQ', 'Assento quadrado', '0', '0', 'A - 40', 'L', 'P', '40', MAD, { quando: quadrado }),
    bloco('assentoR', 'Assento redondo', '0', '0', 'A - 40', 'L', 'P', '40', MAD, { quando: redondo, contorno: contornoElipse('L', 'P') }),
    ...pecasDe(partesBanqueta),
  ],
  corpos: [
    { id: 'assentoQCorpo', nome: 'Assento quadrado', papel: 'corpo', forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '38' }, comprimento: '40', arredondarArestas: '12' }, quadro: { origem: ['L / 2', 'P / 2', 'A - 40'] }, material: MAD, quando: quadrado },
    { id: 'assentoRCorpo', nome: 'Assento redondo', papel: 'corpo', forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: pontosElipse.pontos }, comprimento: '40', arredondarArestas: '12' }, quadro: { origem: ['0', '0', 'A - 40'] }, material: MAD, quando: redondo },
    ...corposDe(partesBanqueta),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '32' },
    { id: 'parafuso', nome: 'Parafuso para madeira 4 × 40', quantidade: '4' },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  tipos: [
    { id: 'balcao', nome: 'Banqueta de balcão (650)', valores: { A: 650 } },
    { id: 'bancada_alta', nome: 'Banqueta de bancada alta (750)', valores: { A: 750 } },
    { id: 'redonda', nome: 'Banqueta redonda (650)', valores: { A: 650, assento: 'redondo' } },
  ],
  tipoPadrao: 'balcao',
});

export const FAMILIA_BANQUETA: Familia = comCorposNo3d({
  ...BANQUETA,
  simbolos: [
    { ...simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '38'), [areaSuave('40', '40', 'L - 80', 'P - 80', '20')], quadrado), id: 'plantaQ' },
    { ...simboloPlantaMovel(pontosElipse.pontos, [], redondo), id: 'plantaR' },
  ],
});
