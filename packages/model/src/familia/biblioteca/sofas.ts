import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { bloco, booleano, chapa, comprimento, derivado, inteiro, nova } from './novosApoio.ts';
import { acabamento, CAMURCA, comCorposNo3d, estofado, MADEIRA, numero, opcao, OPCOES_ESTRUTURA, TECIDO } from './geradoresApoio.ts';
import { caixaBraco, espumaAssento, fundoEstofado, insumosEstofado, quadroAssento, quadroCostas } from './estofadosEstrutura.ts';
import { corpoAssento, corpoBase, corpoBraco, corpoCostas, corpoEncosto, corpoPe } from './estofadosCorpos.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Sofá reto, sofá em L e poltrona da Biblioteca. No 3D aparece o estofado pronto; a lista de peças traz a estrutura de
 * tapeçaria (quadro de madeira, braços em caixa, costas, espumas e percintas). Medidas em mm; assento a 450 mm.
 */

/** Pé de madeira de 50 mm sob o fundo, com o canto mínimo em (`x`, `y`). */
const pe = (id: string, nome: string, x: string, y: string, quando?: string) =>
  bloco(id, nome, x, y, '0', '50', '50', 'hp', 'acabPes', { veio: 'livre', ...(quando === undefined ? {} : { quando }) });

const comuns = (): Parametro[] => [
  acabamento('acab', 'Revestimento', TECIDO),
  opcao('acabPes', 'Material dos pés', MADEIRA, OPCOES_ESTRUTURA),
  numero('fofo', 'Fofura do estofado', 0.3, 0, 0.9, 0.05),
  chapa('chapaFina', 'Chapa do fundo e dos braços', 'mdf6', ['mdf6']),
  derivado('zAss', 'Topo do quadro do assento', 'hAssento - 160'),
  derivado('hB', 'Topo do braço', 'A - 230'),
];

const almofadaSolta = (id: string, x: string, yFundo: string, giro: string): Corpo =>
  estofado(id, 'Almofada decorativa', {
    largura: '420', profundidade: '400', altura: '120', fofo: '0.75', costura: 'true', travesseiro: '1',
  }, { larguraM: 0.43, profundidadeM: 0.43, alturaM: 0.13, fofo: 0.75, costura: true, travesseiro: true }, {
    material: 'acabAlmofada', quando: 'almofadas',
    quadro: { origem: [x, `(${yFundo}) - encostoP * 1.24 - 118`, 'hAssento - 6'], rotacao: ['66', '0', giro] },
  });

// ───────────────────────── sofá reto e poltrona ─────────────────────────

function parametrosSofa(L: [number, number, number], P: [number, number, number], lugares: [number, number, number] | null): Parametro[] {
  return [
    comprimento('L', 'Largura', ...L),
    comprimento('A', 'Altura total', 850, 750, 1000),
    comprimento('P', 'Profundidade', ...P),
    comprimento('bracoL', 'Largura do braço', lugares ? 160 : 140, 100, 250),
    comprimento('encostoP', 'Espessura do encosto', 200, 150, 300),
    comprimento('hp', 'Altura dos pés', 100, 60, 150),
    comprimento('hAssento', 'Altura do assento', 450, 400, 500),
    lugares ? inteiro('lugares', 'Lugares', ...lugares) : derivado('lugares', 'Lugares', '1'),
    derivado('wLugar', 'Largura de cada lugar', '(L - 2 * bracoL) / lugares'),
    ...comuns(),
    ...(lugares ? [booleano('almofadas', 'Almofadas decorativas', true), acabamento('acabAlmofada', 'Almofadas decorativas (tecido)', CAMURCA)] : []),
  ];
}

const PES_SOFA: ReadonlyArray<readonly [string, string, string, string, string?]> = [
  ['pe1', 'Pé frontal esquerdo', '45', '45'],
  ['pe2', 'Pé frontal direito', 'L - 95', '45'],
  ['pe3', 'Pé traseiro esquerdo', '45', 'P - 95'],
  ['pe4', 'Pé traseiro direito', 'L - 95', 'P - 95'],
  ['pe5', 'Pé central da frente', 'L / 2 - 25', '45', 'L > 2200'],
  ['pe6', 'Pé central de trás', 'L / 2 - 25', 'P - 95', 'L > 2200'],
];

function sofaReto(d: Pick<Familia, 'id' | 'nome' | 'tipos'> & { descricao: string; tipoPadrao: string; parametros: Parametro[] }, poltrona: boolean): Familia {
  const wIn = 'L - 2 * bracoL';
  const pes = PES_SOFA.filter((p) => !poltrona || p[4] === undefined);
  const linhas: Primitivo2D[] = [
    areaSuave('0', '0', 'bracoL', 'P', '45'),
    areaSuave('L - bracoL', '0', 'bracoL', 'P', '45'),
    linha('bracoL', 'P - encostoP * 0.45', 'L - bracoL', 'P - encostoP * 0.45'),
    linha('bracoL', 'P - encostoP * 1.25', 'L - bracoL', 'P - encostoP * 1.25'),
    ...(poltrona ? [] : ['1', '2', '3'].map((k) => linha(`bracoL + wLugar * min(${k}, lugares)`, '0', `bracoL + wLugar * min(${k}, lugares)`, 'P - encostoP * 0.45'))),
  ];
  const f = nova({
    ...d,
    categoria: 'mobiliario',
    pecas: [
      ...pes.map((p) => pe(p[0], p[1], p[2], p[3], p[4])),
      fundoEstofado('estrutura', 'Fundo do sofá (chapa 6 mm)', '0', '0', 'L', 'P'),
      ...quadroAssento('quadro', '', 'bracoL', '0', wIn, 'P', poltrona ? '1' : 'lugares'),
      ...caixaBraco('bracoE', 'esquerdo', '0', '0', 'P'),
      ...caixaBraco('bracoD', 'direito', 'L - bracoL', '0', 'P'),
      ...quadroCostas('costas', '', 'bracoL', 'P', wIn, 'lugares + 1'),
      espumaAssento('assento', 'Espuma da almofada de assento', 'bracoL + (i - 1) * wLugar + 3', '0', 'wLugar - 6', 'P - encostoP', { repetir: 'lugares' }),
    ],
    corpos: [
      ...pes.map((p) => corpoPe(`${p[0]}Corpo`, p[1], `${p[2]} + 25`, `${p[3]} + 25`, p[4])),
      corpoBase('baseCorpo', 'Base revestida', 'bracoL - 20', '0', `${wIn} + 40`, 'P'),
      ...corpoBraco('bracoECorpo', 'Braço esquerdo', '0', '0', 'P'),
      ...corpoBraco('bracoDCorpo', 'Braço direito', 'L - bracoL', '0', 'P'),
      corpoCostas('costasCorpo', 'Costas', 'bracoL - 20', 'P', `${wIn} + 40`),
      corpoAssento('assentoCorpo', 'Almofada de assento', 'bracoL + (i - 1) * wLugar + 1', '0', 'wLugar - 2', 'P - encostoP * 0.45', 'lugares'),
      corpoEncosto('encostoCorpo', 'Almofada de encosto', 'bracoL + (i - 1) * wLugar + 2', 'P', 'wLugar - 4', 'lugares'),
      ...(poltrona ? [] : [almofadaSolta('almofadaE', 'bracoL + 20', 'P', '-8'), almofadaSolta('almofadaD', 'L - bracoL - 446', 'P', '8')]),
    ],
    ferragens: insumosEstofado(poltrona ? '4' : 'L > 2200 ? 6 : 4', `(${wIn}) * P`),
  });
  return comCorposNo3d({ ...f, simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '45'), linhas)] });
}

export const FAMILIA_SOFA: Familia = sofaReto({
  id: 'fam_sofa',
  nome: 'Sofá',
  descricao: 'Sofá reto de 2, 3 ou 4 lugares com almofadas de assento e de encosto cheias, braços boleados com vivo e pés de madeira. A lista de peças traz a estrutura: quadro de madeira maciça, braços em caixa de chapa fina, costas, espumas e percintas.',
  parametros: parametrosSofa([2000, 1200, 3000], [900, 800, 1100], [3, 2, 4]),
  tipos: [
    { id: 'dois', nome: 'Sofá de 2 lugares (1600 × 900)', valores: { L: 1600, lugares: 2 } },
    { id: 'tres', nome: 'Sofá de 3 lugares (2000 × 900)', valores: { L: 2000, lugares: 3 } },
    { id: 'quatro', nome: 'Sofá de 4 lugares (2600 × 950)', valores: { L: 2600, P: 950, lugares: 4 } },
  ],
  tipoPadrao: 'tres',
}, false);

export const FAMILIA_POLTRONA: Familia = sofaReto({
  id: 'fam_poltrona',
  nome: 'Poltrona',
  descricao: 'Poltrona de um lugar com almofadas cheias, braços boleados com vivo e pés de madeira. A lista de peças traz a estrutura de madeira, os braços em caixa, as costas, as espumas e as percintas.',
  parametros: parametrosSofa([800, 650, 1000], [850, 700, 1000], null),
  tipos: [
    { id: 'poltrona80', nome: 'Poltrona 800 × 850', valores: { L: 800, P: 850 } },
    { id: 'poltrona70', nome: 'Poltrona compacta 700 × 800', valores: { L: 700, P: 800 } },
    { id: 'poltrona95', nome: 'Poltrona larga 950 × 900', valores: { L: 950, P: 900 } },
  ],
  tipoPadrao: 'poltrona80',
}, true);

// ───────────────────────── sofá em L ─────────────────────────

const PES_L: ReadonlyArray<readonly [string, string, string, string]> = [
  ['pe1', 'Pé esquerdo traseiro', '45', 'P - 95'],
  ['pe2', 'Pé esquerdo frontal', '45', 'y0 + 45'],
  ['pe3', 'Pé da junção traseiro', 'wP - 95', 'P - 95'],
  ['pe4', 'Pé da chaise frontal esquerdo', 'wP + 45', '45'],
  ['pe5', 'Pé da chaise frontal direito', 'L - 95', '45'],
  ['pe6', 'Pé da chaise traseiro direito', 'L - 95', 'P - 95'],
  ['pe7', 'Pé da junção frontal', 'wP - 95', 'y0 + 45'],
];
const W_PRINC = 'wP - bracoL';
const W_CHAISE = 'wC - bracoL';

const SOFA_L: Familia = nova({
  id: 'fam_sofa_l',
  nome: 'Sofá modular em L',
  categoria: 'mobiliario',
  descricao: 'Sofá modular em L com ala principal nos fundos e chaise à direita, almofadas cheias e braços boleados com vivo. São dois módulos com estrutura própria (quadro, braço em caixa, costas, espumas e percintas), unidos por parafusos. Use M para espelhar a chaise para a esquerda.',
  parametros: [
    comprimento('L', 'Largura total', 2400, 2000, 3200),
    comprimento('A', 'Altura total', 850, 750, 1000),
    comprimento('P', 'Profundidade total', 1600, 1300, 1900),
    comprimento('pM', 'Profundidade da ala principal', 900, 800, 1000),
    comprimento('wC', 'Largura da chaise', 900, 700, 1200),
    comprimento('bracoL', 'Largura do braço', 160, 100, 250),
    comprimento('encostoP', 'Espessura do encosto', 200, 150, 300),
    comprimento('hp', 'Altura dos pés', 100, 60, 150),
    comprimento('hAssento', 'Altura do assento', 450, 400, 500),
    inteiro('lugares', 'Lugares da ala principal', 2, 1, 3),
    derivado('wP', 'Largura da ala principal', 'L - wC'),
    derivado('wLugar', 'Largura de cada lugar', '(wP - bracoL) / lugares'),
    derivado('y0', 'Início da ala principal', 'P - pM'),
    ...comuns(),
    booleano('almofadas', 'Almofadas decorativas', true),
    acabamento('acabAlmofada', 'Almofadas decorativas (tecido)', CAMURCA),
  ],
  pecas: [
    ...PES_L.map((p) => pe(...p)),
    fundoEstofado('baseP', 'Fundo da ala principal (chapa 6 mm)', '0', 'y0', 'wP', 'pM'),
    fundoEstofado('baseC', 'Fundo da chaise (chapa 6 mm)', 'wP', '0', 'wC', 'P'),
    ...quadroAssento('quadroP', ' da ala principal', 'bracoL', 'y0', W_PRINC, 'pM', 'lugares'),
    ...quadroAssento('quadroC', ' da chaise', 'wP', '0', W_CHAISE, 'P', '1'),
    ...caixaBraco('bracoE', 'esquerdo', '0', 'y0', 'pM'),
    ...caixaBraco('bracoD', 'direito', 'L - bracoL', '0', 'P'),
    ...quadroCostas('costasP', ' da ala principal', 'bracoL', 'P', W_PRINC, 'lugares + 1'),
    ...quadroCostas('costasC', ' da chaise', 'wP', 'P', W_CHAISE, '2'),
    espumaAssento('assentoP', 'Espuma da almofada da ala principal', 'bracoL + (i - 1) * wLugar + 3', 'y0', 'wLugar - 6', 'pM - encostoP', { repetir: 'lugares' }),
    espumaAssento('assentoC', 'Espuma da almofada da chaise', 'wP + 3', '0', `${W_CHAISE} - 6`, 'P - encostoP'),
  ],
  corpos: [
    ...PES_L.map((p) => corpoPe(`${p[0]}Corpo`, p[1], `${p[2]} + 25`, `${p[3]} + 25`)),
    corpoBase('basePCorpo', 'Base revestida da ala principal', 'bracoL - 20', 'y0', `${W_PRINC} + 18`, 'pM'),
    corpoBase('baseCCorpo', 'Base revestida da chaise', 'wP', '0', `${W_CHAISE} + 20`, 'P'),
    ...corpoBraco('bracoECorpo', 'Braço esquerdo', '0', 'y0', 'pM'),
    ...corpoBraco('bracoDCorpo', 'Braço da chaise', 'L - bracoL', '0', 'P'),
    corpoCostas('costasPCorpo', 'Costas da ala principal', 'bracoL - 20', 'P', `${W_PRINC} + 18`),
    corpoCostas('costasCCorpo', 'Costas da chaise', 'wP', 'P', `${W_CHAISE} + 20`),
    corpoAssento('assentoPCorpo', 'Almofada da ala principal', 'bracoL + (i - 1) * wLugar + 1', 'y0', 'wLugar - 2', 'pM - encostoP * 0.45', 'lugares'),
    corpoAssento('assentoCCorpo', 'Almofada da chaise', 'wP + 1', '0', `${W_CHAISE} - 2`, 'P - encostoP * 0.45'),
    corpoEncosto('encostoPCorpo', 'Almofada de encosto da ala principal', 'bracoL + (i - 1) * wLugar + 2', 'P', 'wLugar - 4', 'lugares'),
    corpoEncosto('encostoCCorpo', 'Almofada de encosto da chaise', 'wP + 2', 'P', `${W_CHAISE} - 4`),
    almofadaSolta('almofadaE', 'bracoL + 20', 'P', '-8'),
    almofadaSolta('almofadaD', 'L - bracoL - 446', 'P', '8'),
  ],
  ferragens: [
    ...insumosEstofado('7', `(${W_PRINC}) * pM + (${W_CHAISE}) * P`),
    { id: 'uniao', nome: 'Parafuso de união M8 com porca-garra', quantidade: '4' },
  ],
  tipos: [
    { id: 'l240', nome: 'Em L 2,40 × 1,60 m', valores: { L: 2400, P: 1600, wC: 900, lugares: 2 } },
    { id: 'l280', nome: 'Em L 2,80 × 1,70 m', valores: { L: 2800, P: 1700, wC: 1000, lugares: 3 } },
    { id: 'l220', nome: 'Em L compacto 2,20 × 1,50 m', valores: { L: 2200, P: 1500, wC: 800, lugares: 2 } },
  ],
  tipoPadrao: 'l240',
});

export const FAMILIA_SOFA_L: Familia = comCorposNo3d({
  ...SOFA_L,
  simbolos: [simboloPlantaMovel([['wP', '0'], ['L', '0'], ['L', 'P'], ['0', 'P'], ['0', 'y0'], ['wP', 'y0']], [
    areaSuave('0', 'y0', 'bracoL', 'pM', '45'),
    areaSuave('L - bracoL', '0', 'bracoL', 'P', '45'),
    linha('bracoL', 'P - encostoP * 0.45', 'L - bracoL', 'P - encostoP * 0.45'),
    linha('bracoL', 'P - encostoP * 1.25', 'L - bracoL', 'P - encostoP * 1.25'),
    linha('wP', 'y0', 'wP', 'P - encostoP * 0.45'),
    ...['1', '2'].map((k) => linha(`bracoL + wLugar * min(${k}, lugares)`, 'y0', `bracoL + wLugar * min(${k}, lugares)`, 'P - encostoP * 0.45')),
  ])],
});

export const SOFAS: Familia[] = [FAMILIA_SOFA, FAMILIA_SOFA_L, FAMILIA_POLTRONA];
