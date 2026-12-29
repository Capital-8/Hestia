/*
 * Desenho, legenda, chamada e quantitativo das placas de sinalização de emergência.
 * Módulo puro (sem render, sem interface): parte do `facePlaca` já existente e devolve geometria em METROS
 * no plano do nível (planta), além das combinações numeradas da legenda e do quantitativo.
 * Sem nomes de normas, órgãos ou terceiros. Valores típicos de mercado (conferir) quando aplicável.
 */
import { formatQuantity } from '../../unitsFormat.ts';
import { defaultUnits, unitsOf, type ResolvedUnits } from '../../units.ts';
import type { Lang } from '../../i18n.ts';
import type { Component, Id, Project } from '../../types.ts';
import type { Familia, Valor } from '../tipos.ts';
import { tentar, type Env } from '../expressao.ts';
import { openingTypeById } from '../../openingNominal.ts';
import { setaDaPlaca, textoPadraoPlaca } from './placaFace.ts';
import { FONTE_CHAMADA_MM, RAIO_CHAMADA_MM } from './chamadaBalao.ts';
import {
  CONTEUDOS_PLACA,
  FACES_PLACA,
  MONTAGENS_PLACA,
  MODOS_FACE,
  TECNOLOGIAS_FACE,
  type ConteudoFace,
  type ConteudoPlaca,
  type FaceDaPlaca,
  type ModoFace,
  type MontagemPlaca,
  type SetaPlaca,
  type TecnologiaFace,
} from './placaFaceTipos.ts';

export { setaDaPlaca } from './placaFace.ts';
export type { ModoPlantaPlaca, SetaPlaca } from './placaFaceTipos.ts';

/** Maior lado do desenho da placa na planta, em mm de papel (tamanho de símbolo, independente do tamanho real; ajustável por opção). */
export const LARGURA_PAPEL_PLACA_MM = 7.5;
/** Raio do círculo da chamada numerada, em mm de papel (alias da constante única do balão compartilhada com o preventivo). */
export const RAIO_CHAMADA_PLACA_MM = RAIO_CHAMADA_MM;
/** Corpo do número da chamada, em mm de papel (alias da constante única do balão compartilhada com o preventivo). */
export const FONTE_CHAMADA_PLACA_MM = FONTE_CHAMADA_MM;
/** Raio do símbolo com código (círculo, quadrado ou losango), em mm de papel. */
export const RAIO_CODIGO_PLACA_MM = 4;
/** Raio dos pontos de fixação, em mm de papel (marcas mínimas). */
export const RAIO_FIXACAO_PLACA_MM = 0.22;
/** Corpo do código (modo símbolo com código), em mm de papel. */
export const FONTE_CODIGO_PLACA_MM = 1.9;
/** Corpo da linha de largura × altura (modo símbolo com código), em mm de papel. */
export const FONTE_DIMENSOES_PLACA_MM = 1.5;
/** Fluxo padrão da placa iluminada (lm). CONFERIR: valor típico de mercado (conferir). */
export const FLUXO_PADRAO_PLACA_LM = 30;
/** Potência padrão da placa iluminada (W). CONFERIR: valor típico de mercado (conferir). */
export const POTENCIA_PADRAO_PLACA_W = 3;
/** Altura da base que separa o círculo (>= 1,80 m) do losango (> 0,50 m) no símbolo com código. */
export const BASE_PLACA_CIRCULO_M = 1.8;
/** Altura da base que separa o quadrado (<= 0,50 m) do losango no símbolo com código. */
export const BASE_PLACA_QUADRADO_M = 0.5;

export type FormaSimboloCodigoPlaca = 'circulo' | 'quadrado' | 'losango';

export interface DadosPlacaDesenho {
  /** Unidades do projeto para a altura anotada; ausente = padrão do idioma. */
  unidades?: ResolvedUnits;
  familiaId: Id;
  /** Conteúdo da face: os das placas paramétricas e os dois marcadores do plano de emergência. */
  conteudo: ConteudoFace;
  modo: ModoFace;
  /** Texto principal efetivo (o informado ou o padrão do idioma). */
  texto: string;
  texto2?: string;
  lang: Lang;
  tecnologia: TecnologiaFace;
  face: FaceDaPlaca;
  montagem: MontagemPlaca;
  larguraMm: number;
  alturaMm: number;
  /** Altura da base (piso → base) em mm, como no parâmetro `hInst`. */
  baseMm: number;
  /** Altura da anotação da placa (m), editável; padrão = base em metros. */
  alturaAnotacaoM: number;
  fluxoLm: number;
  potenciaW: number;
  seta: SetaPlaca;
  /** Plano local (y, mm) onde o desenho da planta encosta; ausente = face da parede (0). */
  planoYMm?: number;
  /** Centro local (x, y em mm) e lado (mm) do poste que sustenta a placa. */
  posteMm?: [number, number, number];
}
export type DadosPlaca = DadosPlacaDesenho;

/** `true` para as famílias de placa com face paramétrica (as cinco `fam_inc_placa_*` da biblioteca). */
export function ehFamiliaPlacaParametrica(familia: Pick<Familia, 'id' | 'parametros'> | undefined): boolean {
  return familia !== undefined && familia.id.startsWith('fam_inc_placa_') && familia.parametros.some((p) => p.id === 'conteudo');
}

/** Famílias dos marcadores do plano de emergência que recebem a mesma face/desenho das placas. */
const CONTEUDO_DA_FAMILIA_DE_EMERGENCIA: Readonly<Record<string, 'voce_aqui' | 'ponto_encontro'>> = {
  fam_inc_voce_aqui: 'voce_aqui',
  fam_inc_ponto_encontro: 'ponto_encontro',
};

/** Lado do poste do ponto de encontro (mm). */
export const LADO_POSTE_PONTO_ENCONTRO = 60;

/**
 * Famílias desenhadas como placa na planta, na legenda e no quantitativo: as paramétricas e os marcadores do plano de
 * emergência ("você está aqui" e ponto de encontro).
 */
export function ehFamiliaPlacaDePlanta(familia: Pick<Familia, 'id' | 'parametros'> | undefined): boolean {
  return ehFamiliaPlacaParametrica(familia) || (familia !== undefined && CONTEUDO_DA_FAMILIA_DE_EMERGENCIA[familia.id] !== undefined);
}

/**
 * Modo que a face desenha quando a placa NÃO tem o campo `modo` gravado (projeto salvo antes do campo): `figura`, como antes.
 * Placa criada agora grava o padrão da família (`modoPadraoDaPlaca`), então o padrão novo vale só para placa nova.
 */
export const MODO_SEM_CAMPO_PLACA: ModoFace = 'figura';

/** Padrão do modo da face na família de placa: é o que a placa nova grava ao ser criada ou sugerida. */
export function modoPadraoDaPlaca(familia: Pick<Familia, 'parametros'> | undefined): ModoFace {
  const padrao = familia?.parametros.find((p) => p.id === 'modo')?.padrao;
  return typeof padrao === 'string' && (MODOS_FACE as readonly string[]).includes(padrao) ? (padrao as ModoFace) : MODO_SEM_CAMPO_PLACA;
}

/**
 * Valores que a placa resolve com o `modo` que ela desenha: sem o campo na instância nem no tipo, vale `MODO_SEM_CAMPO_PLACA`
 * (projeto salvo abre igual). Famílias que não são placa paramétrica devolvem os valores como estão.
 */
export function valoresComModoDaPlaca(
  familia: Familia | undefined,
  tipoId: Id | null | undefined,
  valores: Record<string, Valor> | undefined,
): Record<string, Valor> | undefined {
  if (!familia || !ehFamiliaPlacaParametrica(familia)) return valores;
  if (valores?.modo !== undefined) return valores;
  const tipo = familia.tipos.find((t) => t.id === (tipoId ?? familia.tipoPadrao));
  if (tipo?.valores.modo !== undefined) return valores;
  return { ...(valores ?? {}), modo: MODO_SEM_CAMPO_PLACA };
}

/** Avalia o ambiente da família (valores do tipo/instância e fórmulas) sem depender do motor. */
export function ambientePlaca(familia: Familia, tipoId: Id | null | undefined, valoresBrutos?: Record<string, Valor>): Env {
  const values = valoresComModoDaPlaca(familia, tipoId, valoresBrutos);
  const tipo = familia.tipos.find((t) => t.id === (tipoId ?? familia.tipoPadrao));
  const env: Record<string, Valor> = { ...(values ?? {}) };
  for (const p of familia.parametros) {
    if (p.formula === undefined) env[p.id] = values?.[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
  }
  for (let rodada = 0; rodada <= familia.parametros.length; rodada++) {
    let mudou = false;
    for (const p of familia.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok && env[p.id] !== r.valor) {
        env[p.id] = r.valor;
        mudou = true;
      }
    }
    if (!mudou) break;
  }
  return env;
}

function texto(env: Env, id: string): string {
  const v = env[id];
  return typeof v === 'string' ? v.trim() : '';
}

function numero(env: Env, id: string): number | undefined {
  const v = env[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function opcao<T extends string>(valor: unknown, opcoes: readonly T[], padrao: T): T {
  return typeof valor === 'string' && (opcoes as readonly string[]).includes(valor) ? (valor as T) : padrao;
}

/** Dados normalizados da placa a partir da família e do ambiente resolvido; `null` se não for placa paramétrica. */
export function dadosPlacaDesenho(familia: Familia, env: Env, lang: Lang = 'pt'): DadosPlacaDesenho | null {
  if (CONTEUDO_DA_FAMILIA_DE_EMERGENCIA[familia.id] !== undefined) return dadosDoMarcadorDeEmergencia(familia, env, lang);
  if (!ehFamiliaPlacaParametrica(familia)) return null;
  const conteudo = opcao<ConteudoPlaca>(env.conteudo, CONTEUDOS_PLACA, 'saida_direita');
  const modo = opcao<ModoFace>(env.modo, MODOS_FACE, 'figura');
  const tecnologia = opcao<TecnologiaFace>(env.tecnologia, TECNOLOGIAS_FACE, 'fotoluminescente');
  const face = opcao<FaceDaPlaca>(env.face, FACES_PLACA, 'simples');
  const montagem = opcao<MontagemPlaca>(env.montagem, MONTAGENS_PLACA, 'parede');
  const larguraMm = Math.max(numero(env, 'L') ?? 300, 1);
  const alturaMm = Math.max(numero(env, 'A') ?? 150, 1);
  const baseMm = Math.max(numero(env, 'hInst') ?? 0, 0);
  const informado = texto(env, 'texto');
  const textoPrincipal = informado !== '' ? informado : textoPadraoPlaca(conteudo, lang);
  const texto2 = texto(env, 'texto2');
  const alturaInformada = numero(env, 'alturaAnot');
  return {
    familiaId: familia.id,
    conteudo,
    modo,
    texto: textoPrincipal,
    ...(texto2 !== '' ? { texto2 } : {}),
    lang,
    tecnologia,
    face,
    montagem,
    larguraMm,
    alturaMm,
    baseMm,
    alturaAnotacaoM: alturaInformada ?? baseMm / 1000,
    fluxoLm: numero(env, 'fluxo') ?? FLUXO_PADRAO_PLACA_LM,
    potenciaW: numero(env, 'potencia') ?? POTENCIA_PADRAO_PLACA_W,
    seta: setaDaPlaca(conteudo),
  };
}

/** Modo da face do ponto de encontro: sem o parâmetro (projeto antigo), com as palavras. */
export function modoDoPontoDeEncontro(env: Env): ModoFace {
  return env.modo === 'figura' ? 'figura' : 'figura_texto';
}

/** Dados de desenho de "você está aqui" (painel de parede) e do ponto de encontro (placa no poste). */
function dadosDoMarcadorDeEmergencia(familia: Familia, env: Env, lang: Lang): DadosPlacaDesenho {
  const conteudo = CONTEUDO_DA_FAMILIA_DE_EMERGENCIA[familia.id]!;
  const encontro = conteudo === 'ponto_encontro';
  const larguraMm = Math.max(numero(env, 'L') ?? 600, 1);
  const alturaMm = Math.max(numero(env, 'A') ?? (encontro ? 600 : 450), 1);
  const baseMm = encontro ? Math.max((numero(env, 'H') ?? 2400) - alturaMm, 0) : Math.max(numero(env, 'hInst') ?? 1300, 0);
  const espessura = Math.max(numero(env, 'P') ?? 20, 1);
  return {
    familiaId: familia.id,
    conteudo,
    modo: encontro ? modoDoPontoDeEncontro(env) : 'figura_texto',
    texto: textoPadraoPlaca(conteudo, lang),
    lang,
    tecnologia: 'fotoluminescente',
    face: 'simples',
    montagem: 'parede',
    larguraMm,
    alturaMm,
    baseMm,
    alturaAnotacaoM: baseMm / 1000,
    fluxoLm: FLUXO_PADRAO_PLACA_LM,
    potenciaW: POTENCIA_PADRAO_PLACA_W,
    seta: null,
    // A placa do ponto de encontro fica na frente do poste, no meio da peça (não na origem dela).
    ...(encontro
      ? {
          // `yPlaca` é a frente da placa na família atual; sem ele (projeto antigo) a placa fica no eixo do poste.
          planoYMm: numero(env, 'yPlaca') ?? larguraMm / 2 - espessura / 2,
          posteMm: [larguraMm / 2, larguraMm / 2, LADO_POSTE_PONTO_ENCONTRO] as [number, number, number],
        }
      : {}),
  };
}

/** Caixa local (m) das peças da placa em função dos parâmetros (chapa/caixa fina ou bandeira), sem resolver a face 3D. */
export function caixaLocalDaPlaca(
  familia: Familia,
  c: Pick<Component, 'typeId' | 'values'>,
): { min: [number, number, number]; max: [number, number, number] } | null {
  if (!ehFamiliaPlacaParametrica(familia)) return null;
  const env = ambientePlaca(familia, c.typeId, c.values);
  const num = (id: string, padrao: number): number => {
    const v = env[id];
    return typeof v === 'number' && Number.isFinite(v) ? v : padrao;
  };
  const L = Math.max(num('L', 300), 1);
  const A = Math.max(num('A', 150), 1);
  const h = Math.max(num('hInst', 0), 0);
  const E = Math.max(num('Eface', env.tecnologia === 'iluminada' ? 60 : 3), 1);
  if (env.montagem === 'bandeira') {
    return { min: [-E / 2000, -L / 1000, h / 1000], max: [E / 2000, 0, (h + A) / 1000] };
  }
  return { min: [0, 0, h / 1000], max: [L / 1000, E / 1000, (h + A) / 1000] };
}

/** Dados normalizados por instância imutável (família + tipo + valores + idioma): mover a placa reaproveita os mesmos dados. */
const DADOS_PLACA_COMPONENTE = new WeakMap<Component, { familias: unknown; lang: Lang; unidades: ResolvedUnits; dados: DadosPlacaDesenho | null }>();

/** Dados da placa do componente; `null` quando a família do projeto não é placa paramétrica. */
export function dadosPlacaDoComponente(p: Project, c: Component, langInformado?: Lang): DadosPlacaDesenho | null {
  const familias = p.componentFamilies;
  const familia = familias?.[c.familyId];
  if (!familia) return null;
  const lang = langInformado ?? p.lang ?? 'pt';
  const guardado = DADOS_PLACA_COMPONENTE.get(c);
  const unidades = unitsOf(p, lang);
  if (guardado && guardado.familias === familias && guardado.lang === lang && guardado.unidades === unidades) return guardado.dados;
  const base = dadosPlacaDesenho(familia, ambientePlaca(familia, c.typeId, c.values), lang);
  const dados = base && { ...base, unidades };
  DADOS_PLACA_COMPONENTE.set(c, { familias, lang, unidades, dados });
  return dados;
}

export function fmtCompacto(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}

function fmtCurtoComLang(n: number, lang: Lang): string {
  const s = String(Number(n.toFixed(2))); // units-ok: fluxo (lm) e potência (W): não são medidas do projeto
  return lang === 'en' ? s : s.replace('.', ','); // units-ok: fluxo (lm) e potência (W): não são medidas do projeto
}

/** Texto de largura × altura em mm para o símbolo com código. */
export function textoDimensoesPlaca(larguraMm: number, alturaMm: number): string {
  return `${fmtCompacto(larguraMm)} × ${fmtCompacto(alturaMm)} mm`;
}

/** Forma do símbolo com código conforme a altura da base: círculo >= 1,80 m; quadrado <= 0,50 m; losango no meio. */
export function formaSimboloCodigoPlaca(baseM: number): FormaSimboloCodigoPlaca {
  if (baseM >= BASE_PLACA_CIRCULO_M) return 'circulo';
  if (baseM <= BASE_PLACA_QUADRADO_M) return 'quadrado';
  return 'losango';
}

const CODIGOS_CURTOS: Readonly<Record<Exclude<ConteudoFace, `saida_${string}`>, string>> = {
  voce_aqui: 'VA',
  ponto_encontro: 'PE',
  extintor: 'EXT',
  mangotinho: 'MNG',
  abrigo_hidrante: 'HID',
  hidrante: 'HDR',
  alarme_sonoro: 'ALM',
  acionador_alarme: 'ACM',
  telefone_emergencia: 'TEL',
  proibido_fumar: 'PFU',
  proibido_elevador_incendio: 'PEI',
  risco_choque_eletrico: 'RCE',
};

/** Código curto do conteúdo para o símbolo da planta. */
export function codigoPlacaConteudo(conteudo: ConteudoFace, lang: Lang = 'pt'): string {
  if (conteudo.startsWith('saida_')) return textoPadraoPlaca(conteudo, lang);
  return CODIGOS_CURTOS[conteudo as Exclude<ConteudoFace, `saida_${string}`>] ?? conteudo;
}

/** Símbolo gráfico da seta (texto curto); vazio quando o conteúdo não tem seta. */
export function simboloSetaPlaca(seta: SetaPlaca): string {
  switch (seta) {
    case 'direita': return '→';
    case 'diag_sup_dir': return '↗';
    case 'cima': return '↑';
    case 'diag_sup_esq': return '↖';
    case 'esquerda': return '←';
    case 'diag_inf_esq': return '↙';
    case 'baixo': return '↓';
    case 'diag_inf_dir': return '↘';
    case 'escada_subindo': return '↑';
    case 'escada_descendo': return '↓';
    case 'escada_subindo_esq': return '↖';
    case 'escada_descendo_esq': return '↙';
    default: return '';
  }
}

/** Anotação editável da placa iluminada: fluxo (lm), potência (W) e altura (m). */
export function textoAnotacaoIluminadaPlaca(dados: Pick<DadosPlacaDesenho, 'fluxoLm' | 'potenciaW' | 'alturaAnotacaoM' | 'lang' | 'unidades'>): string {
  const fluxo = fmtCurtoComLang(dados.fluxoLm, dados.lang);
  const potencia = fmtCurtoComLang(dados.potenciaW, dados.lang);
  return `${fluxo} lm · ${potencia} W · ${formatQuantity(dados.unidades ?? defaultUnits(dados.lang), 'length', dados.alturaAnotacaoM, { decimals: 2 })}`;
}

/** Ângulo (rad) girado para o texto ficar legível na planta (nunca de cabeça para baixo), na faixa (-π/2, π/2]. */
export function anguloLeituraPlaca(rad: number): number {
  const pi = Math.PI;
  let a = rad % pi;
  if (a > pi / 2) a -= pi;
  if (a <= -pi / 2) a += pi;
  return a;
}

/** Largura do vão (m) da porta que hospeda a placa (montagem sobre a porta ou na folha); `undefined` sem porta. */
export function vaoDaPortaDaPlaca(p: Pick<Project, 'elements' | 'openingTypes'>, c: Component): number | undefined {
  const h = c.hospedeiro;
  if (h?.tipo !== 'abertura') return undefined;
  const o = p.elements[h.id];
  if (o?.kind !== 'door') return undefined;
  const w = openingTypeById(p, o.typeId)?.width;
  return w !== undefined && Number.isFinite(w) && w > 0 ? w : undefined;
}
