import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';

/*
 * Reconhecimento de itens elétricos na importação de IFC de terceiros.
 *
 * A decisão vem de uma TABELA de dados (classe IFC + palavras normalizadas, sem acento e sem caixa, em português, inglês
 * e espanhol), da mais específica para a mais genérica. O texto do item vence a classe: pontos elétricos exportados como
 * caixa continuam sendo reconhecidos como tomada, interruptor ou ponto de dados. Só entram famílias e tipos que existem na
 * biblioteca do projeto; sem correspondência o item continua genérico e sem certeza.
 */

const FAMILIAS = new Map<string, Familia | undefined>();
export function familiaMemo(id: string): Familia | undefined {
  const hit = FAMILIAS.get(id);
  if (hit !== undefined || FAMILIAS.has(id)) return hit;
  const f = familiaDaBiblioteca(id);
  FAMILIAS.set(id, f);
  return f;
}

export type ConfiancaReconhecimento = 'certa' | 'duvida';
export type ValorReconhecimento = string | number | boolean;

/** Medidas da malha em metros (chaves extras aceitas; valores em mm com sufixo Mm também são aceitos). */
export interface MedidasReconhecimento {
  largura?: number;
  altura?: number;
  profundidade?: number;
  diametro?: number;
  diametroMm?: number;
  comprimento?: number;
  comprimentoMm?: number;
  alturaPiso?: number;
  alturaCentro?: number;
  [chave: string]: number | undefined;
}

export interface ResultadoReconhecimento {
  familyId: string | null;
  typeId: string | null;
  valores: Record<string, ValorReconhecimento>;
  confianca: ConfiancaReconhecimento;
  motivo: string;
}

export interface ContextoRegra {
  classe: string;
  predefinedType: string;
  texto: string;
  bruto: string;
  textos: readonly string[];
  propriedades: Map<string, string[]>;
  /** Chave do nome normalizado (sem acento, minúscula) → valores de texto. */
  porChave: Map<string, string[]>;
  medidas: MedidasReconhecimento;
  alturaM: number | null;
  /** Família resolvida pela regra (usada pelos seletores de tipo). */
  familiaId?: string;
}

export interface RegraReconhecimento {
  id: string;
  /** Classes IFC (maiúsculas) em que a regra pode agir; vazio = qualquer classe elétrica de instalação. */
  classes?: readonly string[];
  /** Todos os padrões (já normalizados) precisam casar no texto combinado. */
  todos?: readonly RegExp[];
  /** Basta um destes padrões casar. */
  algum?: readonly RegExp[];
  /** Basta um destes termos (texto já normalizado, comparação por palavra/frase) casar. */
  termos?: readonly string[];
  familyId: string | ((c: ContextoRegra) => string | null);
  typeId?: string | ((c: ContextoRegra) => string | null);
  confianca?: ConfiancaReconhecimento | ((c: ContextoRegra) => ConfiancaReconhecimento);
  motivo: string;
  valores?: (c: ContextoRegra) => Record<string, ValorReconhecimento>;
}

export const CLASSES_LUZ = ['IFCLIGHTFIXTURE'] as const;
export const CLASSES_CONDUTO = ['IFCCABLECARRIERSEGMENT'] as const;
export const CLASSES_INSTALACAO = [
  'IFCJUNCTIONBOX',
  'IFCOUTLET',
  'IFCSWITCHINGDEVICE',
  'IFCSENSOR',
  'IFCELECTRICAPPLIANCE',
  'IFCELECTRICDISTRIBUTIONBOARD',
  'IFCPROTECTIVEDEVICE',
] as const;

const RE_CORRUGADO = /corrugado|corrugated|flexivel|flexible|ondulado|ondulada/;
const RE_REFORCADO = /reforcado|reforzado|reforzada|laranja|orange|pesado|heavy/;
const RE_TOMADA = /\btomada\b|\btomadas\b|tomacorriente|power outlet|\boutlet\b/;
const RE_INTERRUPTOR = /interruptor|interruptores|\bswitch\b|\bteclas?\b/;
const RE_PISO = /\bpiso\b|\bfloor\b|suelo|\bchao\b|\bground\b/;
const RE_20A = /\b20\s*a\b|\b20a\b/;
const RE_ESPECIFICO = /\b3p\s*t\b|\b3p\s*\+?\s*t\b|trifasic|trifasico|monofasic|monofasico|motor|carregador|chuveiro|torneira|especifica|especifico|specific/;
const RE_PONTO_DE_LUZ = /\bponto\b(?:\s+[a-z0-9]+){0,2}\s+de luz\b|\blight point\b|\bpunto de luz\b/;
const RE_PAREDE = /\bparede\b|\bwall\b|\bpared\b/;

function textoDaPosicao(c: ContextoRegra): string {
  const valores = [
    ...(c.porChave.get('posicao') ?? []),
    ...(c.porChave.get('position') ?? []),
    ...(c.porChave.get('ubicacion') ?? []),
  ];
  return valores.map((v) => normalizarTexto(v)).join(' ');
}

/** Ponto de luz descrito como ponto de luz no teto/sem posição usa a caixa/ponto de luz de teto; na parede, a família de parede se existir. */
function familiaPontoLuz(c: ContextoRegra): string | null {
  const naParede = RE_PAREDE.test(c.texto) || RE_PAREDE.test(textoDaPosicao(c));
  if (naParede) {
    for (const id of ['fam_luminaria_ponto_luz_parede', 'fam_ponto_luz_parede']) {
      if (familiaMemo(id)) return id;
    }
    return null;
  }
  return familiaMemo('fam_luminaria_ponto_luz_teto') ? 'fam_luminaria_ponto_luz_teto' : null;
}

function tipoPontoLuz(c: ContextoRegra): string {
  const f = c.familiaId ? familiaMemo(c.familiaId) : undefined;
  return f?.tipoPadrao ?? f?.tipos[0]?.id ?? 'dn20';
}

export const TABELA: readonly RegraReconhecimento[] = [
  // ───────────────────────── luminárias ─────────────────────────
  { id: 'luz.emergencia', classes: CLASSES_LUZ, termos: ['emergencia', 'emergency', 'autonomo', 'autonoma', 'aclaramento'], familyId: 'fam_luminaria_emergencia_embutir', typeId: 'padrao', motivo: 'luminária de emergência pelo texto' },
  { id: 'luz.lustre', classes: CLASSES_LUZ, termos: ['lustre', 'chandelier', 'candelabro'], familyId: 'fam_luz_lustre', motivo: 'lustre pelo texto' },
  { id: 'luz.arandela', classes: CLASSES_LUZ, termos: ['arandela', 'sconce', 'aplique', 'wall light', 'wall lamp', 'luminaria de parede'], familyId: 'fam_luz_arandela', motivo: 'arandela pelo texto' },
  { id: 'luz.pendente', classes: CLASSES_LUZ, termos: ['pendente', 'pendant', 'colgante', 'suspensao', 'suspensa', 'suspenso', 'suspension'], familyId: 'fam_luz_pendente', motivo: 'pendente pelo texto' },
  { id: 'luz.painel', classes: CLASSES_LUZ, termos: ['painel', 'panel', 'troffer'], familyId: 'fam_luz_painel_led', motivo: 'painel pelo texto' },
  { id: 'luz.fita', classes: CLASSES_LUZ, termos: ['fita', 'strip', 'linear', 'tape', 'linha'], familyId: 'fam_luz_fita_led', motivo: 'fita ou linear pelo texto' },
  { id: 'luz.piso', classes: CLASSES_LUZ, termos: ['plafon de piso', 'luminaria de piso', 'floor', 'uplight', 'chao', 'suelo'], familyId: 'fam_luz_piso', motivo: 'luminária de piso pelo texto' },
  { id: 'luz.spot', classes: CLASSES_LUZ, termos: ['spot', 'downlight', 'embutir', 'recessed', 'trilho', 'track', 'empotrar'], familyId: 'fam_luz_spot_embutir', motivo: 'spot ou embutir pelo texto' },
  { id: 'luz.plafon', classes: CLASSES_LUZ, termos: ['plafon', 'plafonnier', 'plafonier', 'ceiling', 'sobrepor', 'sobreponer', 'teto', 'techo'], familyId: 'fam_luz_plafon', motivo: 'plafon pelo texto' },
  { id: 'luz.forma.linha', classes: CLASSES_LUZ, algum: [/^linha$/], familyId: 'fam_luz_fita_led', motivo: 'forma em linha' },
  { id: 'luz.forma.retangulo', classes: CLASSES_LUZ, algum: [/^retangulo$|^rectangulo$/], familyId: 'fam_luz_painel_led', motivo: 'forma retangular' },
  { id: 'luz.forma.esfera', classes: CLASSES_LUZ, algum: [/^esfera$|^sphere$/], familyId: 'fam_luz_lustre', motivo: 'forma esférica' },
  { id: 'luz.forma.disco', classes: CLASSES_LUZ, algum: [/^disco$|^disco$/], familyId: 'fam_luz_plafon', motivo: 'forma em disco' },
  { id: 'luz.tipo.spot', classes: CLASSES_LUZ, algum: [/^spot$/], familyId: 'fam_luz_spot_embutir', motivo: 'tipo spot' },
  { id: 'luz.tipo.area', classes: CLASSES_LUZ, algum: [/^area$/], familyId: 'fam_luz_plafon', motivo: 'tipo de área' },
  { id: 'luz.tipo.pontual', classes: CLASSES_LUZ, algum: [/^pontual$|^hemisferica$|^point$/], familyId: 'fam_luz_pendente', motivo: 'tipo pontual' },
  { id: 'luz.pre.direcional', classes: CLASSES_LUZ, algum: [/^directionsource$/], familyId: 'fam_luz_spot_embutir', motivo: 'fonte direcional declarada' },
  { id: 'luz.pre.seguranca', classes: CLASSES_LUZ, algum: [/^securitylighting$/], familyId: 'fam_luz_arandela', motivo: 'iluminação de segurança declarada' },
  { id: 'luz.ponto.teto', classes: CLASSES_LUZ, algum: [RE_PONTO_DE_LUZ], familyId: (c) => familiaPontoLuz(c), typeId: (c) => tipoPontoLuz(c), confianca: 'certa', motivo: 'ponto de luz pelo texto' },
  { id: 'luz.sem.pista', classes: CLASSES_LUZ, algum: [/.*/], familyId: 'fam_luz_plafon', confianca: 'duvida', motivo: 'luminária sem pista de família: plafon apenas sugerido' },

  // ───────────────────────── eletrodutos, leitos e calhas ─────────────────────────
  { id: 'conduto.calha', classes: CLASSES_CONDUTO, termos: ['eletrocalha', 'calha', 'cable tray', 'cabletray', 'bandeja', 'charola'], familyId: 'fam_eletrocalha_reta', typeId: (c) => tipoCalha(c, 'l100'), motivo: 'eletrocalha pelo texto' },
  { id: 'conduto.leito', classes: CLASSES_CONDUTO, termos: ['leito', 'lecho', 'cable ladder', 'cableladder'], familyId: 'fam_leito_cabos_reta', typeId: (c) => tipoCalha(c, 'c100x50'), motivo: 'leito de cabos pelo texto' },
  { id: 'conduto.corrugado.reforcado', classes: CLASSES_CONDUTO, todos: [RE_CORRUGADO, RE_REFORCADO], familyId: 'fam_eletroduto_corrugado_reforcado', typeId: (c) => tipoDnMedido(c, 'dn20'), motivo: 'eletroduto corrugado reforçado' },
  { id: 'conduto.corrugado.flexivel', classes: CLASSES_CONDUTO, termos: ['corrugado', 'corrugated', 'flexivel', 'flexible', 'ondulado', 'ondulada'], familyId: 'fam_eletroduto_corrugado_amarelo', typeId: (c) => tipoDnMedido(c, 'dn20'), motivo: 'eletroduto flexível ou corrugado' },
  { id: 'conduto.rigido', classes: CLASSES_CONDUTO, termos: ['eletroduto', 'conduit', 'conduite', 'aco', 'metalico', 'galvanizado', 'galvanised', 'galvanized', 'rigido', 'rigid', 'steel', 'metal'], familyId: 'fam_eletroduto_rigido', typeId: (c) => tipoDnMedido(c, 'dn20'), motivo: 'eletroduto rígido pelo texto' },
  { id: 'conduto.classe', classes: CLASSES_CONDUTO, algum: [/.*/], familyId: 'fam_eletroduto_rigido', typeId: (c) => tipoDnMedido(c, 'dn20'), motivo: 'conduto elétrico pela classe IFC' },

  // ───────────────────────── instalações elétricas ─────────────────────────
  { id: 'inst.caixa.placa.furo', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /placa|plate|placa/, /furo|hole|orificio/], familyId: 'fam_tomada_especifica', typeId: (c) => tipoTomada20(c), confianca: 'duvida', motivo: 'caixa com placa e furo: ponto de força provável, sem certeza' },
  { id: 'inst.interruptor.tomada.duas', classes: CLASSES_INSTALACAO, todos: [RE_INTERRUPTOR, RE_TOMADA, /\b2\s*tomadas?\b|duas tomadas|2 tomacorrientes/], familyId: 'fam_interruptor_2_tomadas_4x2', typeId: 'dn20', motivo: 'interruptor com duas tomadas' },
  { id: 'inst.interruptor.tomada.paralelo', classes: CLASSES_INSTALACAO, todos: [RE_INTERRUPTOR, RE_TOMADA, /paralelo|intermediario/], familyId: 'fam_placa_modular', typeId: 'm3', confianca: 'duvida', motivo: 'interruptor paralelo ou intermediário com tomada: placa modular sugerida' },
  { id: 'inst.interruptor.tomada', classes: CLASSES_INSTALACAO, todos: [RE_INTERRUPTOR, RE_TOMADA], familyId: 'fam_interruptor_tomada', typeId: 'dn20', motivo: 'interruptor conjugado com tomada' },
  { id: 'inst.sensor.presenca', classes: CLASSES_INSTALACAO, todos: [/sensor|detector/], algum: [/presenca|presence|movimento|movement|ocupacao|occupancy|movimiento/], familyId: 'fam_sensor_presenca', typeId: 'padrao', motivo: 'sensor de presença pelo texto' },
  // O botão vem antes: "pulsador de campainha" também contém a palavra campainha da regra da cigarra.
  { id: 'inst.botao.campainha', classes: CLASSES_INSTALACAO, todos: [/pulsador|botao|boton|button/], algum: [/campainha|doorbell|timbre/], familyId: 'fam_botao_campainha_parede', typeId: 'dn20', motivo: 'botão de campainha pelo texto' },
  { id: 'inst.cigarra', classes: CLASSES_INSTALACAO, algum: [/cigarra|\bcampainha\b|\bbuzzer\b|\bchime\b/], familyId: 'fam_cigarra', typeId: 'dn20', motivo: 'cigarra ou campainha pelo texto' },
  { id: 'inst.campainha', classes: CLASSES_INSTALACAO, algum: [/campainha|doorbell|timbre/], familyId: 'fam_campainha', typeId: 'dn20', motivo: 'campainha pelo texto' },
  { id: 'inst.ponto.telefone.espera', classes: CLASSES_INSTALACAO, algum: [/\b(espera|tomada|ponto|rj\s*11)\b.*telefon|telefon.*\b(espera|tomada|ponto|rj\s*11)\b/], familyId: 'fam_ponto_telefone', typeId: 'padrao', motivo: 'ponto de telefone pelo texto' },
  { id: 'inst.caixa.passagem.piso', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /passagem|passage|pase|paso|condulete/], algum: [RE_PISO], familyId: 'fam_caixa_passagem_piso', typeId: (c) => tipoCaixaPassagem(c, 'cp100', 'dn20'), motivo: 'caixa de passagem de piso pelo texto' },
  { id: 'inst.caixa.passagem', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /passagem|passage|pase|paso|condulete/], familyId: 'fam_caixa_passagem', typeId: (c) => tipoCaixaPassagem(c, 'cp100', 'dn25'), motivo: 'caixa de passagem pelo texto' },
  { id: 'inst.caixa.telefone', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /telefonia|telefone|telephone|telefono/], familyId: 'fam_caixa_telefone', typeId: 'dn20', motivo: 'caixa de telefone pelo texto' },
  { id: 'inst.ponto.dados', classes: CLASSES_INSTALACAO, algum: [/rj\s*45|rede logica|rede de dados|ponto de dados|tomada de dados|dados|data outlet|\bdata\b|\bdatos\b/], familyId: 'fam_ponto_dados', typeId: (c) => (c.alturaM !== null && c.alturaM >= 1.5 ? 'alto' : 'padrao'), motivo: 'ponto de dados pelo texto' },
  { id: 'inst.ponto.telefone', classes: CLASSES_INSTALACAO, algum: [/rj\s*11|telefone|telephone|telefono/], familyId: 'fam_ponto_telefone', typeId: 'padrao', motivo: 'ponto de telefone pelo texto' },
  { id: 'inst.ponto.tv', classes: CLASSES_INSTALACAO, algum: [/\btv\b|televis|tomada de tv|ponto de tv|espera para tv/], familyId: 'fam_ponto_tv', typeId: (c) => (c.alturaM !== null && c.alturaM >= 1.5 ? 'alto' : 'padrao'), motivo: 'ponto de TV pelo texto' },
  { id: 'inst.tomada.multipla', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA], algum: [/\b3\s*tomadas?\b|tres tomadas|tomada tripla|triple outlet/], familyId: 'fam_tomada_tripla_4x2', typeId: 'dn20', motivo: 'tomada tripla pelo texto' },
  { id: 'inst.tomada.dupla', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA], algum: [/\b2\s*tomadas?\b|duas tomadas|tomada dupla|2\s*2p\s*t|duplex outlet/], familyId: 'fam_tomada_dupla_4x2', typeId: 'dn20', motivo: 'tomada dupla pelo texto' },
  { id: 'inst.tomada.piso', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA, /^(?!.*\d\s*\d*\s*m\b).*(?:\bpiso\b|\bfloor\b|suelo)/], familyId: 'fam_tomada_piso', typeId: 'dn20', motivo: 'tomada de piso pelo texto' },
  { id: 'inst.tomada.motor', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA], algum: [/motor|carregador/], familyId: 'fam_tomada_especifica', typeId: (c) => tipoTomada20(c), confianca: 'duvida', motivo: 'tomada de motor ou carregador: uso específico provável' },
  { id: 'inst.tomada.especifica', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA], algum: [RE_20A, RE_ESPECIFICO, /ar condicionado|ar-condicionado|split|aire acondicionado|air condition/, /forno|oven|horno/], familyId: 'fam_tomada_especifica', typeId: (c) => tipoTomada20(c), motivo: 'tomada de uso específico pelo texto' },
  { id: 'inst.tomada', classes: CLASSES_INSTALACAO, todos: [RE_TOMADA], familyId: 'fam_tomada_2p_t', typeId: 'dn20', motivo: 'tomada 2P+T pelo texto' },
  { id: 'inst.interruptor.misto', classes: CLASSES_INSTALACAO, todos: [RE_INTERRUPTOR], algum: [/simples.*paralelo|paralelo.*simples|intermediario.*paralelo|paralelo.*intermediario|simples.*intermediario|intermediario.*simples/], familyId: 'fam_placa_modular', typeId: 'm2', confianca: 'duvida', motivo: 'combinação de interruptores sem família equivalente exata' },
  { id: 'inst.interruptor.intermediario', classes: CLASSES_INSTALACAO, algum: [/\binterruptor\b.*intermediario|intermediario.*\binterruptor\b|interruptor intermediario/], familyId: 'fam_interruptor_paralelo', typeId: 'intermediario', motivo: 'interruptor intermediário pelo texto' },
  { id: 'inst.interruptor.paralelo', classes: CLASSES_INSTALACAO, algum: [/\binterruptor\b.*paralelo|paralelo.*\binterruptor\b|interruptor paralelo/], familyId: 'fam_interruptor_paralelo', typeId: 'paralelo', motivo: 'interruptor paralelo pelo texto' },
  { id: 'inst.interruptor.simples', classes: CLASSES_INSTALACAO, algum: [RE_INTERRUPTOR], familyId: 'fam_interruptor_simples', typeId: (c) => tipoInterruptorSimples(c), confianca: (c) => (teclasRaw(c) > 3 ? 'duvida' : 'certa'), motivo: 'interruptor simples pelo texto' },
  { id: 'inst.caixa.octogonal', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /octogonal|octogonal|octagonal/], familyId: 'fam_caixa_octogonal', typeId: 'dn20', motivo: 'caixa octogonal pelo texto' },
  { id: 'inst.caixa.4x4', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/], algum: [/\b4\s*x\s*4\b|\b4x4\b/], familyId: 'fam_caixa_4x4', typeId: 'dn20', motivo: 'caixa 4x4 pelo texto' },
  { id: 'inst.caixa.4x2', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/], algum: [/\b4\s*x\s*2\b|\b2\s*x\s*4\b|\b4x2\b|\b2x4\b/], familyId: 'fam_caixa_4x2', typeId: 'dn20', motivo: 'caixa 4x2 pelo texto' },
  { id: 'inst.medicao', classes: CLASSES_INSTALACAO, algum: [/caixa de medicao|quadro de medicao|medicao|medicion|metering|unidade consumidora|caixa.*medidor/], familyId: 'fam_caixa_medicao', typeId: (c) => tipoFases(c, 'mono'), motivo: 'caixa de medição pelo texto' },
  { id: 'inst.quadro.geral', classes: CLASSES_INSTALACAO, algum: [/quadro geral|qgbt|general board|tablero general/], familyId: 'fam_quadro_geral', typeId: 'dn20', motivo: 'quadro geral pelo texto' },
  { id: 'inst.quadro.distribuicao', classes: CLASSES_INSTALACAO, algum: [/quadro de distribuicao|quadro distrib|distribution board|tablero.*distrib|cuadro.*distrib/], familyId: 'fam_quadro_distribuicao_eletrico', typeId: 'dn20', motivo: 'quadro de distribuição pelo texto' },
  { id: 'inst.medidor', classes: CLASSES_INSTALACAO, algum: [/medidor de energia|medidor|meter/], familyId: 'fam_medidor', typeId: 'dn20', motivo: 'medidor pelo texto' },
  { id: 'inst.caixa.aterramento', classes: CLASSES_INSTALACAO, todos: [/caixa|box|caja/, /aterramento|grounding|tierra|earth/], familyId: 'fam_caixa_inspecao_aterramento', typeId: 'padrao', motivo: 'caixa de aterramento pelo texto' },
  { id: 'inst.haste.aterramento', classes: CLASSES_INSTALACAO, algum: [/haste de aterramento|aterramento|grounding|puesta a tierra|earth rod|ground rod/], familyId: 'fam_haste_aterramento', typeId: 'padrao', motivo: 'haste de aterramento pelo texto' },
  { id: 'inst.condulete', classes: CLASSES_INSTALACAO, algum: [/condulete/], familyId: 'fam_caixa_passagem', typeId: 'dn25', motivo: 'condulete pelo texto' },
];

export interface RegraCompilada extends RegraReconhecimento {
  termosBusca: readonly string[];
}

function tokensDeRegra(regra: RegraReconhecimento): string[] {
  const tokens = new Set<string>();
  for (const termo of regra.termos ?? []) for (const p of termo.split(' ')) if (p) tokens.add(p);
  const fontes = [...(regra.algum ?? []), ...(regra.todos ?? [])].map((r) => r.source);
  for (const fonte of fontes) {
    for (const m of fonte.matchAll(/[a-z0-9]+/g)) {
      const tok = m[0]!;
      if (tok.length >= 2 || /^\d+$/.test(tok)) tokens.add(tok);
    }
  }
  return [...tokens];
}

export const TABELA_POR_CLASSE = new Map<string, RegraCompilada[]>();
export const PORTAS_POR_CLASSE = new Map<string, RegExp>();
for (const regra of TABELA) {
  const compilada: RegraCompilada = { ...regra, termosBusca: (regra.termos ?? []).map((t) => ` ${t} `) };
  for (const classe of regra.classes ?? []) {
    let lista = TABELA_POR_CLASSE.get(classe);
    if (!lista) { lista = []; TABELA_POR_CLASSE.set(classe, lista); }
    lista.push(compilada);
  }
}
for (const [classe, regras] of TABELA_POR_CLASSE) {
  const tokens = new Set<string>();
  for (const r of regras) for (const tok of tokensDeRegra(r)) tokens.add(tok);
  if (tokens.size > 0) PORTAS_POR_CLASSE.set(classe, new RegExp([...tokens].join('|')));
}

function textoNormalizado(ctx: ContextoRegra): string {
  const partes = [
    ...ctx.textos.map((x) => normalizarTexto(x)),
    normalizarTexto(ctx.predefinedType),
  ];
  return partes.filter(Boolean).join(' ');
}

function medir(c: ContextoRegra, chave: string): number | null {
  const m = c.medidas;
  const direto = m[chave];
  const mm = m[`${chave}Mm`];
  if (typeof direto === 'number' && Number.isFinite(direto)) return direto > 5 ? direto / 1000 : direto;
  if (mm !== undefined && typeof mm === 'number' && Number.isFinite(mm)) return mm / 1000;
  return null;
}

function diametroMedidoM(c: ContextoRegra): number | null {
  const m = c.medidas;
  if (typeof m.diametroMm === 'number' && Number.isFinite(m.diametroMm) && m.diametroMm > 0) return m.diametroMm / 1000;
  if (typeof m.diametro === 'number' && Number.isFinite(m.diametro) && m.diametro > 0) return m.diametro > 5 ? m.diametro / 1000 : m.diametro;
  const d = medir(c, 'diametro');
  if (d !== null && d > 0) return d;
  const text = textoNormalizado(c);
  const dn = /\bdn\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (dn) return Number(dn[1]!.replace(',', '.')) / 1000;
  const mm = /(\d+(?:[.,]\d+)?)\s*mm\b/.exec(c.bruto.toLowerCase());
  if (mm) return Number(mm[1]!.replace(',', '.')) / 1000;
  const pol = /(\d+(?:[.,]\d+)?)\s*\/?\s*(\d+(?:[.,]\d+)?)?\s*"/.exec(c.bruto);
  if (pol) {
    const a = Number(pol[1]!.replace(',', '.'));
    const b = pol[2] ? Number(pol[2]!.replace(',', '.')) : 0;
    const inches = b > 0 ? a / b : a;
    if (Number.isFinite(inches)) return (inches * 25.4) / 1000;
  }
  return null;
}

export function tipoDaFamilia(familyId: string, typeId: string | null | undefined): string | null {
  const f = familiaMemo(familyId);
  if (!f) return null;
  if (typeId && f.tipos.some((t) => t.id === typeId)) return typeId;
  return f.tipoPadrao ?? f.tipos[0]?.id ?? null;
}

export function tipoDnMedido(c: ContextoRegra, padrao: string): string {
  const famId = c.familiaId ?? 'fam_eletroduto_rigido';
  const familia = familiaMemo(famId);
  const texto = textoNormalizado(c);
  const dn = /\bdn\s*(\d+)/.exec(texto);
  if (dn) {
    const id = `dn${dn[1]}`;
    if (tipoDaFamilia(famId, id)) return id;
  }
  const diametro = diametroMedidoM(c);
  if (familia && diametro !== null && diametro > 0) {
    const mm = diametro * 1000;
    let melhor: { id: string; dif: number } | null = null;
    for (const t of familia.tipos) {
      const ref = typeof t.valores.A === 'number' ? t.valores.A : typeof t.valores.P === 'number' ? t.valores.P : typeof t.valores.DN === 'number' ? t.valores.DN : null;
      if (ref === null) continue;
      const dif = Math.abs(ref - mm);
      if (!melhor || dif < melhor.dif) melhor = { id: t.id, dif };
    }
    if (melhor) return melhor.id;
  }
  return tipoDaFamilia(famId, padrao) ?? padrao;
}

function tipoCalha(c: ContextoRegra, padrao: string): string {
  const largura = medir(c, 'largura') ?? medir(c, 'profundidade');
  const t = textoNormalizado(c);
  const num = /(\d{2,3})\s*(?:x|\s)\s*\d{2,3}/.exec(t)?.[1];
  const mm = largura !== null ? Math.round(largura * 1000) : num ? Number(num) : null;
  if (c.familiaId === 'fam_leito_cabos_reta') {
    if (mm !== null) {
      if (mm >= 180) return tipoDaFamilia('fam_leito_cabos_reta', 'c200x100') ?? padrao;
      if (mm >= 130) return tipoDaFamilia('fam_leito_cabos_reta', 'c150x50') ?? padrao;
      if (mm >= 80) return tipoDaFamilia('fam_leito_cabos_reta', 'c100x50') ?? padrao;
      if (mm <= 60) return tipoDaFamilia('fam_leito_cabos_reta', 'c50x50') ?? padrao;
    }
    return tipoDaFamilia('fam_leito_cabos_reta', padrao) ?? padrao;
  }
  if (mm !== null) {
    if (mm >= 180) return tipoDaFamilia('fam_eletrocalha_reta', 'l200') ?? padrao;
    if (mm >= 130) return tipoDaFamilia('fam_eletrocalha_reta', 'l150') ?? padrao;
    if (mm <= 100 || mm > 0) return tipoDaFamilia('fam_eletrocalha_reta', 'l100') ?? padrao;
  }
  return tipoDaFamilia('fam_eletrocalha_reta', padrao) ?? padrao;
}

function teclasRaw(c: ContextoRegra): number {
  const m = /(\d+)\s*(?:tecla|teclas|teclado|keys?|botones?|botao|botoes)/.exec(textoNormalizado(c));
  if (!m) return 1;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 1;
}

function teclasDe(c: ContextoRegra): number {
  return Math.min(3, teclasRaw(c));
}

function tipoInterruptorSimples(c: ContextoRegra): string {
  const n = teclasDe(c);
  return n <= 1 ? 'simples' : n === 2 ? 'duplo' : 'triplo';
}

function tipoTomada20(c: ContextoRegra): string {
  const t = textoNormalizado(c);
  const h = c.alturaM;
  if (/ar condicionado|ar-condicionado|split|aire acondicionado|air condition|climatizador/.test(t) || (h !== null && h >= 2)) return 'ar_condicionado';
  if (/forno|oven|horno/.test(t)) return 'forno';
  if (/monofasic|monofasico|127/.test(t)) return 'tue_127';
  if (/220|3p\s*t|3p\s*\+?\s*t|trifasic|trifasico|motor|carregador/.test(t)) return 'tue_220';
  return 'tue_127';
}

function tipoCaixaPassagem(c: ContextoRegra, prefixo: string, padraoPadrao: string): string {
  const t = textoNormalizado(c);
  const dim = /(\d{2,3})\s*x\s*(\d{2,3})/.exec(t);
  const largura = medir(c, 'largura');
  const mm = largura !== null ? Math.round(largura * 1000) : dim ? Number(dim[1]) : null;
  const famId = c.familiaId ?? (padraoPadrao === 'dn20' && /piso/.test(t) ? 'fam_caixa_passagem_piso' : 'fam_caixa_passagem');
  if (mm !== null) {
    if (mm >= 180) return tipoDaFamilia(famId, `${prefixo}200`) ?? padraoPadrao;
    if (mm >= 130) return tipoDaFamilia(famId, `${prefixo}150`) ?? padraoPadrao;
    if (mm <= 120) return tipoDaFamilia(famId, `${prefixo}100`) ?? padraoPadrao;
  }
  return tipoDaFamilia(famId, padraoPadrao) ?? padraoPadrao;
}

function tipoFases(c: ContextoRegra, padrao: string): string {
  const t = textoNormalizado(c);
  if (/\b(trifasic\w*|tri|three phase|3 fases|tres fases)\b/.test(t)) return tipoDaFamilia('fam_caixa_medicao', 'tri') ?? padrao;
  if (/\b(bifasic\w*|bi|two phase|2 fases|dos fases)\b/.test(t)) return tipoDaFamilia('fam_caixa_medicao', 'bi') ?? padrao;
  return tipoDaFamilia('fam_caixa_medicao', padrao) ?? padrao;
}

export function valoresPadrao(c: ContextoRegra, familyId: string, typeId: string): Record<string, ValorReconhecimento> {
  const f = familiaMemo(familyId);
  if (!f) return {};
  const out: Record<string, ValorReconhecimento> = {};
  const params = new Map(f.parametros.map((p) => [p.id, p]));
  if (params.has('hInst') && c.alturaM !== null) {
    const tipo = f.tipos.find((x) => x.id === typeId);
    const a = typeof tipo?.valores.A === 'number' ? tipo.valores.A : typeof params.get('A')?.padrao === 'number' ? params.get('A')!.padrao as number : 80;
    const hInst = Math.max(0, Math.round(c.alturaM * 1000 - a / 2));
    out.hInst = hInst;
  }
  if (params.has('teclas') && /interruptor/.test(f.id)) out.teclas = teclasDe(c);
  if (params.has('DN') && /^fam_(eletroduto|eletrocalha|leito)/.test(f.id)) {
    const tipo = f.tipos.find((x) => x.id === typeId);
    if (typeof tipo?.valores.DN === 'number') out.DN = tipo.valores.DN;
  }
  if (params.has('L') && /^fam_(eletroduto|eletrocalha|leito)/.test(f.id)) {
    const comp = medir(c, 'comprimento');
    if (comp !== null && comp > 0) out.L = Math.round(comp * 1000);
  }
  return out;
}
