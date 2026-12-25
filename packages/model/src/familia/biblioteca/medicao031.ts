import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { dimensao, familiaEletrica, ligacaoEletrica } from './eletricaApoio.ts';
import { diametroEntradaEletroduto } from './eletricaEntradas.ts';
import { alturaInstalacao } from './pecasEletricasApoio.ts';
import { derivado, enumerado, inteiro } from './novosApoio.ts';
import {
  corposCaixaInspecaoAterramento031,
  corposCaixaMedicao031,
  corposCaixaPassagemEntrada031,
  corposDisjuntorEntrada031,
} from './medicaoCaixasCorpos031.ts';
import {
  corposCurvaEntrada031,
  corposHasteAterramento031,
  corposPontaleteEntrada031,
  corposPonteiraEntrada031,
} from './medicaoEquipCorpos031.ts';
import {
  simboloCaixaAterramento031,
  simboloCaixaMedicao031,
  simboloCaixaPassagemEntrada031,
  simboloCurvaEntrada031,
  simboloDisjuntorEntrada031,
  simboloHasteAterramento031,
  simboloPontaleteEntrada031,
  simboloPonteiraEntrada031,
} from './medicaoSimbolos031.ts';

/*
 * Entrada de energia e medição (ficha elet-medicao): caixa de medição (monofásica/bifásica/trifásica, sobrepor ou
 * embutir), disjuntor de entrada, caixa de inspeção de aterramento, haste de aterramento, pontalete, curva e ponteira
 * de entrada e caixa de passagem de entrada. Medidas típicas de mercado (conferir), sempre editáveis em L, A, P e hInst.
 * Disciplina `eletrico`; categorias e classes IFC já existentes no programa; sem nomes de fabricante ou norma.
 */

function numeroInstancia(id: string, nome: string, padrao: number, min: number, max: number, passo: number, grupo = 'Geometria'): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'instancia', padrao, min, max, passo, grupo };
}

function ligacaoMedicao(id: string, nome: string, dominio: Ligacao['dominio'], posicao: Ligacao['posicao'], direcao: Ligacao['direcao'], diametro: string, fluxo: Ligacao['fluxo'] = 'ambos'): Ligacao {
  return ligacaoEletrica(id, nome, dominio, posicao, direcao, { diametro, fluxo });
}

function tiposPadrao(nome: string, valores: Record<string, number | string>): Tipo[] {
  return [{ id: 'padrao', nome, valores }];
}

/** Parâmetros extras do quadro geral de baixa tensão (QGBT); os parâmetros base continuam os da família antiga. */
export const PARAMETROS_QGBT_031: Parametro[] = [
  numeroInstancia('e', 'Espessura da chapa, CONFERIR', 3, 1, 10, 0.5),
  inteiro('qtdDisjuntores', 'Quantidade de disjuntores gerais', 4, 1, 8),
  numeroInstancia('correnteGeral', 'Corrente geral (A), CONFERIR', 100, 16, 400, 1, 'Elétrica'),
  derivado('passoDisj', 'Passo entre disjuntores gerais', '(L - 160) / qtdDisjuntores'),
  derivado('larguraDisj', 'Largura do disjuntor geral', 'min(100, passoDisj - 16)'),
];

/** Ligações do medidor eletrônico (mesmos ids da família antiga, agora nos bornes e faces reais do aparelho). */
export function ligacoesMedidor031(): Ligacao[] {
  const dE = diametroEntradaEletroduto();
  return [
    { ...ligacaoMedicao('forca', 'Ponto de força (bornes)', 'eletrica_forca', ['L / 2', '0 - P * 0.25', 'hInst'], ['0', '0', '-1'], 'De'), propriedades: { potencia: 'potencia', tensao: 'tensao' } },
    ligacaoMedicao('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L * 0.3', '0 - P / 2', 'hInst'], ['0', '0', '-1'], dE),
    ligacaoMedicao('eletroduto_esq', 'Entrada de eletroduto: esquerda', 'eletroduto', ['0', '0 - P / 2', 'hInst + A / 2'], ['-1', '0', '0'], dE),
    ligacaoMedicao('eletroduto_dir', 'Entrada de eletroduto: direita', 'eletroduto', ['L', '0 - P / 2', 'hInst + A / 2'], ['1', '0', '0'], dE),
    ligacaoMedicao('eletroduto_topo', 'Entrada de eletroduto: topo', 'eletroduto', ['L / 2', '0 - P / 2', 'hInst + A'], ['0', '0', '1'], dE),
    ligacaoMedicao('eletroduto_base', 'Entrada de eletroduto: base', 'eletroduto', ['L * 0.7', '0 - P / 2', 'hInst'], ['0', '0', '-1'], dE),
  ];
}

/** Parâmetros comuns da caixa de medição (ficha elet-medicao). */
const PARAMS_CAIXA_MEDICAO: Parametro[] = [
  dimensao('L', 'Largura', 420, 2000),
  dimensao('A', 'Altura', 260, 1500),
  dimensao('P', 'Profundidade', 140, 600),
  alturaInstalacao(1100, 4000),
  numeroInstancia('e', 'Espessura da chapa, CONFERIR', 3, 1, 10, 0.5),
  numeroInstancia('dEntrada', 'Diâmetro das entradas (mm), CONFERIR', 32, 16, 60, 1, 'Bitola'),
  inteiro('fases', 'Número de fases', 1, 1, 3),
  enumerado('montagem', 'Montagem', 'sobrepor', [['sobrepor', 'Sobrepor'], ['embutir', 'Embutir']]),
  derivado('yFront', 'Face frontal (Y)', 'montagem == "sobrepor" ? 0 - P : 0'),
  derivado('z0', 'Base do corpo (Z)', 'hInst + 2'),
];

const TIPOS_CAIXA_MEDICAO: Tipo[] = [
  { id: 'mono', nome: 'Monofásica 420 × 260 × 140', valores: { L: 420, A: 260, P: 140, hInst: 1100, e: 3, dEntrada: 32, fases: 1, montagem: 'sobrepor' } },
  { id: 'bi', nome: 'Bifásica 420 × 260 × 140', valores: { L: 420, A: 260, P: 140, hInst: 1100, e: 3, dEntrada: 32, fases: 2, montagem: 'sobrepor' } },
  { id: 'tri', nome: 'Trifásica 420 × 260 × 140', valores: { L: 420, A: 260, P: 140, hInst: 1100, e: 3, dEntrada: 32, fases: 3, montagem: 'sobrepor' } },
];

function ligacoesCaixaMedicao(): Ligacao[] {
  const d = 'dEntrada';
  return [
    ligacaoMedicao('entrada_topo_1', 'Entrada de eletroduto pelo topo 1', 'eletroduto', ['L * 0.3', 'yFront + P / 2', 'z0 + A'], ['0', '0', '1'], d),
    ligacaoMedicao('entrada_topo_2', 'Entrada de eletroduto pelo topo 2', 'eletroduto', ['L * 0.75', 'yFront + P / 2', 'z0 + A'], ['0', '0', '1'], d),
    ligacaoMedicao('saida_base_1', 'Saída de eletroduto pela base 1', 'eletroduto', ['L * 0.3', 'yFront + P / 2', 'hInst'], ['0', '0', '-1'], d),
    ligacaoMedicao('saida_base_2', 'Saída de eletroduto pela base 2', 'eletroduto', ['L * 0.75', 'yFront + P / 2', 'hInst'], ['0', '0', '-1'], d),
    ligacaoMedicao('nocaute_esq_1', 'Knockout lateral esquerdo 1', 'eletroduto', ['0', 'yFront + P / 2', 'z0 + A * 0.32'], ['-1', '0', '0'], d),
    ligacaoMedicao('nocaute_esq_2', 'Knockout lateral esquerdo 2', 'eletroduto', ['0', 'yFront + P / 2', 'z0 + A * 0.68'], ['-1', '0', '0'], d),
    ligacaoMedicao('nocaute_dir_1', 'Knockout lateral direito 1', 'eletroduto', ['L', 'yFront + P / 2', 'z0 + A * 0.32'], ['1', '0', '0'], d),
    ligacaoMedicao('nocaute_dir_2', 'Knockout lateral direito 2', 'eletroduto', ['L', 'yFront + P / 2', 'z0 + A * 0.68'], ['1', '0', '0'], d),
  ];
}

export const FAMILIA_CAIXA_MEDICAO: Familia = familiaEletrica({
  id: 'fam_caixa_medicao',
  nome: 'Caixa de medição',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Caixa de medição de sobrepor ou embutir em muro/pilar, monofásica, bifásica ou trifásica (420 × 260 × 140 mm típicos, editáveis, conferir): corpo de chapa galvanizada, porta com visor transparente, moldura, fecho, dobradiças, barramento interno, entradas de eletroduto por cima e saída por baixo, knockouts em relevo nas laterais. Altura de instalação hInst editável na instância (1,10 m padrão).',
  hospedagem: 'parede',
  parametros: PARAMS_CAIXA_MEDICAO,
  corpos: corposCaixaMedicao031(),
  ligacoes: ligacoesCaixaMedicao(),
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  tipos: TIPOS_CAIXA_MEDICAO,
  tipoPadrao: 'mono',
  simbolos: [simboloCaixaMedicao031()],
});

const PARAMS_DISJUNTOR_ENTRADA: Parametro[] = [
  dimensao('L', 'Largura', 36, 300),
  dimensao('A', 'Altura', 83, 400),
  dimensao('P', 'Profundidade', 70, 250),
  alturaInstalacao(1100, 4000),
  inteiro('polos', 'Número de polos', 2, 1, 4),
  numeroInstancia('correnteNominal', 'Corrente nominal (A), CONFERIR', 63, 6, 400, 1, 'Elétrica'),
  numeroInstancia('dCabo', 'Diâmetro do cabo (mm), CONFERIR', 10, 1, 60, 0.5, 'Bitola'),
  numeroInstancia('dEletroduto', 'Diâmetro do eletroduto (mm), CONFERIR', 25, 10, 80, 1, 'Bitola'),
];

const TIPOS_DISJUNTOR_ENTRADA: Tipo[] = [
  { id: 'mono', nome: 'Monopolar 18 × 83 × 70', valores: { L: 18, A: 83, P: 70, hInst: 1100, polos: 1, correnteNominal: 63, dCabo: 10, dEletroduto: 25 } },
  { id: 'bi', nome: 'Bipolar 36 × 83 × 70', valores: { L: 36, A: 83, P: 70, hInst: 1100, polos: 2, correnteNominal: 63, dCabo: 10, dEletroduto: 25 } },
  { id: 'tri', nome: 'Tripolar 54 × 83 × 70', valores: { L: 54, A: 83, P: 70, hInst: 1100, polos: 3, correnteNominal: 63, dCabo: 10, dEletroduto: 25 } },
];

export const FAMILIA_DISJUNTOR_ENTRADA: Familia = familiaEletrica({
  id: 'fam_disjuntor_entrada',
  nome: 'Disjuntor de entrada',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Disjuntor de entrada para a caixa de medição, em corpo termoplástico branco (monopolar, bipolar ou tripolar; 18, 36 ou 54 mm de largura, 83 mm de altura e 70 mm de profundidade típicos, conferir), com moldura frontal, alavanca escura e bornes de latão no topo e na base. Entradas de eletroduto e cabo no topo e na base. Altura de instalação hInst editável (1,10 m padrão).',
  hospedagem: 'parede',
  parametros: PARAMS_DISJUNTOR_ENTRADA,
  corpos: corposDisjuntorEntrada031(),
  ligacoes: [
    ligacaoMedicao('eletroduto_topo', 'Entrada de eletroduto pelo topo', 'eletroduto', ['L / 2', '0 - P / 2', 'hInst + A'], ['0', '0', '1'], 'dEletroduto'),
    ligacaoMedicao('eletroduto_base', 'Saída de eletroduto pela base', 'eletroduto', ['L / 2', '0 - P / 2', 'hInst'], ['0', '0', '-1'], 'dEletroduto'),
    ligacaoMedicao('cabo_entrada', 'Cabo de entrada (topo)', 'eletrica_forca', ['L / 2', '0', 'hInst + A * 0.88'], ['0', '1', '0'], 'dCabo'),
    ligacaoMedicao('cabo_saida', 'Cabo de saída (base)', 'eletrica_forca', ['L / 2', '0', 'hInst + A * 0.12'], ['0', '1', '0'], 'dCabo'),
  ],
  ifc: { classe: 'IFCPROTECTIVEDEVICE' },
  tipos: TIPOS_DISJUNTOR_ENTRADA,
  tipoPadrao: 'bi',
  simbolos: [simboloDisjuntorEntrada031()],
});

const PARAMS_CAIXA_INSPECAO_ATER: Parametro[] = [
  dimensao('L', 'Largura', 300, 1200),
  dimensao('A', 'Altura', 300, 1200),
  dimensao('P', 'Profundidade', 120, 500),
  alturaInstalacao(300, 4000),
  numeroInstancia('e', 'Espessura da parede, CONFERIR', 3, 1, 12, 0.5),
  numeroInstancia('dEntrada', 'Diâmetro da entrada (mm), CONFERIR', 25, 10, 80, 1, 'Bitola'),
  numeroInstancia('dCabo', 'Diâmetro do cabo de terra (mm), CONFERIR', 10, 1, 40, 0.5, 'Bitola'),
];

export const FAMILIA_CAIXA_INSPECAO_ATER: Familia = familiaEletrica({
  id: 'fam_caixa_inspecao_aterramento',
  nome: 'Caixa de inspeção de aterramento',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Caixa de inspeção de aterramento em PVC cinza (300 × 300 × 120 mm típicos, editáveis, conferir), com tampa parafusada, puxador, barra de cobre interna e conector da haste. Entrada de eletroduto na base e nas laterais e saída do cabo de terra na base. Altura de instalação hInst editável (0,30 m padrão).',
  hospedagem: 'parede',
  parametros: PARAMS_CAIXA_INSPECAO_ATER,
  corpos: corposCaixaInspecaoAterramento031(),
  ligacoes: [
    ligacaoMedicao('eletroduto_base', 'Entrada de eletroduto pela base', 'eletroduto', ['L / 2', 'P / 2', 'hInst'], ['0', '0', '-1'], 'dEntrada'),
    ligacaoMedicao('cabo_terra', 'Cabo de terra para a haste', 'eletrica_forca', ['L * 0.35', 'P / 2', 'hInst'], ['0', '0', '-1'], 'dCabo'),
    ligacaoMedicao('eletroduto_esq', 'Entrada de eletroduto pela esquerda', 'eletroduto', ['0', 'P / 2', 'hInst + A / 2'], ['-1', '0', '0'], 'dEntrada'),
    ligacaoMedicao('eletroduto_dir', 'Entrada de eletroduto pela direita', 'eletroduto', ['L', 'P / 2', 'hInst + A / 2'], ['1', '0', '0'], 'dEntrada'),
  ],
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposPadrao('300 × 300 × 120', { L: 300, A: 300, P: 120, hInst: 300, e: 3, dEntrada: 25, dCabo: 10 }),
  tipoPadrao: 'padrao',
  simbolos: [simboloCaixaAterramento031()],
});

export const FAMILIA_HASTE_ATER: Familia = familiaEletrica({
  id: 'fam_haste_aterramento',
  nome: 'Haste de aterramento',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Haste de aterramento vertical de cobre com 2,40 m de comprimento e 16 mm de diâmetro típicos (editáveis, conferir): ponta cônica na base, haste cilíndrica e conector de latão com tampa no topo, onde chegam o cabo de terra e o eletroduto de proteção. Eixo vertical em Z, base no piso do nível.',
  hospedagem: 'nivel',
  parametros: [
    dimensao('L', 'Diâmetro da haste (mm)', 16, 80),
    dimensao('A', 'Comprimento da haste (mm)', 2400, 6000),
    dimensao('P', 'Profundidade (diâmetro, mm)', 16, 80),
    numeroInstancia('dCabo', 'Diâmetro do cabo de terra (mm), CONFERIR', 10, 1, 40, 0.5, 'Bitola'),
    numeroInstancia('dEletroduto', 'Diâmetro do eletroduto (mm), CONFERIR', 25, 10, 80, 1, 'Bitola'),
  ],
  corpos: corposHasteAterramento031(),
  ligacoes: [
    ligacaoMedicao('cabo', 'Cabo de aterramento (conector do topo)', 'eletrica_forca', ['L / 2 - L * 0.3', 'P / 2', 'A'], ['0', '0', '1'], 'dCabo'),
    ligacaoMedicao('eletroduto', 'Eletroduto de proteção do topo', 'eletroduto', ['L / 2 + L * 0.3', 'P / 2', 'A'], ['0', '0', '1'], 'dEletroduto'),
  ],
  ifc: { classe: 'IFCPROTECTIVEDEVICE', tipoPredefinido: 'USERDEFINED' },
  tipos: tiposPadrao('2,4 m · 16 mm', { L: 16, A: 2400, P: 16, dCabo: 10, dEletroduto: 25 }),
  tipoPadrao: 'padrao',
  simbolos: [simboloHasteAterramento031()],
});

export const FAMILIA_CAIXA_PASSAGEM_ENTRADA: Familia = familiaEletrica({
  id: 'fam_caixa_passagem_entrada',
  nome: 'Caixa de passagem de entrada',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Caixa de passagem de entrada em PVC cinza, de sobrepor (100, 150 ou 200 mm, 150 mm padrão, profundidade 60 mm típicos, conferir): fundo em y = 0 na parede, corpo para −Y, tampa chanfrada com quatro parafusos, entradas de eletroduto no topo, na base, nas laterais e no fundo, com knockouts em relevo. Altura de instalação hInst editável (2,00 m padrão).',
  hospedagem: 'parede',
  parametros: [
    dimensao('L', 'Largura', 150, 600),
    dimensao('A', 'Altura', 150, 600),
    dimensao('P', 'Profundidade', 60, 300),
    alturaInstalacao(2000, 4000),
    numeroInstancia('e', 'Espessura da parede, CONFERIR', 3, 1, 12, 0.5),
    numeroInstancia('dEntrada', 'Diâmetro das entradas (mm), CONFERIR', 32, 16, 60, 1, 'Bitola'),
  ],
  corpos: corposCaixaPassagemEntrada031(),
  ligacoes: [
    ligacaoMedicao('entrada_topo_1', 'Entrada de eletroduto pelo topo 1', 'eletroduto', ['L * 0.3', '0 - P / 2', 'hInst + A'], ['0', '0', '1'], 'dEntrada'),
    ligacaoMedicao('entrada_topo_2', 'Entrada de eletroduto pelo topo 2', 'eletroduto', ['L * 0.7', '0 - P / 2', 'hInst + A'], ['0', '0', '1'], 'dEntrada'),
    ligacaoMedicao('saida_base_1', 'Saída de eletroduto pela base 1', 'eletroduto', ['L * 0.3', '0 - P / 2', 'hInst'], ['0', '0', '-1'], 'dEntrada'),
    ligacaoMedicao('saida_base_2', 'Saída de eletroduto pela base 2', 'eletroduto', ['L * 0.7', '0 - P / 2', 'hInst'], ['0', '0', '-1'], 'dEntrada'),
    ligacaoMedicao('entrada_esq', 'Entrada de eletroduto pela esquerda', 'eletroduto', ['0', '0 - P / 2', 'hInst + A / 2'], ['-1', '0', '0'], 'dEntrada'),
    ligacaoMedicao('entrada_dir', 'Entrada de eletroduto pela direita', 'eletroduto', ['L', '0 - P / 2', 'hInst + A / 2'], ['1', '0', '0'], 'dEntrada'),
    ligacaoMedicao('entrada_fundo', 'Entrada de eletroduto pelo fundo', 'eletroduto', ['L / 2', '0', 'hInst + A / 2'], ['0', '1', '0'], 'dEntrada'),
  ],
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: [
    { id: 'cp100', nome: '100 × 100 × 60', valores: { L: 100, A: 100, P: 60, hInst: 2000, e: 3, dEntrada: 32 } },
    { id: 'cp150', nome: '150 × 150 × 60', valores: { L: 150, A: 150, P: 60, hInst: 2000, e: 3, dEntrada: 32 } },
    { id: 'cp200', nome: '200 × 200 × 60', valores: { L: 200, A: 200, P: 60, hInst: 2000, e: 3, dEntrada: 32 } },
  ],
  tipoPadrao: 'cp150',
  simbolos: [simboloCaixaPassagemEntrada031()],
});

export const FAMILIA_PONTALETE_ENTRADA: Familia = familiaEletrica({
  id: 'fam_eletroduto_entrada_pontalete',
  nome: 'Pontalete de entrada',
  categoria: 'eletroduto',
  descricao:
    'Pontalete de entrada em eletroduto rígido de PVC cinza, vertical (40 mm de diâmetro e 1,50 m de altura típicos, editáveis, conferir), com abraçadeira metálica. Ligações de eletroduto nas duas pontas (base e topo), no eixo vertical.',
  hospedagem: 'nivel',
  parametros: [
    dimensao('L', 'Diâmetro externo', 40, 200),
    dimensao('A', 'Altura', 1500, 6000),
    dimensao('P', 'Profundidade (diâmetro externo)', 40, 200),
    numeroInstancia('e', 'Espessura da parede, CONFERIR', 2.5, 1, 10, 0.5),
  ],
  corpos: corposPontaleteEntrada031(),
  ligacoes: [
    ligacaoMedicao('base', 'Ponta da base', 'eletroduto', ['L / 2', 'P / 2', '0'], ['0', '0', '-1'], 'L'),
    ligacaoMedicao('topo', 'Ponta do topo', 'eletroduto', ['L / 2', 'P / 2', 'A'], ['0', '0', '1'], 'L'),
  ],
  ifc: { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CONDUITSEGMENT' },
  tipos: tiposPadrao('40 mm · 1,5 m', { L: 40, A: 1500, P: 40, e: 2.5 }),
  tipoPadrao: 'padrao',
  simbolos: [simboloPontaleteEntrada031()],
});

export const FAMILIA_CURVA_ENTRADA: Familia = familiaEletrica({
  id: 'fam_eletroduto_entrada_curva',
  nome: 'Curva de entrada do eletroduto',
  categoria: 'eletroduto',
  descricao:
    'Curva de 90° do eletroduto de entrada em PVC cinza (diâmetro 40 mm, raio de curva 150 mm típicos, editáveis, conferir), varrida pelo anel do tubo no plano XZ. Ligações de eletroduto nas duas pontas: base em (0, 0, 0) e saída em (Rc, 0, Rc).',
  hospedagem: 'nivel',
  parametros: [
    dimensao('L', 'Largura nominal', 170, 600),
    dimensao('A', 'Altura nominal', 170, 600),
    dimensao('P', 'Diâmetro externo', 40, 200),
    numeroInstancia('Rc', 'Raio de curva', 150, 30, 600, 1, 'Geometria'),
    numeroInstancia('e', 'Espessura da parede, CONFERIR', 2.5, 1, 10, 0.5),
  ],
  corpos: corposCurvaEntrada031(),
  ligacoes: [
    ligacaoMedicao('a', 'Ponta A (base)', 'eletroduto', ['0', '0', '0'], ['0', '0', '-1'], 'P'),
    ligacaoMedicao('b', 'Ponta B (saída)', 'eletroduto', ['Rc', '0', 'Rc'], ['1', '0', '0'], 'P'),
  ],
  ifc: { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' },
  tipos: tiposPadrao('40 mm · Rc 150', { L: 170, A: 170, P: 40, Rc: 150, e: 2.5 }),
  tipoPadrao: 'padrao',
  simbolos: [simboloCurvaEntrada031()],
});

export const FAMILIA_PONTEIRA_ENTRADA: Familia = familiaEletrica({
  id: 'fam_eletroduto_entrada_ponteira',
  nome: 'Ponteira de entrada',
  categoria: 'eletroduto',
  descricao:
    'Ponteira de entrada em PVC cinza para o topo do pontalete (40 × 120 mm típicos, editáveis, conferir): tubo vertical, tampa arredondada, aro de reforço e bico lateral de saída do cabo. Ligação de eletroduto na base e saída de cabo no bico.',
  hospedagem: 'nivel',
  parametros: [
    dimensao('L', 'Diâmetro externo', 40, 200),
    dimensao('A', 'Altura', 120, 600),
    dimensao('P', 'Profundidade (diâmetro externo)', 40, 200),
    numeroInstancia('e', 'Espessura da parede, CONFERIR', 2.5, 1, 10, 0.5),
    numeroInstancia('dCabo', 'Diâmetro do cabo (mm), CONFERIR', 10, 1, 60, 0.5, 'Bitola'),
  ],
  corpos: corposPonteiraEntrada031(),
  ligacoes: [
    ligacaoMedicao('base', 'Entrada de eletroduto pela base', 'eletroduto', ['L / 2', 'P / 2', '0'], ['0', '0', '-1'], 'L'),
    ligacaoMedicao('cabo_saida', 'Saída do cabo pelo bico lateral', 'eletrica_forca', ['L / 2', '0', 'A * 0.48'], ['0', '-1', '0'], 'dCabo'),
  ],
  ifc: { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'NOTDEFINED' },
  tipos: tiposPadrao('40 × 120 mm', { L: 40, A: 120, P: 40, e: 2.5, dCabo: 10 }),
  tipoPadrao: 'padrao',
  simbolos: [simboloPonteiraEntrada031()],
});

/** Famílias novas de entrada de energia e medição (ficha elet-medicao). */
export const MEDICAO_ELETRICA_031: Familia[] = [
  FAMILIA_CAIXA_MEDICAO,
  FAMILIA_DISJUNTOR_ENTRADA,
  FAMILIA_CAIXA_INSPECAO_ATER,
  FAMILIA_HASTE_ATER,
  FAMILIA_PONTALETE_ENTRADA,
  FAMILIA_CURVA_ENTRADA,
  FAMILIA_PONTEIRA_ENTRADA,
  FAMILIA_CAIXA_PASSAGEM_ENTRADA,
];
