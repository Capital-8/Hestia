import { CONEXOES_POR_DOMINIO, type RegrasConexao } from './conexoesAutomaticas.ts';
import { catalogoDaSerie, type CatalogoDaSerie } from './catalogoConexoes.ts';
import { TRECHO_MINIMO_ENTRE_CONEXOES, type ParDireto } from './conformidadeConexoes.ts';
import type { ComprimentoBarra, EmendaDeBarra } from './barras.ts';
import { ALINHAMENTO_PADRAO, registrarFonteDeAlinhamento, type AlinhamentoExcentrica } from './alinhamentoExcentrica.ts';
import type { DominioLigacao, FuncaoPecaTubulacao, Project } from '@hestia/model';
import { edicaoAtivaDoTipo, tipoComEdicao, usarEdicoesDoProjeto } from './tiposTubulacaoEdicao.ts';
import { TIPOS_VENTILACAO } from './tiposTubulacaoVentilacao.ts';
import { TIPOS_PLUVIAL } from './tiposTubulacaoPluvial.ts';
import { TIPOS_AGUA_QUENTE } from './tiposTubulacaoAguaQuente.ts';
import { TIPOS_GAS } from './tiposTubulacaoGas.ts';
import { TIPOS_INCENDIO } from './tiposTubulacaoIncendio.ts';
import { TIPOS_ELETROCALHA } from './tiposTubulacaoEletrocalha.ts';
import { TIPOS_AGUA_FRIA } from './tiposTubulacaoAguaFria.ts';
import { TIPOS_DUTO } from './tiposTubulacaoDuto.ts';

export type { AlinhamentoExcentrica };
export type { ComprimentoBarra, EmendaDeBarra };

// Tubo mínimo entre conexões vizinhas (mm). CONFERIR contra o fabricante/projeto; valor provisório (definição e motivo em `conformidadeConexoes.ts`).
export { TRECHO_MINIMO_ENTRE_CONEXOES };

/*
 * Tipos de tubulação (fase 2, ficha L1; equivalente às preferências de roteamento do Revit): cada tipo declara a família do trecho
 * de tubo, as conexões preferidas por ângulo (joelho 90° e 45°, tê, junção, luva, tampão) e as bitolas (DN, mm) permitidas. A
 * ferramenta Tubo acha o tipo pela família do trecho; família sem tipo cai nas regras fixas do domínio (`CONEXOES_POR_DOMINIO`).
 * Conexão que o tipo não oferece fica com id vazio: o encontro vira aviso, nunca uma peça inventada.
 */

/**
 * Raio mínimo de curvatura (mm) do tipo SEM CONEXÕES (eletroduto corrugado, ficha F2), por bitola. DADO EDITÁVEL, CONFERIR: o catálogo
 * transcrito não traz o raio. Regra provisória: `fatorDiametroExterno` × diâmetro externo da bitola (o `De` do catálogo); `porBitola`
 * (DN em mm → raio em mm) tem prioridade quando o dado do fabricante for conferido.
 */
export interface RaioMinimoCurvatura {
  fatorDiametroExterno: number;
  porBitola?: Readonly<Record<number, number>>;
}

export interface TipoTubulacao {
  id: string;
  rotulo: string;
  dominio: DominioLigacao;
  regras: RegrasConexao;
  /** DN (mm) permitidos para o trecho; `null` = qualquer. */
  bitolas: readonly number[] | null;
  /** Nome curto da linha de produto para os avisos. */
  linha: string;
  /** Tubo mínimo (mm) entre duas conexões vizinhas (ficha F1). CONFERIR contra o fabricante/projeto; valor provisório. */
  trechoMinimoEntreConexoes: number;
  /** Pares de categoria de peça que podem encostar sem tubo (ficha F1). Padrão vazio: toda emenda peça-peça exige tubo; nada é liberado por palpite. */
  paresDiretos: readonly ParDireto[];
  /**
   * Sem curva, luva nem tê (ficha F2: eletroduto corrugado, o 'conduit sem conexões' do Revit): o trecho muda de direção e de cota
   * livremente, no limite de `raioMinimoCurvatura`. As regras de conexão ficam vazias e `regrasDoTubo` devolve `null`.
   */
  semConexoes?: boolean;
  /** Raio mínimo de curvatura, só para tipo `semConexoes`. CONFERIR. */
  raioMinimoCurvatura?: RaioMinimoCurvatura;
  /**
   * Regras de conexão usadas quando o tipo `semConexoes` é traçado na ferramenta Tubo (ficha 031: eletroduto corrugado com
   * curvas, luva, tê e redução da biblioteca). A ferramenta Eletroduto segue flexível, sem peças, como antes.
   */
  regrasRigidas?: RegrasConexao;
  /**
   * Redução EXCÊNTRICA (ficha B6b): de que lado fica a geratriz comum das duas bocas, 'fundo' (padrão no esgoto, decisão do dono em
   * 2026-11-26) ou 'topo'. DADO EDITÁVEL, CONFERIR: o painel do tubo troca este valor (`definirAlinhamentoExcentrica`). O deslocamento em si
   * (Dx = (De - Db) / 2) vem do catálogo, lido da família da redução; este campo só escolhe o lado. Só o tipo cuja redução tem eixos
   * distintos usa o campo (a luva de redução soldável é concêntrica e o ignora). Convenção de sinal em `alinhamentoExcentrica.ts`.
   */
  alinhamentoExcentrica?: AlinhamentoExcentrica;
  /**
   * Barra (ficha F6b): comprimento máximo (mm) da barra, por tipo e/ou bitola. DADO EDITÁVEL, CONFERIR. Ausente: o máximo do parâmetro `L` da
   * família do tubo (6000 mm hoje) ou o provisório `COMPRIMENTO_BARRA_PROVISORIO`. Tipo `semConexoes` (corrugado em rolo) não tem barra.
   */
  comprimentoBarra?: ComprimentoBarra;
  /** Emenda entre barras (F6b): 'bolsa_direta', 'luva' ou 'uniao'. Ausente: bolsa direta se o tubo tem bolsa numa ponta, senão luva. DADO EDITÁVEL, CONFERIR. */
  emendaDeBarra?: EmendaDeBarra;
  /** `comprimentoBarra.padrao` segue a nota `barra.comprimentoTubo` do projeto (ficha M30); a edição do tipo ainda vale sobre a nota. */
  comprimentoBarraDaNota?: boolean;
  /** Declividade padrão (%; negativa desce no sentido do traçado, da peça rumo à prumada). Valor fixo do tipo; a nota `declividadeNota` e a edição do projeto valem sobre ele. */
  declividadePadrao?: number;
  /** Chave da nota de projeto (por DN, em mm) que dá a declividade padrão e o sinal que ela leva no traçado (-1 desce). CONFERIR: valor típico de mercado, nota editável. */
  declividadeNota?: { chave: (dn: number) => string; sinal: 1 | -1 };
  /** Preferência por faixa de DN (ficha M30): as regras da faixa valem sobre as do tipo para o DN dentro de [dnMin, dnMax]. */
  faixas?: readonly FaixaDeDn[];
  /**
   * Catálogo de peças que a série vende de verdade (ficha catálogo), por bitola e ângulo. Ausente = o catálogo da série do tubo
   * em `catalogoConexoes.ts` (chave `regras.tubo`). O encontro é casado com ele no resolvedor; o que a série não vende vira motivo
   * estruturado, com o nome da peça que faltou, nunca peça inventada.
   */
  catalogo?: CatalogoDaSerie;
}

/** Faixa de DN (mm, intervalo fechado) com regras próprias; função ausente deixa valer a do tipo e texto vazio = o tipo não oferece nessa faixa. */
export interface FaixaDeDn {
  dnMin: number;
  dnMax: number;
  regras: Partial<Record<FuncaoPecaTubulacao, string>>;
}

/** Regra provisória do raio mínimo (CONFERIR): vezes o diâmetro externo. NÃO é dado de catálogo nem de norma; é o valor editável de partida. */
export const FATOR_RAIO_MINIMO_PROVISORIO = 6;

export const TIPOS_TUBULACAO: readonly TipoTubulacao[] = [
  {
    id: 'pvc_esgoto',
    rotulo: 'Esgoto PVC',
    dominio: 'esgoto',
    linha: 'esgoto PVC',
    bitolas: [40, 50, 75, 100, 150, 200, 250],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    alinhamentoExcentrica: 'fundo',
    // Declividade padrão do esgoto pelas notas `decl.esgoto.*` (ficha M30); desce no sentido do traçado. CONFERIR: valor típico de mercado.
    declividadeNota: { chave: (dn) => (dn <= 75 ? 'decl.esgoto.ateDn75' : 'decl.esgoto.dn100ouMais'), sinal: -1 },
    regras: {
      tubo: 'fam_pvc_esgoto_tubo_corte',
      curva90: 'fam_pvc_esgoto_joelho90',
      curva45: 'fam_pvc_esgoto_joelho45',
      te: 'fam_pvc_esgoto_te',
      juncao45: 'fam_pvc_esgoto_juncao45',
      luva: 'fam_pvc_esgoto_luva',
      reducao: 'fam_pvc_esgoto_reducao_excentrica',
      tampao: 'fam_pvc_esgoto_tampao',
    },
  },
  {
    id: 'pvc_soldavel',
    rotulo: 'Água fria soldável',
    dominio: 'agua_fria',
    linha: 'água fria soldável',
    bitolas: [20, 25, 32, 40, 50, 60, 75, 85, 110],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    regras: {
      tubo: 'fam_pvc_soldavel_tubo_corte',
      curva90: 'fam_pvc_soldavel_joelho90',
      curva45: 'fam_pvc_soldavel_joelho45',
      te: 'fam_pvc_soldavel_te',
      juncao45: '',
      luva: 'fam_pvc_soldavel_luva',
      reducao: 'fam_pvc_soldavel_luva_reducao',
      tampao: 'fam_pvc_soldavel_tampao',
    },
  },
  {
    // Eletroduto rígido soldável do fabricante (ficha C3). SÓ as peças que o catálogo transcrito tem: curva 90° (DN 20, 25, 32) e luva
    // (DN 20 e 25; DN 32 não tem luva no catálogo). Curva 45° (valor típico de mercado, conferir) entra como peça neutra; tê, junção, redução e tampão NÃO existem: a regra fica vazia e o
    // encontro vira aviso, sem peça inventada. Bitolas = as do tubo do catálogo (CONFERIR).
    id: 'eletroduto_pvc_rigido',
    rotulo: 'Eletroduto PVC rígido soldável',
    dominio: 'eletroduto',
    linha: 'eletroduto rígido soldável do fabricante',
    bitolas: [20, 25, 32],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    regras: {
      tubo: 'fam_eletrica_tubo_corte',
      curva90: 'fam_eletrica_curva90',
      curva45: 'fam_eletroduto_curva45',
      te: 'fam_eletroduto_te_real',
      juncao45: '',
      luva: 'fam_eletrica_luva',
      reducao: 'fam_eletroduto_reducao_real',
      tampao: '',
    },
  },
  {
    // Eletroduto CORRUGADO (ficha F2): sem curva, luva nem tê (regras vazias); a ferramenta Eletroduto muda de direção e de
    // cota livremente, no limite do raio mínimo de curvatura (provisório, CONFERIR). Bitolas e medidas do catálogo do fabricante (CONFERIR).
    id: 'eletroduto_corrugado',
    rotulo: 'Eletroduto corrugado amarelo',
    dominio: 'eletroduto',
    linha: 'eletroduto corrugado amarelo do fabricante',
    bitolas: [20, 25, 32],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    semConexoes: true,
    raioMinimoCurvatura: { fatorDiametroExterno: FATOR_RAIO_MINIMO_PROVISORIO },
    regras: { tubo: 'fam_eletroduto_corrugado_amarelo', curva90: '', curva45: '', te: '', juncao45: '', luva: '', reducao: '', tampao: '' },
    regrasRigidas: {
      tubo: 'fam_eletroduto_corrugado_amarelo',
      curva90: 'fam_eletroduto_corrugado_curva90',
      curva45: 'fam_eletroduto_corrugado_curva45',
      te: 'fam_eletroduto_te_real',
      juncao45: '',
      luva: 'fam_eletroduto_corrugado_luva',
      reducao: 'fam_eletroduto_reducao_real',
      tampao: '',
    },
  },
  {
    // Eletroduto CORRUGADO (ficha F2): sem curva, luva nem tê (regras vazias); a ferramenta Eletroduto muda de direção e de
    // cota livremente, no limite do raio mínimo de curvatura (provisório, CONFERIR). Bitolas e medidas do catálogo do fabricante (CONFERIR).
    id: 'eletroduto_corrugado_reforcado',
    rotulo: 'Eletroduto corrugado reforçado',
    dominio: 'eletroduto',
    linha: 'eletroduto corrugado reforçado do fabricante',
    bitolas: [20, 25, 32],
    trechoMinimoEntreConexoes: TRECHO_MINIMO_ENTRE_CONEXOES,
    paresDiretos: [],
    semConexoes: true,
    raioMinimoCurvatura: { fatorDiametroExterno: FATOR_RAIO_MINIMO_PROVISORIO },
    regras: { tubo: 'fam_eletroduto_corrugado_reforcado', curva90: '', curva45: '', te: '', juncao45: '', luva: '', reducao: '', tampao: '' },
    regrasRigidas: {
      tubo: 'fam_eletroduto_corrugado_reforcado',
      curva90: 'fam_eletroduto_corrugado_curva90',
      curva45: 'fam_eletroduto_corrugado_curva45',
      te: 'fam_eletroduto_te_real',
      juncao45: '',
      luva: 'fam_eletroduto_corrugado_luva',
      reducao: 'fam_eletroduto_reducao_real',
      tampao: '',
    },
  },
  ...TIPOS_AGUA_FRIA,
  ...TIPOS_DUTO,
  ...TIPOS_VENTILACAO,
  ...TIPOS_PLUVIAL,
  ...TIPOS_AGUA_QUENTE,
  ...TIPOS_GAS,
  ...TIPOS_INCENDIO,
  ...TIPOS_ELETROCALHA,
];

/** Catálogo de peças reais da série do tipo (ficha catálogo): o do tipo, senão o da série do tubo. */
export const catalogoDoTipo = (tipo: TipoTubulacao | undefined): CatalogoDaSerie | undefined =>
  tipo === undefined ? undefined : tipo.catalogo ?? catalogoDaSerie(tipo.regras.tubo);

/** Alinhamento da redução excêntrica do tipo (o padrão 'fundo' se o tipo não declara). */
export const alinhamentoDoTipo = (tipo: TipoTubulacao | undefined): AlinhamentoExcentrica => tipo?.alinhamentoExcentrica ?? ALINHAMENTO_PADRAO;

// O motor (`posicionarConexao`) lê o alinhamento do tipo pela família da redução: o campo do tipo é a única fonte.
registrarFonteDeAlinhamento((reducaoId) => {
  const tipo = TIPOS_TUBULACAO.find((t) => t.regras.reducao === reducaoId);
  return tipo ? (edicaoAtivaDoTipo(tipo.id)?.alinhamentoExcentrica ?? tipo.alinhamentoExcentrica) : undefined;
});

/** O tipo de tubulação do trecho `tuboId` tem redução excêntrica com alinhamento editável? (o seletor do painel só aparece nele). */
export function tipoTemAlinhamentoExcentrica(tuboId: string): boolean {
  return tipoDaFamiliaDeTubo(tuboId)?.alinhamentoExcentrica !== undefined;
}

/**
 * Troca o alinhamento da redução excêntrica do tipo do trecho `tuboId` ('fundo' ou 'topo'). Vale para os próximos traçados, trocas de
 * bitola e movimentos; o que já está desenhado não muda. Devolve falso se o tipo não tem o campo.
 */
/**
 * Contador das edições dos tipos (os `definir*` abaixo mudam a tabela em memória sem mexer no projeto): quem guarda resultados por projeto
 * (`diagnosticarRede`) inclui o número na chave para não devolver um resultado de antes da edição.
 */
let geracaoDosTipos = 0;
export const geracaoDosTiposDeTubulacao = (): number => geracaoDosTipos;

export function definirAlinhamentoExcentrica(tuboId: string, valor: AlinhamentoExcentrica): boolean {
  const tipo = tipoDaFamiliaDeTubo(tuboId);
  if (!tipo || tipo.alinhamentoExcentrica === undefined) return false;
  tipo.alinhamentoExcentrica = valor;
  geracaoDosTipos++;
  return true;
}

/** Troca o comprimento da barra (mm, todas as bitolas) do tipo do trecho `tuboId` (F6b). Devolve falso se o tipo não existe ou é sem barra. */
export function definirComprimentoBarra(tuboId: string, mm: number | undefined): boolean {
  const tipo = tipoDaFamiliaDeTubo(tuboId);
  if (!tipo || tipo.semConexoes) return false;
  if (mm === undefined) delete tipo.comprimentoBarra;
  else tipo.comprimentoBarra = { padrao: mm };
  geracaoDosTipos++;
  return true;
}

/** Troca a emenda de barra do tipo do trecho `tuboId` (`undefined` volta ao padrão derivado). Devolve falso se o tipo não existe ou é sem barra. */
export function definirEmendaDeBarra(tuboId: string, emenda: EmendaDeBarra | undefined): boolean {
  const tipo = tipoDaFamiliaDeTubo(tuboId);
  if (!tipo || tipo.semConexoes) return false;
  if (emenda === undefined) delete tipo.emendaDeBarra;
  else tipo.emendaDeBarra = emenda;
  geracaoDosTipos++;
  return true;
}

/**
 * Tipo cujo trecho de tubo é a família `tuboId`. Com o projeto `p` (ficha M30), o tipo vem com as edições do projeto por cima (uma cópia;
 * a tabela não muda) e o espelho de edições do motor é atualizado de passagem.
 */
export function tipoDaFamiliaDeTubo(tuboId: string, p?: Pick<Project, 'tiposTubulacaoEdicoes' | 'notasProjeto'>): TipoTubulacao | undefined {
  if (p) usarEdicoesDoProjeto(p);
  const tipo = TIPOS_TUBULACAO.find((t) => t.regras.tubo === tuboId);
  return tipo && p ? tipoComEdicao(tipo, p) : tipo;
}

const REDUCAO_PADRAO_POR_DOMINIO: Readonly<Record<string, string>> = { eletroduto: 'fam_eletroduto_reducao' };

/**
 * Regras de conexão para o trecho de tubo `tuboId`: as do tipo (`null` se o tipo é `semConexoes`), senão as fixas do domínio (esgoto
 * genérico), senão `null`. Com `p`, valem as edições do projeto; para a preferência por faixa de DN use `regrasDoTuboParaDn`.
 * Quando o tipo não declara redução, o domínio oferece a peça padrão (`REDUCAO_PADRAO_POR_DOMINIO`), sem mudar o catálogo do tipo.
 */
export function regrasDoTubo(tuboId: string, dominio: string, p?: Pick<Project, 'tiposTubulacaoEdicoes' | 'notasProjeto'>): RegrasConexao | null {
  const tipo = tipoDaFamiliaDeTubo(tuboId, p);
  if (tipo?.semConexoes) return null; // corrugado: nenhuma peça (ficha F2)
  const regras = tipo?.regras ?? CONEXOES_POR_DOMINIO[dominio] ?? null;
  if (!regras) return null;
  const padrao = REDUCAO_PADRAO_POR_DOMINIO[dominio];
  return padrao && regras.reducao === '' ? { ...regras, reducao: padrao } : regras;
}

export type ResultadoBitola = { ok: true } | { ok: false; motivo: string };

/** O DN está na lista do tipo? Fora da lista é recusado com o motivo (e as bitolas que valem). */
export function bitolaPermitida(tuboId: string, dn: number, p?: Pick<Project, 'tiposTubulacaoEdicoes' | 'notasProjeto'>): ResultadoBitola {
  const tipo = tipoDaFamiliaDeTubo(tuboId, p);
  if (!tipo?.bitolas || tipo.bitolas.includes(dn)) return { ok: true };
  return { ok: false, motivo: `DN ${dn} não existe na linha ${tipo.linha}. Bitolas: ${tipo.bitolas.join(', ')}.` };
}

/** Bitolas (mm) que o tipo do trecho oferece, ou `null` quando vale qualquer. */
export function bitolasDoTubo(tuboId: string): readonly number[] | null {
  return tipoDaFamiliaDeTubo(tuboId)?.bitolas ?? null;
}
