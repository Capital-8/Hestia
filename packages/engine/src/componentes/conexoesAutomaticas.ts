import type { Familia } from '@hestia/model';
import { catalogoDaSerie, type MotivoPecaFaltante, type PecaDaComposicao } from './catalogoConexoes.ts';
import type { PontoSegmento } from './orientarSegmento.ts';
import { posicionarConexao, TOLERANCIA_ANGULO, type ConexaoEncontro, type PosicaoConexao, type RegrasConexao, type SecaoDuto, type TipoConexao } from './posicaoConexao.ts';
import { resolverNo, type SolucaoNo } from './resolvedorNo.ts';

// `posicionarConexao` e os tipos da decisão moraram aqui até a ficha B2; seguem exportados daqui (e do índice) como antes.
export { posicionarConexao, TOLERANCIA_ANGULO };
export type { ConexaoEncontro, PosicaoConexao, RegrasConexao, SecaoDuto, TipoConexao };

/*
 * Conexões automáticas de tubos (ficha C6, CONTRATO §7): dado o encontro de trechos, decide qual conexão da família do domínio
 * entra (luva, curva 90°, curva 45°, redução, tê, junção 45°) e como posicionar a instância. Funções puras e determinísticas.
 * Unidades: pontos em metros, diâmetros nominais (DN) em mm, ângulos em graus nas regras e em radianos na orientação.
 */

/** Regras por domínio; domínio sem entrada não ganha conexão automática (a ferramenta avisa). */
export const CONEXOES_POR_DOMINIO: Readonly<Record<string, RegrasConexao>> = {
  esgoto: {
    tubo: 'fam_tubo_esgoto',
    curva90: 'fam_esgoto_curva90',
    curva45: 'fam_esgoto_curva45',
    te: 'fam_esgoto_te',
    juncao45: 'fam_esgoto_juncao45',
    luva: 'fam_esgoto_luva',
    reducao: 'fam_esgoto_reducao',
    tampao: 'fam_esgoto_tampao',
  },
  // Eletroduto real (ficha elet-duto-real): conexões automáticas dos cantos e entradas para as famílias reais novas.
  eletroduto: {
    tubo: 'fam_eletroduto_rigido_pvc_cinza',
    curva90: 'fam_eletroduto_curva90_real',
    curva45: 'fam_eletroduto_curva45_real',
    te: 'fam_eletroduto_te_real',
    juncao45: '',
    luva: 'fam_eletroduto_luva_real',
    reducao: 'fam_eletroduto_reducao_real',
    tampao: '',
  },
};

/** Família de tubo do primeiro domínio cujo tubo real existe no projeto; `undefined` se nenhum (a ferramenta usa o padrão). */
export function idTuboDoProjeto(familias: Readonly<Record<string, unknown>> | undefined): string | undefined {
  for (const r of Object.values(CONEXOES_POR_DOMINIO)) if (familias?.[r.tubo] !== undefined) return r.tubo;
  return undefined;
}

/** Trecho reto entre `a` e `b` (m) com o diâmetro nominal em mm. */
export interface TrechoEncontro {
  a: PontoSegmento;
  b: PontoSegmento;
  dn: number;
  /** Sistema/domínio do trecho; trechos de sistemas diferentes nunca formam nó. */
  dominio?: string;
  /** Duto: seção real L × A (mm), aditivo; sem ela vale só o DN. */
  secao?: SecaoDuto;
}

/** Resultado de uma avaliação: a conexão (ou `null`) e o aviso em português quando não há conexão a inserir. */
export interface ResultadoConexao {
  conexao: ConexaoEncontro | null;
  aviso: string | null;
  /** Trechos colineares no mesmo DN num tipo sem luva: emendam direto (sem peça e sem bloquear a ligação). */
  direto?: boolean;
  /** Só `angulo_sem_peca` (ângulo sem conexão no tipo): a interface acrescenta a sugestão de cota (ficha B9). */
  codigo?: 'angulo_sem_peca' | 'peca_fora_do_catalogo' | 'sistemas_diferentes';
  /** Catálogo (ficha catálogo): motivo estruturado com a peça que faltou, quando a série não vende a conexão. */
  motivoPeca?: MotivoPecaFaltante;
  /** Catálogo: a série não vende a peça inteira, mas a combinação abaixo resolve o encontro (ex.: tê + redução). */
  composicao?: readonly PecaDaComposicao[];
  /** Texto da combinação possível. */
  motivoComposicao?: string;
}

type V3 = [number, number, number];

/** Direção (não normalizada) de `de` rumo a `para`; o resolvedor normaliza e trata o vetor nulo como trecho nulo. */
const vetor = (de: PontoSegmento, para: PontoSegmento): V3 => [para[0] - de[0], para[1] - de[1], para[2] - de[2]];

/** Traduz a solução do resolvedor para o resultado histórico `{ conexao, aviso }`. `direto` (tipo sem luva) mantém o aviso de peça ausente. */
function emResultado(s: SolucaoNo): ResultadoConexao {
  if (s.status === 'ok') {
    return {
      conexao: s.conexao,
      aviso: null,
      ...(s.composicao === undefined ? {} : { composicao: s.composicao }),
      ...(s.motivoComposicao === undefined ? {} : { motivoComposicao: s.motivoComposicao }),
    };
  }
  if (s.status === 'direto') return { conexao: null, aviso: `Este tipo de tubulação não tem ${NOME_DO_TIPO.luva}: o trecho fica sem essa conexão.`, direto: true };
  // `ajustada` (curva entre DN diferentes, com redução no tipo) é da troca de bitola; o desenho de trecho novo não insere a redução e mantém o aviso de sempre.
  if (s.status === 'ajustada') return { conexao: null, aviso: 'Curva entre bitolas diferentes: coloque uma redução num trecho reto antes da curva.' };
  return {
    conexao: null,
    aviso: s.motivo,
    ...(s.codigo === 'angulo_sem_peca' || s.codigo === 'peca_fora_do_catalogo' || s.codigo === 'sistemas_diferentes' ? { codigo: s.codigo } : {}),
    ...(s.motivoPeca === undefined ? {} : { motivoPeca: s.motivoPeca }),
  };
}

const NOME_DO_TIPO: Record<TipoConexao, string> = { luva: 'luva', curva90: 'joelho ou curva de 90°', curva45: 'joelho ou curva de 45°', reducao: 'redução', te: 'tê', juncao45: 'junção de 45°' };

/**
 * Conexão para o encontro das pontas `pontaA` de `trechoA` e `pontaB` de `trechoB` (as duas no mesmo ponto), com o aviso do motivo
 * quando não há conexão. Camada fina sobre `resolverNo`: ver as regras lá (180° luva ou redução, 90°, 135°, avisos).
 */
export function avaliarEncontro(trechoA: TrechoEncontro, pontaA: 'a' | 'b', trechoB: TrechoEncontro, pontaB: 'a' | 'b', regras: RegrasConexao, familias?: Readonly<Record<string, Familia>>): ResultadoConexao {
  const sai = (t: TrechoEncontro, p: 'a' | 'b'): V3 => (p === 'a' ? vetor(t.a, t.b) : vetor(t.b, t.a));
  return emResultado(
    resolverNo({
      tipo: { regras, catalogo: catalogoDaSerie(regras.tubo) },
      familias,
      no: {
        tipo: 'encontro',
        trechos: [
          { direcao: sai(trechoA, pontaA), dn: trechoA.dn, ...(trechoA.dominio === undefined ? {} : { dominio: trechoA.dominio }), ...(trechoA.secao === undefined ? {} : { secao: trechoA.secao }) },
          { direcao: sai(trechoB, pontaB), dn: trechoB.dn, ...(trechoB.dominio === undefined ? {} : { dominio: trechoB.dominio }), ...(trechoB.secao === undefined ? {} : { secao: trechoB.secao }) },
        ],
      },
    }),
  );
}

/** Conexão do encontro (ou `null`); o motivo da ausência sai de `avaliarEncontro`. */
export function conexaoParaEncontro(trechoA: TrechoEncontro, pontaA: 'a' | 'b', trechoB: TrechoEncontro, pontaB: 'a' | 'b', regras: RegrasConexao): ConexaoEncontro | null {
  return avaliarEncontro(trechoA, pontaA, trechoB, pontaB, regras).conexao;
}

/**
 * Derivação: a ponta `pontaRamal` do ramal toca o MEIO do trecho principal em `ponto` (o principal será dividido em dois).
 * Camada fina sobre `resolverNo`: ramal a 90° do principal tê; a 45° junção 45°; outro ângulo sem conexão e com aviso.
 */
export function avaliarDerivacao(principal: TrechoEncontro, ponto: PontoSegmento, ramal: TrechoEncontro, pontaRamal: 'a' | 'b', regras: RegrasConexao): ResultadoConexao {
  const dirRamal = pontaRamal === 'a' ? vetor(ramal.a, ramal.b) : vetor(ramal.b, ramal.a);
  return emResultado(
    resolverNo({
      tipo: { regras, catalogo: catalogoDaSerie(regras.tubo) },
      no: {
        tipo: 'derivacao',
        principal: {
          rumoA: vetor(ponto, principal.a),
          rumoB: vetor(ponto, principal.b),
          dn: principal.dn,
          ...(principal.dominio === undefined ? {} : { dominio: principal.dominio }),
          ...(principal.secao === undefined ? {} : { secao: principal.secao }),
        },
        ramal: { direcao: dirRamal, dn: ramal.dn, ...(ramal.dominio === undefined ? {} : { dominio: ramal.dominio }), ...(ramal.secao === undefined ? {} : { secao: ramal.secao }) },
      },
    }),
  );
}

/** Conexão da derivação (ou `null`). */
export function conexaoParaDerivacao(principal: TrechoEncontro, ponto: PontoSegmento, ramal: TrechoEncontro, pontaRamal: 'a' | 'b', regras: RegrasConexao): ConexaoEncontro | null {
  return avaliarDerivacao(principal, ponto, ramal, pontaRamal, regras).conexao;
}

