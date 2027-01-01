import type { Familia, Parametro } from '../tipos.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { familiaAparelho, ligacaoDe } from './coberturaApoio.ts';
import { CELULAS, corposPlacaFotovoltaica, SAIDA_CC, SAIDA_TERRA } from './coberturaFotovoltaicoCorpos.ts';
import { FAMILIA_INVERSOR_SOLAR } from './coberturaFotovoltaicoInversor.ts';
import { comprimento, derivado, enumerado, inteiro } from './novosApoio.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Energia solar fotovoltaica: arranjo de módulos (uma peça só, de 1 × 1 até 6 × 3) e inversor de parede. As medidas do módulo são de
 * fichas técnicas publicadas; L × P × A é o módulo, como na ficha; o tamanho do arranjo sai das
 * colunas e das fileiras (`larguraTotal`, `subida`, `alturaTotal`).
 */

const numero = (id: string, nome: string, padrao: number, min: number, max: number, passo: number): Parametro => ({
  id, nome, tipo: 'numero', escopo: 'tipo', padrao, min, max, passo, grupo: 'Elétrica',
});

/** Planta: contorno do arranjo visto de cima, um retângulo por módulo e a faixa central de cada um tracejada. */
const simbolosPlaca = (): Simbolo2D[] => {
  const y = (s: string): string => `(${s}) * cos(incl) - (altSup + A) * sin(incl)`;
  const x1 = 'larguraTotal - sobra';
  const extra = (id: string, quando: string, primitivos: Primitivo2D[]): Simbolo2D => ({ id, nome: 'Divisão dos módulos', vistas: ['planta'], plano: 'xy', primitivos, quando });
  const vaoX = (k: number): string => `sobra + ${k} * (wm + folga) - folga / 2`;
  const vaoS = (k: number): string => `${k} * (hm + folga) - folga / 2`;
  return [
    simboloPlantaMovel([['sobra', y('0')], [x1, y('0')], [x1, y('subida')], ['sobra', y('subida')]], []),
    ...[1, 2, 3, 4, 5].map((k) => extra(`coluna${k}`, `colunas > ${k}`, [linha(vaoX(k), y('0'), vaoX(k), y('subida'))])),
    ...[1, 2].map((k) => extra(`fileira${k}`, `linhas > ${k}`, [linha('sobra', y(vaoS(k)), x1, y(vaoS(k)))])),
    ...[0, 1, 2].map((k) => extra(`meio${k}`, `ret == 1 && linhas > ${k}`, [linha('sobra', y(`hm / 2 + ${k} * (hm + folga)`), x1, y(`hm / 2 + ${k} * (hm + folga)`), true)])),
    ...[0, 1, 2, 3, 4, 5].map((k) => extra(`meioP${k}`, `ret == 0 && colunas > ${k}`, [linha(`sobra + wm / 2 + ${k} * (wm + folga)`, y('0'), `sobra + wm / 2 + ${k} * (wm + folga)`, y('subida'), true)])),
  ];
};

const PROPRIEDADES_CC = { potencia: 'potenciaTotal', tensao: 'tensaoSerie', corrente: 'corrente' } as const;

export const FAMILIA_PLACA_FOTOVOLTAICA: Familia = familiaAparelho({
  id: 'fam_placa_fotovoltaica',
  nome: 'Placa fotovoltaica',
  categoria: 'equipamento',
  disciplina: 'eletrico',
  descricao: 'Arranjo de módulos fotovoltaicos monocristalinos de meia célula, de 1 a 6 colunas e de 1 a 3 fileiras, em retrato ou paisagem. No telhado: trilhos de alumínio, grampos e ganchos para telha, paralelo à água. Na laje: triângulos de alumínio. Os módulos ficam em uma série só, com as duas pontas (MC4) na borda de baixo. CONFERIR: fixação, vento e número de séries no projeto.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura do módulo', 1134, 990, 1310, 1),
    comprimento('A', 'Espessura do módulo (moldura)', 30, 30, 40, 1),
    comprimento('P', 'Comprimento do módulo', 2278, 1640, 2400, 1),
    inteiro('colunas', 'Colunas de módulos', 3, 1, 6),
    inteiro('linhas', 'Fileiras de módulos', 1, 1, 3),
    enumerado('orient', 'Orientação do módulo', 'retrato', [['retrato', 'Retrato (em pé)'], ['paisagem', 'Paisagem (deitado)']]),
    enumerado('montagem', 'Montagem', 'telhado', [['telhado', 'Telhado, paralelo à água'], ['laje', 'Laje, sobre triângulos']]),
    { id: 'incl', nome: 'Inclinação', tipo: 'angulo', escopo: 'instancia', padrao: 18, min: 5, max: 40, passo: 1, grupo: 'Dimensões' },
    comprimento('hInst', 'Altura da base (borda de baixo)', 0, 0, 30000, 10),
    comprimento('folga', 'Espaço entre módulos', 20, 12, 50, 1),
    comprimento('altSup', 'Altura do suporte (base → moldura)', 130, 105, 300, 5),
    { id: 'celulas', nome: 'Meias células', tipo: 'enum', escopo: 'tipo', padrao: 144, grupo: 'Construção', opcoes: CELULAS.map((n) => ({ valor: n, rotulo: `${n} (6 × ${n / 6})` })) },
    enumerado('moldura', 'Cor da moldura', 'comp_aluminio', [['comp_aluminio', 'Alumínio natural'], ['comp_aco_preto_fosco', 'Preta']], 'tipo'),
    enumerado('fundo', 'Cor da folha de trás e dos vãos', 'comp_branco', [['comp_branco', 'Branca'], ['comp_aco_preto_fosco', 'Preta']], 'tipo'),
    numero('potencia', 'Potência do módulo (Wp)', 550, 250, 720, 5),
    numero('voc', 'Tensão de circuito aberto do módulo (V)', 49.8, 30, 56, 0.01),
    numero('corrente', 'Corrente de curto-circuito (A)', 14, 8, 20, 0.01),
    derivado('ret', 'Módulo em retrato (1) ou paisagem (0)', 'orient == "retrato" ? 1 : 0'),
    derivado('wm', 'Largura ocupada por módulo', 'ret == 1 ? L : P'),
    derivado('hm', 'Subida ocupada por módulo', 'ret == 1 ? P : L'),
    derivado('sobra', 'Sobra do trilho em cada ponta', '60'),
    derivado('larguraTotal', 'Largura do arranjo (com os trilhos)', '2 * sobra + colunas * wm + (colunas - 1) * folga'),
    derivado('subida', 'Comprimento do arranjo na água', 'linhas * hm + (linhas - 1) * folga'),
    derivado('alturaTotal', 'Altura do arranjo', 'subida * sin(incl) + (altSup + A) * cos(incl)'),
    derivado('apoios', 'Ganchos por trilho ou triângulos', 'max(2, ceil((larguraTotal - 480) / 1300) + 1)'),
    derivado('passoV', 'Passo das meias células', '(P - 68) / (celulas / 6)'),
    derivado('potenciaTotal', 'Potência do arranjo (Wp)', 'potencia * colunas * linhas'),
    derivado('tensaoSerie', 'Tensão de circuito aberto da série (V)', 'voc * colunas * linhas'),
  ],
  corpos: corposPlacaFotovoltaica(),
  ligacoes: [
    ligacaoDe('cc_positivo', 'Saída CC: polo positivo (MC4)', 'eletrica_forca', 'Fotovoltaico CC', 'saida', SAIDA_CC.positivo, ['0', '0 - cos(incl)', '0 - sin(incl)'], '6', { propriedades: PROPRIEDADES_CC }),
    ligacaoDe('cc_negativo', 'Saída CC: polo negativo (MC4)', 'eletrica_forca', 'Fotovoltaico CC', 'saida', SAIDA_CC.negativo, ['0', '0 - cos(incl)', '0 - sin(incl)'], '6', { propriedades: PROPRIEDADES_CC }),
    ligacaoDe('eletroduto', 'Eletroduto de descida dos cabos CC', 'eletroduto', 'Eletrodutos', 'saida', [`(${SAIDA_CC.positivo[0]} + ${SAIDA_CC.negativo[0]}) / 2`, SAIDA_CC.positivo[1], SAIDA_CC.positivo[2]], ['0', '0 - cos(incl)', '0 - sin(incl)'], '32'),
    ligacaoDe('terra', 'Aterramento do trilho e das molduras', 'eletrica_forca', 'Aterramento', 'ambos', SAIDA_TERRA, ['0', '0 - cos(incl)', '0 - sin(incl)'], '7'),
  ],
  simbolos: simbolosPlaca(),
  ifc: { classe: 'IFCSOLARDEVICE', tipoPredefinido: 'SOLARPANEL' },
  verificacoes: [
    { id: 'serieLonga', severidade: 'aviso', condicao: 'tensaoSerie > 550', mensagem: 'Tensão da série acima de 550 V: confira o limite do inversor ou divida o arranjo em duas séries.' },
    { id: 'trianguloAlto', severidade: 'aviso', condicao: 'montagem == "laje" && alturaTotal > 1800', mensagem: 'Triângulo alto: confira vento, lastro e fixação com o responsável pela estrutura.' },
  ],
  tipos: [
    { id: 'm550', nome: 'Módulo 550 W, 144 meias células (2278 × 1134 × 30)', valores: { P: 2278, L: 1134, A: 30, celulas: 144, potencia: 550, voc: 49.8, corrente: 14, moldura: 'comp_aluminio', fundo: 'comp_branco' } },
    { id: 'm435', nome: 'Módulo 435 W, 108 meias células (1722 × 1134 × 30)', valores: { P: 1722, L: 1134, A: 30, celulas: 108, potencia: 435, voc: 39.33, corrente: 14.22, moldura: 'comp_aluminio', fundo: 'comp_branco' } },
    { id: 'm440', nome: 'Módulo 440 W, 108 meias células, todo preto (1762 × 1134 × 30)', valores: { P: 1762, L: 1134, A: 30, celulas: 108, potencia: 440, voc: 39.57, corrente: 14.08, moldura: 'comp_aco_preto_fosco', fundo: 'comp_aco_preto_fosco' } },
  ],
  tipoPadrao: 'm550',
});

export const FOTOVOLTAICO: Familia[] = [FAMILIA_PLACA_FOTOVOLTAICA, FAMILIA_INVERSOR_SOLAR];
