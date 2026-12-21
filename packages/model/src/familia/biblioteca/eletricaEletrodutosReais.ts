/* eslint-disable max-lines -- geometria paramétrica das famílias reais de eletrodutos, conexões e acessórios da ficha em coesão. */
import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import {
  anel,
  corpo,
  dimLivre,
  DNS_ELE_REAL,
  familiaReal,
  inteiroParam,
  lig,
  MAT_ACO_GALV,
  MAT_PVC_AMARELO,
  MAT_PVC_CINZA,
  MAT_PVC_LARANJA,
  MAT_PVC_PRETO,
  numeroParam,
  paramDe,
  paramDn,
  paramDn2,
  paramE,
  perfilCorrugado,
  simboloCaixa,
  simboloRedondo,
  TABELA_DI_CORR_AMARELO,
  TABELA_DI_CORR_LARANJA,
  TABELA_E_CORR_AMARELO,
  TABELA_E_CORR_LARANJA,
  tiposDnValores,
  buscaTabela,
} from './eletricaReais031Apoio.ts';
import { derivado } from './novosApoio.ts';

const IFC_TUBO = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CONDUITSEGMENT' } as const;
const IFC_CONEXAO = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'NOTDEFINED' } as const;
const IFC_CURVA = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' } as const;
const IFC_REDUCAO = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'TRANSITION' } as const;
const IFC_TE = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'TEE' } as const;

/** Medidas nominais de PVC/conduíte rígido (mm), valores típicos de mercado (conferir). */
function parametrosRigido(): Parametro[] {
  return [
    paramDn(),
    paramDe(),
    paramE(),
    { id: 'Lu', nome: 'Comprimento da luva de ponta', tipo: 'numero', escopo: 'tipo', padrao: 0, formula: 'min(1.6 * DN, L / 4)', min: 0, grupo: 'Dimensões' },
    dimLivre('L', 'Comprimento', 1000, 50, 6000),
    dimLivre('A', 'Altura (diâmetro externo)', 20),
    dimLivre('P', 'Profundidade (diâmetro externo)', 20),
  ];
}

function medidasDn(dn: number): { L: number; A: number; P: number } {
  return { L: 1000, A: dn, P: dn };
}

/** Fábrica dos eletrodutos rígidos reais: tubo oco com luvas visíveis nas duas pontas. */
function eletrodutoRigido(id: string, nome: string, descricao: string, material: string): Familia {
  const corpos: Corpo[] = [
    corpo('tubo', 'Eletroduto', 'tubo', { tipo: 'extrusao', perfil: anel('De', 'De - 2 * e'), comprimento: 'L' }, ['0', '0', '0'], material),
    corpo('luvaA', 'Luva de ponta A', 'conexao', { tipo: 'extrusao', perfil: anel('De + 4', 'De'), comprimento: 'Lu' }, ['0', '0', '0'], material),
    corpo('luvaB', 'Luva de ponta B', 'conexao', { tipo: 'extrusao', perfil: anel('De + 4', 'De'), comprimento: 'Lu' }, ['0', '0', 'L - Lu'], material),
  ];
  return familiaReal({
    id,
    nome,
    descricao,
    parametros: parametrosRigido(),
    corpos,
    ligacoes: [
      lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
      lig('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    ],
    ifc: IFC_TUBO,
    tipos: tiposDnValores(DNS_ELE_REAL, medidasDn),
    tipoPadrao: 'dn20',
    simbolos: [simboloRedondo('Eletroduto rígido (planta)', 'De / 2')],
  });
}

export const FAMILIA_ELETRODUTO_PVC_CINZA = eletrodutoRigido(
  'fam_eletroduto_rigido_pvc_cinza',
  'Eletroduto rígido de PVC cinza',
  'Eletroduto rígido de PVC cinza claro, DN 20/25/32, com seção anelar, comprimento L e luvas de ponta visíveis. Duas pontas de ligação de eletroduto.',
  MAT_PVC_CINZA,
);

export const FAMILIA_ELETRODUTO_PVC_PRETO = eletrodutoRigido(
  'fam_eletroduto_rigido_pvc_preto',
  'Eletroduto rígido de PVC preto',
  'Eletroduto rígido de PVC preto, DN 20/25/32, com seção anelar, comprimento L e luvas de ponta visíveis. Duas pontas de ligação de eletroduto.',
  MAT_PVC_PRETO,
);

export const FAMILIA_ELETRODUTO_ACO = eletrodutoRigido(
  'fam_eletroduto_rigido_aco',
  'Eletroduto rígido de aço galvanizado',
  'Eletroduto rígido de aço galvanizado cinza metálico, DN 20/25/32, com seção anelar, comprimento L e luvas de ponta visíveis. Duas pontas de ligação de eletroduto.',
  MAT_ACO_GALV,
);

/** Fábrica de um eletroduto corrugado real (parede ondulada senoidal visível ao longo de L). */
function eletrodutoCorrugado(
  id: string,
  nome: string,
  descricao: string,
  material: string,
  di: ReadonlyArray<readonly [number, number]>,
  esp: ReadonlyArray<readonly [number, number]>,
): Familia {
  const parametros: Parametro[] = [
    paramDn(),
    paramDe(),
    { id: 'Di', nome: 'Diâmetro interno', tipo: 'numero', escopo: 'tipo', padrao: 0, formula: buscaTabela('DN', di), min: 0, grupo: 'Dimensões' },
    paramE(esp),
    numeroParam('amp', 'Amplitude da ondulação (mm)', 0.8, 0.1, 0.8, 0.1, 'tipo'),
    inteiroParam('nOndas', 'Ondulações ao longo do comprimento', 8, 2, 32, 'tipo'),
    dimLivre('L', 'Comprimento', 1000, 50, 6000),
    dimLivre('A', 'Altura (diâmetro externo)', 20),
    dimLivre('P', 'Profundidade (diâmetro externo)', 20),
  ];
  return familiaReal({
    id,
    nome,
    descricao,
    parametros,
    corpos: [
      corpo(
        'tubo',
        'Corrugado ondulado',
        'tubo',
        { tipo: 'revolucao', perfil: perfilCorrugado('L', 'nOndas', 'amp', 'De', 'e', 32), angulo: '360', segmentos: '16' },
        ['0', '0', '0'],
        material,
      ),
    ],
    ligacoes: [
      lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De', { flexivel: true, encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
      lig('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1'], 'De', { flexivel: true, encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    ],
    ifc: IFC_TUBO,
    tipos: tiposDnValores(DNS_ELE_REAL, medidasDn, () => ({ amp: 0.8, nOndas: 8 })),
    tipoPadrao: 'dn20',
    simbolos: [
      simboloRedondo('Eletroduto corrugado (planta)', 'De / 2', [{ tipo: 'circulo', centro: ['0', '0'], raio: 'De / 2 - e' }]),
    ],
  });
}

export const FAMILIA_CORRUGADO_AMARELO_REAL = eletrodutoCorrugado(
  'fam_eletroduto_corrugado_amarelo_real',
  'Eletroduto corrugado amarelo ondulado',
  'Eletroduto flexível corrugado amarelo, DN 20/25/32, com cristas onduladas visíveis (parede em perfil senoidal girado) e pontas flexíveis. Valor típico de mercado (conferir).',
  MAT_PVC_AMARELO,
  TABELA_DI_CORR_AMARELO,
  TABELA_E_CORR_AMARELO,
);

export const FAMILIA_CORRUGADO_LARANJA_REAL = eletrodutoCorrugado(
  'fam_eletroduto_corrugado_laranja_real',
  'Eletroduto corrugado laranja ondulado',
  'Eletroduto flexível corrugado laranja, DN 20/25/32, com cristas onduladas visíveis (parede em perfil senoidal girado) e pontas flexíveis. Valor típico de mercado (conferir).',
  MAT_PVC_LARANJA,
  TABELA_DI_CORR_LARANJA,
  TABELA_E_CORR_LARANJA,
);

/** Curva de 90° ou 45° real, rígida ou corrugada, com raio Rc = fatorRaio × De. */
function curvaReal(ang: 90 | 45, id: string, nome: string, material: string, corrugada = false): Familia {
  const fatorRaio = numeroParam('fatorRaio', 'Fator do raio de curva (× De)', 4.5, 2, 10, 0.1, 'tipo');
  const derivados: Parametro[] = [
    derivado('Rc', 'Raio de curva', 'fatorRaio * De'),
    ...(ang === 45 ? [derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)')] : []),
    dimLivre('L', 'Largura', ang === 90 ? 100 : 70),
    dimLivre('A', 'Altura', ang === 90 ? 100 : 70),
    dimLivre('P', 'Profundidade', 20),
  ];
  const path = ang === 90
    ? { pontos: [['0', '0', '0'], ['0', '0', 'Rc'], ['Rc', '0', 'Rc']] as Ponto3[], raios: ['Rc'], segmentosPorCurva: '10' }
    : { pontos: [['0', '0', '0'], ['0', '0', 'T45'], ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)']] as Ponto3[], raios: ['Rc'], segmentosPorCurva: '10' };
  const fim: Ponto3 = ang === 90 ? ['Rc', '0', 'Rc'] : ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)'];
  const dirFim: Ponto3 = ang === 90 ? ['1', '0', '0'] : ['sin(45)', '0', 'cos(45)'];
  const parametros = [paramDn(), paramDe(), paramE(), fatorRaio, ...derivados];
  return familiaReal({
    id,
    nome,
    descricao: `Curva de ${ang}° para eletroduto ${corrugada ? 'corrugado' : 'rígido'}, DN 20/25/32, varredura de seção anelar com raio Rc = fatorRaio × De. Ponta A na origem e ponta B no fim do arco. Valor típico de mercado (conferir).`,
    parametros,
    corpos: [
      corpo('curva', `Curva ${ang}°`, 'conexao', { tipo: 'varredura', perfil: anel('De', 'De - 2 * e'), caminho: path }, ['0', '0', '0'], material),
    ],
    ligacoes: [
      lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
      lig('b', 'Ponta B', fim, dirFim, 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    ],
    ifc: IFC_CURVA,
    tipos: tiposDnValores(DNS_ELE_REAL, (dn) => {
      const rc = 4.5 * dn;
      const t = rc * Math.tan(Math.PI / 8);
      const L = ang === 90 ? rc + dn / 2 : t * Math.SQRT1_2 + dn / 2;
      const A = ang === 90 ? rc + dn / 2 : t + t * Math.SQRT1_2 + dn / 2;
      return { L, A, P: dn };
    }),
    tipoPadrao: 'dn20',
    simbolos: [simboloCaixa('0', '-De / 2', ang === 90 ? 'Rc' : 'T45 * sin(45) + De / 2', 'De / 2')],
  });
}

export const FAMILIA_CURVA90_RIGIDA = curvaReal(90, 'fam_eletroduto_curva90_real', 'Curva 90° de eletroduto rígido', MAT_PVC_CINZA);
export const FAMILIA_CURVA45_RIGIDA = curvaReal(45, 'fam_eletroduto_curva45_real', 'Curva 45° de eletroduto rígido', MAT_PVC_CINZA);
export const FAMILIA_CURVA90_CORRUGADA = curvaReal(90, 'fam_eletroduto_corrugado_curva90', 'Curva 90° de eletroduto corrugado', MAT_PVC_AMARELO, true);
export const FAMILIA_CURVA45_CORRUGADA = curvaReal(45, 'fam_eletroduto_corrugado_curva45', 'Curva 45° de eletroduto corrugado', MAT_PVC_AMARELO, true);

/** Luva de união: anel de parede grossa com batente central. */
function luvaReal(id: string, nome: string, descricao: string, material: string, comprimentoFormula: string, comprimentoPadrao: number, corrugada = false): Familia {
  const parametros: Parametro[] = [
    paramDn(),
    paramDe(),
    paramE(),
    dimLivre('L', 'Comprimento', comprimentoPadrao),
    derivado('Cm', 'Comprimento calculado', comprimentoFormula),
    dimLivre('A', 'Altura (diâmetro externo)', 26),
    dimLivre('P', 'Profundidade (diâmetro externo)', 26),
  ];
  return familiaReal({
    id,
    nome,
    descricao,
    parametros,
    corpos: [
      corpo('luva', corrugada ? 'Luva de pressão' : 'Luva', 'conexao', { tipo: 'extrusao', perfil: anel('De + 6', 'De'), comprimento: 'Cm' }, ['0', '0', '0'], material),
      corpo('batente', 'Batente central', 'conexao', { tipo: 'extrusao', perfil: anel('De + 8', 'De + 1'), comprimento: 'min(4, Cm / 4)' }, ['0', '0', 'Cm / 2 - min(4, Cm / 4) / 2'], material),
    ],
    ligacoes: [
      lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
      lig('b', 'Ponta B', ['0', '0', 'Cm'], ['0', '0', '1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    ],
    ifc: IFC_CONEXAO,
    tipos: tiposDnValores(DNS_ELE_REAL, (dn) => ({
      L: corrugada ? comprimentoPadrao : 1.6 * dn,
      A: dn + 6,
      P: dn + 6,
    })),
    tipoPadrao: 'dn20',
    simbolos: [simboloRedondo('Luva (planta)', 'De / 2 + 3')],
  });
}

export const FAMILIA_LUVA_RIGIDA = luvaReal(
  'fam_eletroduto_luva_real',
  'Luva de eletroduto rígido',
  'Luva de eletroduto rígido, DN 20/25/32: anel de parede grossa com batente central e ligação nas duas pontas. Valor típico de mercado (conferir).',
  MAT_PVC_CINZA,
  '1.6 * DN',
  40,
);

export const FAMILIA_LUVA_CORRUGADA = luvaReal(
  'fam_eletroduto_corrugado_luva',
  'Luva de pressão para eletroduto corrugado',
  'Luva de pressão para eletroduto corrugado, DN 20/25/32: manga curta de encaixe com batente central, comprimento típico de 40 mm. Valor típico de mercado (conferir).',
  MAT_PVC_AMARELO,
  '40',
  40,
  true,
);

/** Redução concêntrica do DN maior (ponta A) ao DN menor (ponta B). */
export const FAMILIA_REDUCAO_RIGIDA: Familia = familiaReal({
  id: 'fam_eletroduto_reducao_real',
  nome: 'Redução de eletroduto rígido',
  descricao: 'Redução concêntrica de eletroduto rígido do DN maior (ponta A) ao DN menor (ponta B), DN 25×20, 32×20 e 32×25, em transição de círculos. Valor típico de mercado (conferir).',
  parametros: [
    paramDn([25, 32], 25),
    paramDn2(20),
    derivado('De', 'Diâmetro externo maior', buscaTabela('DN', [[20, 20], [25, 25], [32, 32]])),
    derivado('De2', 'Diâmetro externo menor', buscaTabela('DN2', [[20, 20], [25, 25], [32, 32]])),
    paramE(),
    derivado('Lr', 'Comprimento da redução', 'De'),
    dimLivre('L', 'Largura', 25),
    dimLivre('A', 'Altura', 25),
    dimLivre('P', 'Profundidade', 25),
  ],
  corpos: [
    corpo(
      'reducao',
      'Redução',
      'conexao',
      { tipo: 'transicao', perfilA: { tipo: 'circulo', diametro: 'De', segmentos: '16' }, perfilB: { tipo: 'circulo', diametro: 'De2', segmentos: '16' }, comprimento: 'Lr' },
      ['0', '0', '0'],
      MAT_PVC_CINZA,
    ),
  ],
  ligacoes: [
    lig('a', 'Ponta A (maior)', ['0', '0', '0'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    lig('b', 'Ponta B (menor)', ['0', '0', 'Lr'], ['0', '0', '1'], 'De2', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
  ],
  ifc: IFC_REDUCAO,
  tipos: [
    { id: 'r25_20', nome: 'Redução DN 25 × 20', valores: { DN: 25, DN2: 20, L: 25, A: 25, P: 25 } },
    { id: 'r32_20', nome: 'Redução DN 32 × 20', valores: { DN: 32, DN2: 20, L: 32, A: 32, P: 32 } },
    { id: 'r32_25', nome: 'Redução DN 32 × 25', valores: { DN: 32, DN2: 25, L: 32, A: 32, P: 32 } },
  ],
  tipoPadrao: 'r25_20',
  simbolos: [simboloRedondo('Redução (planta)', 'De / 2')],
});

/** Peça curta de passagem (bucha, arruela ou conector de caixa) com anel de flange e/ou corpo roscado. */
function acessorioAnelar(d: {
  id: string;
  nome: string;
  descricao: string;
  material: string;
  comprimento: string;
  comprimentoPadrao: number;
  ext: string;
  extTipo: (dn: number) => number;
  int: string;
  corpos: (material: string) => Corpo[];
  ifc: NonNullable<Familia['ifc']>;
}): Familia {
  return familiaReal({
    id: d.id,
    nome: d.nome,
    descricao: d.descricao,
    parametros: [
      paramDn(),
      paramDe(),
      paramE(),
      dimLivre('L', 'Comprimento', d.comprimentoPadrao),
      derivado('Cm', 'Comprimento calculado', d.comprimento),
      dimLivre('A', 'Altura (diâmetro externo)', d.extTipo(20)),
      dimLivre('P', 'Profundidade (diâmetro externo)', d.extTipo(20)),
    ],
    corpos: d.corpos(d.material),
    ligacoes: [
      lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De'),
      lig('b', 'Ponta B', ['0', '0', 'Cm'], ['0', '0', '1'], 'De'),
    ],
    ifc: d.ifc,
    tipos: tiposDnValores(DNS_ELE_REAL, (dn) => ({ L: d.comprimentoPadrao, A: d.extTipo(dn), P: d.extTipo(dn) })),
    tipoPadrao: 'dn20',
    simbolos: [simboloRedondo(`${d.nome} (planta)`, 'De / 2 + 4')],
  });
}

export const FAMILIA_BUCHA: Familia = acessorioAnelar({
  id: 'fam_eletroduto_bucha',
  nome: 'Bucha para eletroduto',
  descricao: 'Bucha de fixação de eletroduto em caixa ou quadro, DN 20/25/32: anel com flange externo e corpo curto. Valor típico de mercado (conferir).',
  material: MAT_PVC_CINZA,
  comprimento: '14',
  comprimentoPadrao: 14,
  ext: 'De + 8',
  extTipo: (dn) => dn + 8,
  int: 'De',
  ifc: IFC_CONEXAO,
  corpos: (m) => [
    corpo('flange', 'Flange da bucha', 'conexao', { tipo: 'extrusao', perfil: anel('De + 8', 'De'), comprimento: '3' }, ['0', '0', '0'], m),
    corpo('corpo', 'Corpo da bucha', 'conexao', { tipo: 'extrusao', perfil: anel('De + 3', 'De'), comprimento: '11' }, ['0', '0', '3'], m),
  ],
});

export const FAMILIA_ARRUELA: Familia = acessorioAnelar({
  id: 'fam_eletroduto_arruela',
  nome: 'Arruela para eletroduto',
  descricao: 'Arruela de fixação de eletroduto em caixa ou quadro, DN 20/25/32: anel chato metálico de 2 mm. Valor típico de mercado (conferir).',
  material: MAT_ACO_GALV,
  comprimento: '2',
  comprimentoPadrao: 2,
  ext: 'De + 10',
  extTipo: (dn) => dn + 10,
  int: 'De + 3',
  ifc: IFC_CONEXAO,
  corpos: (m) => [
    corpo('arruela', 'Arruela', 'conexao', { tipo: 'extrusao', perfil: anel('De + 10', 'De + 3'), comprimento: '2' }, ['0', '0', '0'], m),
  ],
});

export const FAMILIA_CONECTOR_CAIXA: Familia = acessorioAnelar({
  id: 'fam_eletroduto_conector_caixa',
  nome: 'Conector de caixa para eletroduto',
  descricao: 'Conector de rosca de eletroduto para caixa ou quadro, DN 20/25/32: flange externo, corpo roscado e anéis de rosca em relevo. Valor típico de mercado (conferir).',
  material: MAT_PVC_CINZA,
  comprimento: '22',
  comprimentoPadrao: 22,
  ext: 'De + 8',
  extTipo: (dn) => dn + 8,
  int: 'De',
  ifc: IFC_CONEXAO,
  corpos: (m) => [
    corpo('flange', 'Flange do conector', 'conexao', { tipo: 'extrusao', perfil: anel('De + 8', 'De'), comprimento: '4' }, ['0', '0', '0'], m),
    corpo('corpo', 'Corpo roscado', 'conexao', { tipo: 'extrusao', perfil: anel('De + 3', 'De'), comprimento: '18' }, ['0', '0', '4'], m),
    corpo('roscaA', 'Ressalto de rosca A', 'conexao', { tipo: 'extrusao', perfil: anel('De + 5', 'De + 1'), comprimento: '2' }, ['0', '0', '9'], m),
    corpo('roscaB', 'Ressalto de rosca B', 'conexao', { tipo: 'extrusao', perfil: anel('De + 5', 'De + 1'), comprimento: '2' }, ['0', '0', '15'], m),
  ],
});

/** Abraçadeira tipo D de parede: anel de aperto, base de fixação e dois parafusos. */
export const FAMILIA_ABRACADEIRA_D: Familia = familiaReal({
  id: 'fam_eletroduto_abracadeira_d',
  nome: 'Abraçadeira tipo D de parede',
  descricao: 'Abraçadeira tipo D para eletroduto em parede, DN 20/25/32: cinta anelar com base de fixação e parafusos, altura de instalação padrão hInst = 2000 mm. Valor típico de mercado (conferir).',
  hospedagem: 'parede',
  parametros: [
    paramDn(),
    paramDe(),
    paramE(),
    dimLivre('L', 'Largura da base', 36),
    dimLivre('A', 'Altura da cinta', 18),
    dimLivre('P', 'Profundidade da cinta', 32),
    derivado('Lb', 'Largura da base calculada', 'De + 16'),
    derivado('Ab', 'Altura da cinta calculada', '18'),
    dimLivre('hInst', 'Altura de instalação (piso → base)', 2000, 0, 3000),
  ],
  corpos: [
    corpo('base', 'Base de fixação', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'Lb', altura: 'Ab' }, comprimento: '4' }, ['0', '0', 'hInst + Ab / 2'], MAT_ACO_GALV, ['90', '0', '0']),
    corpo('cinta', 'Cinta da abraçadeira', 'conexao', { tipo: 'extrusao', perfil: anel('De + 4', 'De'), comprimento: 'Ab' }, ['0', '-(De / 2 + 6)', 'hInst'], MAT_ACO_GALV),
    corpo('parafusoA', 'Parafuso esquerdo', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' }, comprimento: '8' }, ['-Lb / 4', '0', 'hInst + Ab / 2'], MAT_ACO_GALV, ['90', '0', '0']),
    corpo('parafusoB', 'Parafuso direito', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' }, comprimento: '8' }, ['Lb / 4', '0', 'hInst + Ab / 2'], MAT_ACO_GALV, ['90', '0', '0']),
  ],
  ligacoes: [
    lig('a', 'Passagem A', ['0', '-(De / 2 + 6)', 'hInst'], ['0', '0', '-1'], 'De'),
    lig('b', 'Passagem B', ['0', '-(De / 2 + 6)', 'hInst + A'], ['0', '0', '1'], 'De'),
  ],
  ifc: IFC_CONEXAO,
  tipos: tiposDnValores(DNS_ELE_REAL, (dn) => ({ L: dn + 16, A: 18, P: dn + 12 }), () => ({ hInst: 2000 })),
  tipoPadrao: 'dn20',
  simbolos: [simboloCaixa('-Lb / 2', '-(De + 12)', 'Lb / 2', '0', [{ tipo: 'circulo', centro: ['0', '-De / 2 - 6'], raio: 'De / 2' }])],
});

/** Curva de ângulo variável: o ângulo `ang` (graus) fica entre 5° e 90°. */
export const FAMILIA_CURVA_VARIAVEL: Familia = familiaReal({
  id: 'fam_eletroduto_curva_variavel',
  nome: 'Curva de ângulo variável de eletroduto',
  descricao: 'Curva de ângulo variável para eletroduto rígido, DN 20/25/32: o desvio `ang` (5° a 90°) é editável e o raio é Rc = fatorRaio × De. Ponta A na origem e ponta B no fim do arco. Valor típico de mercado (conferir).',
  parametros: [
    paramDn(),
    paramDe(),
    paramE(),
    numeroParam('fatorRaio', 'Fator do raio de curva (× De)', 4.5, 2, 10, 0.1, 'tipo'),
    numeroParam('ang', 'Ângulo da curva (graus)', 45, 5, 90, 1, 'instancia'),
    derivado('Rc', 'Raio de curva', 'fatorRaio * De'),
    derivado('Tang', 'Tangente da curva', 'Rc * tan(ang / 2)'),
    dimLivre('L', 'Largura', 72),
    dimLivre('A', 'Altura', 72),
    dimLivre('P', 'Profundidade', 20),
  ],
  corpos: [
    corpo(
      'curva',
      'Curva variável',
      'conexao',
      {
        tipo: 'varredura',
        perfil: anel('De', 'De - 2 * e'),
        caminho: {
          pontos: [['0', '0', '0'], ['0', '0', 'Tang'], ['Tang * sin(ang)', '0', 'Tang + Tang * cos(ang)']],
          raios: ['Rc'],
          segmentosPorCurva: '10',
        },
      },
      ['0', '0', '0'],
      MAT_PVC_CINZA,
    ),
  ],
  ligacoes: [
    lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    lig('b', 'Ponta B', ['Tang * sin(ang)', '0', 'Tang + Tang * cos(ang)'], ['sin(ang)', '0', 'cos(ang)'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
  ],
  ifc: IFC_CURVA,
  tipos: tiposDnValores(DNS_ELE_REAL, (dn) => {
    const rc = 4.5 * dn;
    const t = rc * Math.tan(Math.PI / 8);
    return { L: t * Math.SQRT1_2 + dn / 2, A: t + t * Math.SQRT1_2 + dn / 2, P: dn };
  }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCaixa('0', '-De / 2', 'Tang * sin(ang) + De / 2', 'De / 2')],
});

/** União roscada curta para eletroduto rígido. */
export const FAMILIA_UNIAO: Familia = luvaReal(
  'fam_eletroduto_uniao',
  'União de eletroduto rígido',
  'União roscada para eletroduto rígido, DN 20/25/32: manga com anéis de aperto nas duas pontas e batente central. Valor típico de mercado (conferir).',
  MAT_PVC_CINZA,
  '1.8 * DN',
  40,
);

/** Tê de eletroduto: corrida em Z (pontas A e B) e ramal em +X (ponta C). */
export const FAMILIA_TE: Familia = familiaReal({
  id: 'fam_eletroduto_te_real',
  nome: 'Tê de eletroduto rígido',
  descricao: 'Tê de eletroduto rígido, DN 20/25/32: corrida reta em Z (pontas A e B) e ramal perpendicular em +X (ponta C), com três ligações de eletroduto. Valor típico de mercado (conferir).',
  parametros: [
    paramDn(),
    paramDe(),
    paramE(),
    dimLivre('L', 'Comprimento da corrida', 60),
    derivado('Lc', 'Comprimento da corrida calculado', '3 * De'),
    derivado('Ramal', 'Comprimento do ramal', '1.5 * De'),
    dimLivre('A', 'Largura do ramal', 80),
    dimLivre('P', 'Profundidade', 20),
  ],
  corpos: [
    // Origem no cruzamento da corrida com o ramal (o resolvedor põe a origem da peça no nó da derivação).
    corpo('corrida', 'Corrida', 'conexao', { tipo: 'extrusao', perfil: anel('De', 'De - 2 * e'), comprimento: 'Lc' }, ['0', '0', '-Lc / 2'], MAT_PVC_CINZA),
    corpo('ramal', 'Ramal', 'conexao', { tipo: 'extrusao', perfil: anel('De', 'De - 2 * e'), comprimento: 'Ramal' }, ['0', '0', '0'], MAT_PVC_CINZA, ['0', '90', '0']),
  ],
  ligacoes: [
    lig('a', 'Ponta A', ['0', '0', '-Lc / 2'], ['0', '0', '-1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    lig('b', 'Ponta B', ['0', '0', 'Lc / 2'], ['0', '0', '1'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
    lig('c', 'Ponta C (ramal)', ['Ramal', '0', '0'], ['1', '0', '0'], 'De', { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } }),
  ],
  ifc: IFC_TE,
  tipos: tiposDnValores(DNS_ELE_REAL, (dn) => ({ L: 3 * dn, A: 4.5 * dn, P: dn })),
  tipoPadrao: 'dn20',
  simbolos: [simboloCaixa('0', '-De / 2', 'Lc + Ramal', 'De / 2')],
});

/** Caixa-luva: caixa de passagem curta com parede e duas entradas axiais. */
export const FAMILIA_CAIXA_LUVA: Familia = familiaReal({
  id: 'fam_eletroduto_caixa_luva',
  nome: 'Caixa-luva para eletroduto',
  descricao: 'Caixa-luva para emenda e passagem de eletroduto, DN 20/25/32: corpo oco retangular com paredes de chapa e duas entradas axiais em Z. Valor típico de mercado (conferir).',
  parametros: [
    paramDn(),
    paramDe(),
    dimLivre('L', 'Comprimento', 70),
    dimLivre('A', 'Altura', 44),
    dimLivre('P', 'Profundidade', 44),
    derivado('Lc', 'Comprimento calculado', '2 * De + 30'),
    derivado('Ac', 'Altura calculada', 'De + 24'),
    derivado('Pc', 'Profundidade calculada', 'De + 24'),
    derivado('e', 'Espessura da parede', '2'),
  ],
  corpos: [
    corpo('parede', 'Parede da caixa-luva', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'Ac', altura: 'Pc', espessura: 'e' }, comprimento: 'Lc' }, ['0', '0', '0'], MAT_PVC_CINZA),
    corpo('tampaA', 'Tampa A', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'De + 4', segmentos: '14' }, comprimento: '2' }, ['0', '0', '0'], MAT_PVC_CINZA),
  ],
  ligacoes: [
    lig('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1'], 'De'),
    lig('b', 'Ponta B', ['0', '0', 'Lc'], ['0', '0', '1'], 'De'),
  ],
  ifc: IFC_CONEXAO,
  tipos: tiposDnValores(DNS_ELE_REAL, (dn) => ({ L: 2 * dn + 30, A: dn + 24, P: dn + 24 })),
  tipoPadrao: 'dn20',
  simbolos: [simboloCaixa('-Ac / 2', '-Pc / 2', 'Ac / 2', 'Pc / 2')],
});

/** Famílias reais de eletrodutos e conexões elétricas (registradas na biblioteca MEP). */
export const ELETRODUTOS_CONEXOES_REAIS: Familia[] = [
  FAMILIA_ELETRODUTO_PVC_CINZA,
  FAMILIA_ELETRODUTO_PVC_PRETO,
  FAMILIA_ELETRODUTO_ACO,
  FAMILIA_CORRUGADO_AMARELO_REAL,
  FAMILIA_CORRUGADO_LARANJA_REAL,
  FAMILIA_CURVA90_RIGIDA,
  FAMILIA_CURVA45_RIGIDA,
  FAMILIA_CURVA90_CORRUGADA,
  FAMILIA_CURVA45_CORRUGADA,
  FAMILIA_LUVA_RIGIDA,
  FAMILIA_LUVA_CORRUGADA,
  FAMILIA_REDUCAO_RIGIDA,
  FAMILIA_BUCHA,
  FAMILIA_ARRUELA,
  FAMILIA_CONECTOR_CAIXA,
  FAMILIA_ABRACADEIRA_D,
  FAMILIA_CURVA_VARIAVEL,
  FAMILIA_UNIAO,
  FAMILIA_TE,
  FAMILIA_CAIXA_LUVA,
];
