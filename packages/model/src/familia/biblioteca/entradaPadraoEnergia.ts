import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { familiaAparelho, ligacaoDe } from './coberturaApoio.ts';
import { PONTA, corposPadraoEnergia, faceLote, faceRua, largPosteEm } from './entradaPadraoEnergiaCorpos.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';
import { booleano, comprimento, derivado, enumerado } from './novosApoio.ts';

/*
 * Padrão de entrada de energia em baixa tensão, ramal aéreo: poste, caixa de medição, eletrodutos e aterramento montados.
 * Segue a N-321.0001 da Celesc (dezembro de 2025) e os desenhos 02 a 04 do manual simplificado dela (novembro de 2020). Onde os dois
 * diferem vale a norma: 30 cm da armação à ponta do eletroduto e 50 cm da medição à caixa de inspeção. Cada concessionária tem o seu.
 */

const num = (id: string, nome: string, formula: string): Parametro => derivado(id, nome, formula);
const eM = 'montagem == "mureta"';

const PARAMETROS: Parametro[] = [
  enumerado('montagem', 'Montagem', 'poste', [['poste', 'Caixa embutida no poste'], ['mureta', 'Caixa em mureta ao lado do poste']]),
  { id: 'fases', nome: 'Número de fases', tipo: 'inteiro', escopo: 'tipo', padrao: 1, min: 1, max: 3, passo: 1, grupo: 'Elétrica' },
  {
    id: 'dE', nome: 'Eletroduto de entrada e de saída', tipo: 'enum', escopo: 'tipo', padrao: 42.2, grupo: 'Elétrica',
    opcoes: [{ valor: 42.2, rotulo: '1 1/4" (42,2 mm)' }, { valor: 47.8, rotulo: '1 1/2" (47,8 mm)' }, { valor: 59.4, rotulo: '2" (59,4 mm)' }],
  },
  enumerado('saida', 'Saída para a casa', 'subterranea', [['subterranea', 'Subterrânea'], ['aerea', 'Aérea']]),
  // Postes de 7, 8 e 9 m, com engastamento de um décimo do comprimento mais 60 cm.
  comprimento('A', 'Altura do poste acima do solo', 5700, 5700, 7500),
  comprimento('hTopo', 'Altura do topo da caixa de medição', 1800, 1600, 1800),
  comprimento('L', 'Largura do poste alargado ou da mureta', 365, 365, 2000, 5),
  comprimento('P', 'Profundidade do poste alargado ou da mureta', 185, 185, 600, 5),
  comprimento('altMureta', 'Altura da mureta', 2000, 1800, 2600),
  enumerado('acabMureta', 'Acabamento da mureta', 'comp_offwhite', [['comp_offwhite', 'Reboco pintado off-white'], ['comp_branco', 'Reboco pintado branco'], ['comp_cinza_neutro', 'Reboco pintado cinza'], ['comp_concreto', 'Reboco aparente']]),
  booleano('ramal', 'Mostrar a ponta dos ramais', true),
  booleano('enterrado', 'Mostrar a parte enterrada', false),
  num('Ac', 'Altura da caixa de medição', 'fases == 1 ? 420 : 520'),
  num('Pc', 'Profundidade da caixa de medição', 'fases == 1 ? 140 : 180'),
  // A mureta tem no mínimo 35 cm de espessura e 10 cm de cada lado da caixa; o poste alargado guarda a caixa e mais 3 cm atrás.
  num('larg', 'Largura usada', `${eM} ? max(L, 460) : min(L, 500)`),
  num('prof', 'Profundidade usada', `${eM} ? max(P, 350) : max(Pc + 45, min(P, 300))`),
  num('engaste', 'Engastamento do poste', '(A + 600) / 0.9 - A'),
  num('wB', 'Largura do poste comum no solo', largPosteEm('0')),
  num('hM', 'Altura da mureta com 20 cm acima da caixa', 'max(altMureta, hTopo + 200)'),
  num('cxP', 'Eixo do poste (X)', `${eM} ? wB / 2 : larg / 2`),
  num('yP', 'Eixo do poste (Y)', 'prof / 2'),
  num('xM', 'Início da mureta (X)', 'wB + 1'),
  num('xCx', 'Início da caixa de medição (X)', `${eM} ? xM + (larg - 260) / 2 : (larg - 260) / 2`),
  num('z1', 'Altura da armação do ramal de ligação', 'A - 250'),
  num('z2', 'Altura da armação do ramal de carga', 'A - 500'),
  num('R180', 'Raio da curva de 180°', 'dE > 50 ? 103.5 : (dE > 45 ? 94 : 88)'),
  num('zT', 'Ponta do eletroduto de entrada', 'z1 - 300 - R180'),
  num('zTS', 'Ponta do eletroduto de saída', 'z2 - 300 - R180'),
  num('xT', 'Eixo do eletroduto de entrada no topo', `cxP + ${largPosteEm('zT')} / 2 + dE / 2 + 1`),
  num('xTS', 'Eixo do eletroduto de saída no topo', `cxP + ${largPosteEm('zTS')} / 2 + dE / 2 + 1`),
  num('yE', 'Eixo do eletroduto de entrada (Y)', 'saida == "aerea" ? yP - dE / 2 - 5 : yP'),
  num('yS', 'Eixo do eletroduto de saída (Y)', 'yP + dE / 2 + 5'),
  num('xSd', 'Eixo da saída enterrada (X)', `${eM} ? xCx + 195 : cxP`),
  num('xI', 'Eixo da caixa de inspeção (X)', `${eM} ? xCx + 130 : cxP`),
  num('yI', 'Eixo da caixa de inspeção (Y)', 'prof + 656'),
];

const SISTEMA = 'Entrada de energia';
const LIGACOES: Ligacao[] = [
  ligacaoDe('ramal_ligacao', 'Chegada do ramal de ligação', 'eletrica_forca', SISTEMA, 'entrada',
    ['cxP', `${faceRua('z1')} - (ramal ? ${PONTA} : 95)`, `ramal ? z1 - ${0.04 * (PONTA - 72)} : z1`], ['0', '-1', '0'], '8'),
  ligacaoDe('saida_subterranea', 'Eletroduto de saída para a casa', 'eletroduto', SISTEMA, 'saida',
    ['xSd', 'enterrado ? prof + 1150 : prof / 2', 'enterrado ? 0 - 300 : 0'], ['0', 'enterrado ? 1 : 0', 'enterrado ? 0 : 0 - 1'], 'dE', { quando: 'saida == "subterranea"' }),
  ligacaoDe('saida_aerea', 'Saída do ramal de carga para a casa', 'eletrica_forca', SISTEMA, 'saida',
    ['cxP', `${faceLote('z2')} + (ramal ? ${PONTA} : 95)`, `ramal ? z2 - ${0.04 * (PONTA - 72)} : z2`], ['0', '1', '0'], '8', { quando: 'saida == "aerea"' }),
  ligacaoDe('aterramento', 'Condutor de aterramento na caixa de inspeção', 'eletrica_forca', SISTEMA, 'ambos',
    ['xI', 'yI', 'enterrado ? 0 - 280 : 0'], ['0', '0', '-1'], '6'),
];

const ret = (x0: string, y0: string, x1: string, y1: string): [string, string][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const linha = (x0: string, y0: string, x1: string, y1: string, tracejado = false): Primitivo2D => ({ tipo: 'linha', de: [x0, y0], ate: [x1, y1], ...(tracejado ? { tracejado } : {}) });

/** Planta: poste em duplo T, caixa com a sigla do medidor, chegada do ramal e caixa de inspeção ligada pelo tracejado. */
function simbolo(mureta: boolean): Simbolo2D {
  const d = '(100 + 0.01143 * A)';
  const y0 = `(yP - ${d} / 2)`;
  const w = 'wB';
  const g = 32;
  const x = (k: string): string => `cxP ${k}`;
  const duploT: [string, string][] = [
    [x(`- ${w} / 2`), y0], [x(`+ ${w} / 2`), y0], [x(`+ ${w} / 2`), `${y0} + ${d} * 0.25`], [x(`+ ${w} / 2 - ${g}`), `${y0} + ${d} * 0.25`],
    [x(`+ ${w} / 2 - ${g}`), `${y0} + ${d} * 0.75`], [x(`+ ${w} / 2`), `${y0} + ${d} * 0.75`], [x(`+ ${w} / 2`), `${y0} + ${d}`], [x(`- ${w} / 2`), `${y0} + ${d}`],
    [x(`- ${w} / 2`), `${y0} + ${d} * 0.75`], [x(`- ${w} / 2 + ${g}`), `${y0} + ${d} * 0.75`], [x(`- ${w} / 2 + ${g}`), `${y0} + ${d} * 0.25`], [x(`- ${w} / 2`), `${y0} + ${d} * 0.25`],
  ];
  // No poste alargado o corte passa pelo trecho da caixa, que é maciço.
  const contorno = mureta ? duploT : ret('0', '0', 'larg', 'prof');
  const caixa: Primitivo2D = { tipo: 'mascara', pontos: ret('xCx', '0', 'xCx + 260', 'Pc - 15'), borda: true };
  const comuns: Primitivo2D[] = [
    ...(mureta ? [{ tipo: 'mascara', pontos: ret('xM', '0', 'xM + larg', 'prof'), borda: true } as Primitivo2D] : []),
    caixa,
    { tipo: 'texto', posicao: ['xCx + 130', 'Pc / 2 - 15'], texto: '"M"', altura: '90' },
    linha('cxP', `${faceRua('z1')} - (ramal ? ${PONTA} : 95)`, 'cxP', mureta ? y0 : '0'),
    linha('xI', 'prof', 'xI', 'yI - 150', true),
    { tipo: 'circulo', centro: ['xI', 'yI'], raio: '150' },
    linha('xI', 'yI - 90', 'xI', 'yI - 10'), linha('xI - 80', 'yI - 10', 'xI + 80', 'yI - 10'),
    linha('xI - 50', 'yI + 25', 'xI + 50', 'yI + 25'), linha('xI - 20', 'yI + 60', 'xI + 20', 'yI + 60'),
  ];
  return { ...simboloPlantaMovel(contorno, comuns, `montagem == "${mureta ? 'mureta' : 'poste'}"`), id: mureta ? 'planta_mureta' : 'planta_poste' };
}

const tipo = (id: string, nome: string, fases: number, dE: number, L: number, P: number, montagem = 'poste'): Tipo =>
  ({ id, nome, valores: { montagem, fases, dE, L, A: 5700, P, hTopo: 1800 } });

export const FAMILIA_PADRAO_ENTRADA_ENERGIA: Familia = familiaAparelho({
  id: 'fam_padrao_entrada_energia',
  nome: 'Padrão de entrada de energia',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao:
    'Padrão de entrada de energia em baixa tensão com ramal aéreo, montado na divisa do lote: poste de concreto duplo T, armação com isolador roldana, eletrodutos, caixa de medição com medidor, disjuntor e DPS, e caixa de inspeção do aterramento. Caixa embutida no poste ou em mureta ao lado, saída subterrânea ou aérea, parte enterrada opcional. Segue o arranjo de um documento público, a norma N-321.0001 da Celesc (dezembro de 2025) com os desenhos do manual simplificado dela (novembro de 2020). Os padrões mudam de uma concessionária para outra: confira tudo com a concessionária local antes de construir. Esta peça não é aprovada por nenhuma concessionária.',
  hospedagem: 'nivel',
  parametros: PARAMETROS,
  corpos: corposPadraoEnergia(),
  ligacoes: LIGACOES,
  simbolos: [simbolo(false), simbolo(true)],
  ifc: { classe: 'IFCELECTRICDISTRIBUTIONBOARD', tipoPredefinido: 'CONSUMERUNIT' },
  tipos: [
    tipo('mono', 'Monofásico, poste de 7 m', 1, 42.2, 365, 185),
    tipo('bi', 'Bifásico, poste de 7 m', 2, 47.8, 365, 225),
    tipo('tri', 'Trifásico, poste de 7 m', 3, 47.8, 365, 225),
    tipo('tri_mureta', 'Trifásico em mureta, poste de 7 m', 3, 47.8, 600, 350, 'mureta'),
  ],
  tipoPadrao: 'mono',
});

export const PADRAO_ENTRADA: Familia[] = [FAMILIA_PADRAO_ENTRADA_ENERGIA];
