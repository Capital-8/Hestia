import type { Component, Id, Project } from './types.ts';
import type { Familia, Valor } from './familia/tipos.ts';
import type { TrilhoQuadro } from './quadroTipos.ts';
import {
  TIPOS_MODULO_POTENCIA,
  dimensoesModuloPotencia,
  polosPadraoDoTipoPotencia,
  polosValidosDoTipoPotencia,
  diametroCaboDoModulo,
  type CamposPotenciaModulo,
  type OpcoesDimensaoPotencia,
} from './moduloDinPotenciaDados.ts';
import {
  dadosComunsDaDisposicao,
  disposicaoDePotencia,
  ehModuloDePotencia,
  ehTipoModuloPotencia,
  problemasDosCamposPotencia,
  type RetanguloPotenciaMm,
} from './moduloDinPotenciaMontagem.ts';

/*
 * Módulos DIN do quadro de distribuição (0.3.1, ficha elet-quadro): dados da instância (`Component.modulos`), tabela de
 * dimensões típicas por número de módulos DIN, disposição exata de cada disjuntor nos trilhos (trilho, índice e ponto de
 * saída no borne inferior) e validação. Todas as medidas são de referência típica de mercado (conferir), em milímetros.
 */

export const TIPOS_MODULO_QUADRO = ['1P', '2P', '3P', 'DR2P', 'DR4P', 'DPS', 'GERAL'] as const;
/** Tipos acrescentados pela montagem profissional (ficha elet-quadro-montagem). A lista antiga fica intacta para quem a lê. */
export const TIPOS_MODULO_QUADRO_MONTAGEM = ['SECCIONADOR', 'CONTATOR', 'RELE_IMPULSO', 'TOMADA_DIN', 'CEGO', 'ESPACADOR', 'TAMPA'] as const;
export const TIPOS_MODULO_QUADRO_TODOS = [...TIPOS_MODULO_QUADRO, ...TIPOS_MODULO_QUADRO_MONTAGEM, ...TIPOS_MODULO_POTENCIA] as const;
export type TipoModuloQuadro = (typeof TIPOS_MODULO_QUADRO_TODOS)[number];
/** Curva de disparo do disjuntor (B, C ou D; as curvas usuais de mercado). */
export const CURVAS_DISJUNTOR = ['B', 'C', 'D'] as const;
export type CurvaDisjuntor = (typeof CURVAS_DISJUNTOR)[number];
/** Fase de alimentação do módulo (R, S ou T). */
export const FASES_MODULO = ['R', 'S', 'T'] as const;
export type FaseModulo = (typeof FASES_MODULO)[number];

export const MODULOS_DIN = [4, 8, 12, 18, 24, 36, 54] as const;
export type ModulosDin = (typeof MODULOS_DIN)[number];
export const MONTAGENS_QUADRO = ['embutir', 'sobrepor'] as const;
export type MontagemQuadro = (typeof MONTAGENS_QUADRO)[number];

/** Largura de um módulo DIN (1 polo), em mm. CONFERIR: valor típico de mercado. */
export const LARGURA_MODULO_DIN_MM = 18;
/** Altura instalada do disjuntor de 1 a 3 polos, em mm. CONFERIR: valor típico de mercado. */
export const ALTURA_MODULO_PADRAO_MM = 83;
/** Profundidade instalada do disjuntor, em mm. CONFERIR: valor típico de mercado. */
export const PROFUNDIDADE_MODULO_MM = 70;
/** Largura do trilho DIN, em mm. CONFERIR: valor típico de mercado. */
export const LARGURA_TRILHO_DIN_MM = 35;
/** Diâmetros das entradas de eletroduto (knockouts), em mm. CONFERIR: valor típico de mercado. */
export const DIAMETROS_ENTRADA_QUADRO_MM = [25, 32] as const;
/** Centro do primeiro trilho abaixo do topo do espelho e espaçamento entre trilhos, em mm. CONFERIR. */
export const CENTRO_PRIMEIRO_TRILHO_MM = 70;
export const ESPACAMENTO_TRILHOS_MM = 120;

/** Disjuntor ou dispositivo DIN montado no quadro. */
export interface ModuloQuadro extends CamposPotenciaModulo {
  id: Id;
  tipo: TipoModuloQuadro;
  polos: number;
  /** Corrente nominal, em ampères. */
  corrente: number;
  /** Circuito elétrico alimentado por este módulo, quando já atribuído. */
  circuitoId?: Id;
  /** Circuitos agrupados pelo módulo (ex.: DR que protege vários circuitos). Aditivo. */
  circuitosIds?: Id[];
  /** Curva de disparo (B, C ou D); ausente = C. */
  curva?: CurvaDisjuntor;
  /** Alavanca ligada (true) ou desligada (false); ausente = ligada. */
  ligado?: boolean;
  /** Fase de alimentação (R, S ou T); ausente = não definida. */
  fase?: FaseModulo;
  /** Etiqueta legível do módulo; ausente = nome do circuito atribuído. */
  rotulo?: string;
  /** Posição explícita no trilho (1-based) e no slot (0-based, em módulos DIN); ausente = sequencial. */
  trilho?: number;
  slot?: number;
}

export interface DimensoesTipicasQuadro {
  /** Largura total do quadro, em mm. */
  L: number;
  /** Altura total do quadro, em mm. */
  A: number;
  /** Profundidade total do quadro, em mm. */
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  /** Total de posições DIN do quadro (igual ao número de módulos DIN). */
  posicoes: number;
}

/*
 * CONFERIR: tabela de valores típicos de mercado por quantidade de módulos DIN. Cada fileira tem no máximo 12 módulos
 * (216 mm de disjuntores + margens): 12 módulos é deitado (1 trilho), 24 tem 2 trilhos de 12, 36 tem 3 trilhos de 12 e
 * 54 usa 5 trilhos de 11 posições; 18 cabe em 2 trilhos de 9. P é 95 mm (embutir) ou 100 mm (sobrepor).
 */
export const DIMENSOES_TIPICAS_QUADRO: Readonly<Record<ModulosDin, Omit<DimensoesTipicasQuadro, 'posicoes'>>> = {
  4: { L: 136, A: 221, P: 95, trilhos: 1, posicoesPorTrilho: 4 },
  8: { L: 200, A: 250, P: 95, trilhos: 1, posicoesPorTrilho: 8 },
  12: { L: 275, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 12 },
  18: { L: 275, A: 330, P: 95, trilhos: 2, posicoesPorTrilho: 9 },
  24: { L: 330, A: 360, P: 95, trilhos: 2, posicoesPorTrilho: 12 },
  36: { L: 330, A: 460, P: 95, trilhos: 3, posicoesPorTrilho: 12 },
  54: { L: 330, A: 680, P: 95, trilhos: 5, posicoesPorTrilho: 11 },
};

/** Quantos trilhos o quadro tem para a quantidade de módulos DIN (no máximo 12 posições por fileira). */
export function trilhosPorModulosDin(modulosDIN: number): number {
  return Math.max(1, Math.ceil(Math.max(0, modulosDIN) / 12));
}

/** Posições DIN por trilho para a quantidade de módulos DIN (o total cabe nos trilhos). */
export function posicoesPorTrilhoDe(modulosDIN: number): number {
  const n = Math.max(1, Math.round(modulosDIN));
  return Math.ceil(n / trilhosPorModulosDin(n));
}

/** Dimensões típicas (mm) e trilhos/posições do quadro para o número de módulos DIN e a montagem. */
export function dimensoesTipicasQuadro(modulosDIN: number, montagem: MontagemQuadro = 'embutir'): DimensoesTipicasQuadro {
  const chave = (MODULOS_DIN as readonly number[]).includes(modulosDIN) ? (modulosDIN as ModulosDin) : 12;
  const base = DIMENSOES_TIPICAS_QUADRO[chave];
  const p = montagem === 'sobrepor' ? 100 : base.P;
  return { L: base.L, A: base.A, P: p, trilhos: base.trilhos, posicoesPorTrilho: base.posicoesPorTrilho, posicoes: chave };
}

/** Polos típicos de cada tipo de módulo DIN. */
export function polosPadraoDoTipo(tipo: TipoModuloQuadro): number {
  const potencia = polosPadraoDoTipoPotencia(tipo);
  if (potencia !== undefined) return potencia;
  switch (tipo) {
    case '1P': return 1;
    case '2P': return 2;
    case '3P': return 3;
    case 'DR2P': return 2;
    case 'DR4P': return 4;
    case 'DPS': return 1;
    case 'GERAL': return 3;
    case 'SECCIONADOR': return 2;
    case 'CONTATOR': return 3;
    case 'RELE_IMPULSO': return 1;
    case 'TOMADA_DIN': return 1;
    case 'CEGO': return 1;
    case 'ESPACADOR': return 1;
    case 'TAMPA': return 1;
  }
  return 1;
}

/** O tipo admite esta quantidade de polos? DR de 2 e 4 polos e DPS/geral de 1 a 4; os demais têm polos fixos. */
export function polosValidosDoTipo(tipo: TipoModuloQuadro, polos: number): boolean {
  const potencia = polosValidosDoTipoPotencia(tipo, polos);
  if (potencia !== undefined) return potencia;
  if (!Number.isInteger(polos) || polos < 1 || polos > 4) return false;
  switch (tipo) {
    case '1P': return polos === 1;
    case '2P': return polos === 2;
    case '3P': return polos === 3;
    case 'DR2P': return polos === 2;
    case 'DR4P': return polos === 4;
    case 'DPS':
    case 'GERAL':
    case 'SECCIONADOR':
    case 'CONTATOR':
    case 'RELE_IMPULSO':
    case 'TOMADA_DIN':
    case 'CEGO':
    case 'ESPACADOR':
    case 'TAMPA': return polos >= 1 && polos <= 4;
  }
  return false;
}

export interface DimensoesModuloQuadro {
  /** Largura total = polos × 18 mm. */
  larguraMm: number;
  /** Altura instalada: 83 mm (1P/2P/3P), 90 mm (DR/DPS) ou 100 mm (geral). */
  alturaMm: number;
  /** Profundidade instalada: 70 mm. */
  profundidadeMm: number;
}

/** Dimensões do módulo DIN a partir do tipo e dos polos. CONFERIR: valores típicos de mercado. */
export function dimensoesModuloQuadro(tipo: TipoModuloQuadro, polos: number, opcoes: OpcoesDimensaoPotencia = {}): DimensoesModuloQuadro {
  const potencia = dimensoesModuloPotencia(tipo, polos, opcoes);
  if (potencia) return potencia;
  const alturaMm = tipo === 'GERAL' ? 100
    : tipo === 'DR2P' || tipo === 'DR4P' || tipo === 'DPS' || tipo === 'SECCIONADOR' || tipo === 'CONTATOR' ? 90
      : ALTURA_MODULO_PADRAO_MM;
  return { larguraMm: polos * LARGURA_MODULO_DIN_MM, alturaMm, profundidadeMm: PROFUNDIDADE_MODULO_MM };
}

/** Curva efetiva do módulo (ausente = C). */
export function curvaDoModulo(m: Pick<ModuloQuadro, 'curva'>): CurvaDisjuntor {
  return m.curva === 'B' || m.curva === 'D' ? m.curva : 'C';
}

/** Alavanca efetiva do módulo (ausente = ligada). */
export function moduloLigado(m: Pick<ModuloQuadro, 'ligado'>): boolean {
  return m.ligado !== false;
}

export interface ProblemaModuloQuadro {
  codigo: string;
  mensagem: string;
}

/** Validação dos dados básicos da lista de módulos de um quadro (sem consultar o projeto). */
export function problemasDosModulosQuadro(modulos: unknown): ProblemaModuloQuadro[] {
  const out: ProblemaModuloQuadro[] = [];
  if (!Array.isArray(modulos)) return [{ codigo: 'quadro-modulos-invalido', mensagem: 'A lista de módulos do quadro precisa ser uma lista.' }];
  const vistos = new Set<string>();
  modulos.forEach((bruto, i) => {
    if (bruto === null || typeof bruto !== 'object') {
      out.push({ codigo: 'quadro-modulo-invalido', mensagem: `Módulo ${i + 1} do quadro inválido.` });
      return;
    }
    const m = bruto as Record<string, unknown>;
    const rotulo = typeof m.id === 'string' && m.id.trim() !== '' ? `"${m.id}"` : `#${i + 1}`;
    if (typeof m.id !== 'string' || m.id.trim() === '') out.push({ codigo: 'quadro-modulo-id', mensagem: `Módulo ${rotulo} do quadro precisa de um id.` });
    else if (vistos.has(m.id)) out.push({ codigo: 'quadro-modulo-id-duplicado', mensagem: `Id de módulo repetido no quadro: ${m.id}.` });
    else vistos.add(m.id);
    const tipo = typeof m.tipo === 'string' && (TIPOS_MODULO_QUADRO_TODOS as readonly string[]).includes(m.tipo) ? (m.tipo as TipoModuloQuadro) : null;
    if (tipo === null) out.push({ codigo: 'quadro-modulo-tipo', mensagem: `Módulo ${rotulo}: tipo de disjuntor inválido.` });
    if (typeof m.polos !== 'number' || !Number.isInteger(m.polos) || m.polos < 1 || m.polos > 6) out.push({ codigo: 'quadro-modulo-polos', mensagem: `Módulo ${rotulo}: os polos precisam ser um inteiro de 1 a 6.` });
    else if (tipo !== null && !polosValidosDoTipo(tipo, m.polos)) out.push({ codigo: 'quadro-modulo-polos', mensagem: `Módulo ${rotulo}: o tipo ${tipo} não aceita ${m.polos} polo(s).` });
    if (typeof m.corrente !== 'number' || !Number.isFinite(m.corrente) || m.corrente <= 0) out.push({ codigo: 'quadro-modulo-corrente', mensagem: `Módulo ${rotulo}: a corrente precisa ser um número maior que zero.` });
    if (m.circuitoId !== undefined && (typeof m.circuitoId !== 'string' || m.circuitoId.trim() === '')) out.push({ codigo: 'quadro-modulo-circuito', mensagem: `Módulo ${rotulo}: o circuito precisa ser um id.` });
    if (m.circuitosIds !== undefined && (!Array.isArray(m.circuitosIds) || m.circuitosIds.some((x) => typeof x !== 'string' || x.trim() === ''))) out.push({ codigo: 'quadro-modulo-circuitos', mensagem: `Módulo ${rotulo}: a lista de circuitos precisa de ids.` });
    if (m.curva !== undefined && !CURVAS_DISJUNTOR.includes(m.curva as CurvaDisjuntor)) out.push({ codigo: 'quadro-modulo-curva', mensagem: `Módulo ${rotulo}: a curva precisa ser B, C ou D.` });
    if (m.ligado !== undefined && typeof m.ligado !== 'boolean') out.push({ codigo: 'quadro-modulo-ligado', mensagem: `Módulo ${rotulo}: o estado da alavanca precisa ser booleano.` });
    if (m.fase !== undefined && !FASES_MODULO.includes(m.fase as FaseModulo)) out.push({ codigo: 'quadro-modulo-fase', mensagem: `Módulo ${rotulo}: a fase precisa ser R, S ou T.` });
    if (m.rotulo !== undefined && typeof m.rotulo !== 'string') out.push({ codigo: 'quadro-modulo-rotulo', mensagem: `Módulo ${rotulo}: a etiqueta precisa ser texto.` });
    if (m.trilho !== undefined && (typeof m.trilho !== 'number' || !Number.isInteger(m.trilho) || m.trilho < 1)) out.push({ codigo: 'quadro-modulo-trilho', mensagem: `Módulo ${rotulo}: o trilho precisa ser um inteiro a partir de 1.` });
    if (m.slot !== undefined && (typeof m.slot !== 'number' || !Number.isInteger(m.slot) || m.slot < 0)) out.push({ codigo: 'quadro-modulo-slot', mensagem: `Módulo ${rotulo}: o slot precisa ser um inteiro maior ou igual a zero.` });
    out.push(...problemasDosCamposPotencia(m, rotulo));
  });
  return out;
}

/** Os módulos cabem nas posições DIN do quadro (com quebra para o trilho seguinte)? */
export function modulosCabemNoQuadro(modulos: readonly (Partial<Pick<ModuloQuadro, 'tipo' | 'polos' | 'corrente' | 'fusivel' | 'tamanhoCarcaca' | 'dimensoesPotenciaMm'>> & { polos: number; trilho?: number; slot?: number })[], modulosDIN: number): boolean {
  const trilhos = trilhosPorModulosDin(modulosDIN);
  const porTrilho = posicoesPorTrilhoDe(modulosDIN);
  const totalMaximo = Math.max(0, Math.round(modulosDIN));
  let total = 0;
  const ocupados = new Set<string>();
  const chave = (trilho: number, slot: number): string => `${trilho}:${slot}`;
  const ocupa = (trilho: number, slot: number, polos: number): boolean => {
    for (let k = 0; k < polos; k++) {
      const c = chave(trilho, slot + k);
      if (ocupados.has(c)) return false;
    }
    for (let k = 0; k < polos; k++) ocupados.add(chave(trilho, slot + k));
    return true;
  };
  let trilho = 1;
  let slot = 0;
  for (const m of modulos) {
    if (m.tipo && ehModuloDePotencia(m.tipo)) continue;
    const dim = m.tipo ? dimensoesModuloPotencia(m.tipo, m.polos, m) : undefined;
    const largura = dim ? Math.max(1, Math.ceil(dim.larguraMm / LARGURA_MODULO_DIN_MM)) : m.polos;
    if (!Number.isInteger(largura) || largura < 1 || largura > porTrilho) return false;
    total += largura;
    if (total > totalMaximo) return false;
    if (m.trilho !== undefined || m.slot !== undefined) {
      if (m.trilho === undefined || m.slot === undefined) return false;
      if (!Number.isInteger(m.trilho) || !Number.isInteger(m.slot) || m.trilho < 1 || m.slot < 0) return false;
      if (m.trilho > trilhos || m.slot + largura > porTrilho) return false;
      if (!ocupa(m.trilho, m.slot, largura)) return false;
      continue;
    }
    if (slot + largura > porTrilho) {
      trilho += 1;
      slot = 0;
      if (trilho > trilhos) return false;
    }
    // Procura o próximo lugar livre (para listas antigas sem posição explícita o cursor anda sempre).
    let guarda = 0;
    while (!ocupa(trilho, slot, largura)) {
      slot += 1;
      guarda += 1;
      if (guarda > trilhos * porTrilho) return false;
      if (slot + largura > porTrilho) {
        trilho += 1;
        slot = 0;
        if (trilho > trilhos) return false;
      }
    }
    slot += largura;
  }
  return true;
}

/** Parâmetros de montagem do quadro lidos do tipo/instância, sem depender do motor. */
export function parametrosDeMontagemDoQuadro(p: { componentFamilies?: Record<string, Familia> }, c: Pick<Component, 'familyId' | 'typeId' | 'values'>): { modulosDIN: number; montagem: MontagemQuadro } {
  const familia = p.componentFamilies?.[c.familyId];
  const tipo = familia?.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  const brutoDin = c.values?.modulosDIN ?? tipo?.valores.modulosDIN ?? familia?.parametros.find((q) => q.id === 'modulosDIN')?.padrao;
  const n = typeof brutoDin === 'number' ? brutoDin : Number(brutoDin);
  const modulosDIN = (MODULOS_DIN as readonly number[]).includes(n) ? n : 12;
  const brutoMontagem = c.values?.montagem ?? tipo?.valores.montagem ?? familia?.parametros.find((q) => q.id === 'montagem')?.padrao;
  const montagem: MontagemQuadro = brutoMontagem === 'sobrepor' ? 'sobrepor' : 'embutir';
  return { modulosDIN, montagem };
}

/**
 * Valores da instância com L/A/P/posicoes típicos quando `modulosDIN` foi escolhido e a dimensão não foi sobreposta
 * manualmente (campo ausente em `values`). Mantém projetos antigos idênticos: sem `modulosDIN` nos valores, nada muda.
 */
export function valoresComTipicosDoQuadro(familia: Familia | undefined, c: Pick<Component, 'typeId' | 'values'>): Component['values'] {
  const values = c.values;
  if (values?.modulosDIN === undefined) return values;
  if (!familia || !familia.parametros.some((q) => q.id === 'modulosDIN')) return values;
  const n = Number(values.modulosDIN);
  if (!(MODULOS_DIN as readonly number[]).includes(n)) return values;
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  const montagemBruta = values.montagem ?? tipo?.valores.montagem ?? 'embutir';
  const tip = dimensoesTipicasQuadro(n, montagemBruta === 'sobrepor' ? 'sobrepor' : 'embutir');
  if (values.L !== undefined && values.A !== undefined && values.P !== undefined && values.posicoes !== undefined) return values;
  const out: Record<string, Valor> = { ...values };
  if (values.L === undefined) out.L = tip.L;
  if (values.A === undefined) out.A = tip.A;
  if (values.P === undefined) out.P = tip.P;
  if (values.posicoes === undefined) out.posicoes = tip.posicoes;
  return out;
}

export interface OpcoesDisposicaoModulos {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  /** Trilhos configuráveis da instância (ficha elet-quadro-trilhos); ausente = comportamento antigo. */
  trilhosConfig?: readonly TrilhoQuadro[];
}

export interface PontoNomeadoQuadro {
  id: string;
  nome: string;
  /** Ponto no sistema local da família, em mm. */
  posicao: [number, number, number];
  /** Sentido para fora do borne, em coordenadas da família. */
  direcao: [number, number, number];
  /** Diâmetro típico do cabo (mm) aceito pelo borne; a caixa moldada tem bornes grandes. Aditivo. */
  diametroCaboMm?: number;
}

export interface DisposicaoModuloQuadro extends CamposPotenciaModulo {
  moduloId: Id;
  tipo: TipoModuloQuadro;
  polos: number;
  corrente: number;
  /** Campos aditivos da montagem profissional. */
  circuitoId?: Id;
  circuitosIds?: Id[];
  curva: CurvaDisjuntor;
  ligado: boolean;
  /** `true` quando o estado veio gravado no próprio módulo; ausente = módulo antigo sem `ligado`, vale o parâmetro da instância. */
  ligadoDefinido?: boolean;
  fase?: FaseModulo;
  rotulo?: string;
  /** Posição na lista de módulos do quadro (0-based). */
  ordem: number;
  /** Trilho do módulo (1-based). */
  trilho: number;
  /** Índice do módulo dentro do trilho (0-based, contando módulos, não posições). */
  indice: number;
  /** Posição inicial em módulos DIN no trilho (0-based). */
  slot: number;
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
  xInicioMm: number;
  xCentroMm: number;
  yFrontalMm: number;
  zCentroMm: number;
  /** Borne de entrada (topo) e borne de saída (base) nomeados, no sistema local da família. */
  borneEntrada: PontoNomeadoQuadro;
  borneSaida: PontoNomeadoQuadro;
}

/** Centro vertical (z) do trilho `trilho` (1-based) no quadro de altura A. */
export function centroDoTrilhoQuadro(A: number, trilho: number): number {
  return A - CENTRO_PRIMEIRO_TRILHO_MM - (Math.max(1, trilho) - 1) * ESPACAMENTO_TRILHOS_MM;
}

/**
 * Disposição exata dos módulos: preenche cada trilho da esquerda para a direita, com 18 mm por polo e quebra para o
 * trilho seguinte quando o módulo não cabe na posição restante. Devolve também o ponto nomeado do borne inferior de cada
 * módulo (`borneSaida`), para a ligação ao circuito.
 */
export function disporModulosQuadro(modulos: readonly ModuloQuadro[], o: OpcoesDisposicaoModulos): DisposicaoModuloQuadro[] {
  const config = o.trilhosConfig;
  const trilhos = config ? Math.max(1, config.length) : Math.max(1, Math.round(o.trilhos));
  const porTrilho = Math.max(1, Math.round(o.posicoesPorTrilho));
  const capDe = (t: number): number => (config ? Math.max(0, Math.round(config[t - 1]?.comprimentoModulos ?? 0)) : porTrilho);
  const xBaseDe = (t: number): number => {
    const track = config?.[t - 1];
    if (track) return track.recuoEsquerdo;
    return (o.L - (config ? Math.max(0, ...config.map((x) => Math.round(x.comprimentoModulos))) : porTrilho) * LARGURA_MODULO_DIN_MM) / 2;
  };
  const zCentroDe = (t: number): number => {
    const track = config?.[t - 1];
    return track && Number.isFinite(track.z) ? track.z : centroDoTrilhoQuadro(o.A, t);
  };
  const yFrontalPadrao = Math.max(8, (o.P - PROFUNDIDADE_MODULO_MM) / 2);
  const saida: DisposicaoModuloQuadro[] = [];
  const ocupados = new Set<string>();
  const potenciasOcupadas: RetanguloPotenciaMm[] = [];
  const chave = (t: number, s: number): string => `${t}:${s}`;
  const livre = (t: number, s: number, polos: number): boolean => {
    if (t < 1 || t > trilhos || s < 0 || s + polos > capDe(t)) return false;
    for (let k = 0; k < polos; k++) if (ocupados.has(chave(t, s + k))) return false;
    return true;
  };
  const marcar = (t: number, s: number, polos: number): void => {
    for (let k = 0; k < polos; k++) ocupados.add(chave(t, s + k));
  };
  let trilho = 1;
  let slot = 0;
  const porTrilhoIndice = new Map<number, number>();
  modulos.forEach((m, ordem) => {
    const dim = dimensoesModuloQuadro(m.tipo, m.polos, m);
    if (ehModuloDePotencia(m.tipo)) {
      saida.push(disposicaoDePotencia(m, dim, o, potenciasOcupadas, ordem));
      return;
    }
    const larguraModulos = Math.max(1, Math.ceil(dim.larguraMm / LARGURA_MODULO_DIN_MM));
    let t: number;
    let s: number;
    if (m.trilho !== undefined && m.slot !== undefined && Number.isInteger(m.trilho) && Number.isInteger(m.slot)) {
      t = Math.min(trilhos, Math.max(1, m.trilho));
      s = Math.max(0, m.slot);
    } else {
      let capAtual = capDe(trilho);
      if (slot + larguraModulos > capAtual && trilho < trilhos) {
        trilho += 1;
        slot = 0;
        capAtual = capDe(trilho);
      }
      let guarda = 0;
      while (!livre(trilho, slot, larguraModulos)) {
        slot += 1;
        guarda += 1;
        const limiteTotal = config ? config.reduce((soma, x) => soma + Math.max(0, Math.round(x.comprimentoModulos)), 0) : trilhos * porTrilho;
        if (guarda > Math.max(1, limiteTotal)) break;
        if (slot + larguraModulos > capAtual) {
          if (trilho < trilhos) { trilho += 1; slot = 0; capAtual = capDe(trilho); } else break;
        }
      }
      t = trilho;
      s = slot;
    }
    marcar(t, s, larguraModulos);
    const indice = porTrilhoIndice.get(t) ?? 0;
    porTrilhoIndice.set(t, indice + 1);
    const xInicioMm = xBaseDe(t) + s * LARGURA_MODULO_DIN_MM;
    const xCentroMm = xInicioMm + dim.larguraMm / 2;
    const zCentroMm = zCentroDe(t);
    const zTopo = zCentroMm + dim.alturaMm / 2;
    const zBase = zCentroMm - dim.alturaMm / 2;
    const yFrontal = ehTipoModuloPotencia(m.tipo) ? Math.max(4, (o.P - dim.profundidadeMm) / 2) : yFrontalPadrao;
    const yCentro = yFrontal + dim.profundidadeMm / 2;
    const diametro = diametroCaboDoModulo(m.tipo, m);
    saida.push({
      ...dadosComunsDaDisposicao(m, ordem),
      ...(m.ligado !== undefined ? { ligadoDefinido: true } : {}),
      trilho: t,
      indice,
      slot: s,
      larguraMm: dim.larguraMm,
      alturaMm: dim.alturaMm,
      profundidadeMm: dim.profundidadeMm,
      xInicioMm,
      xCentroMm,
      yFrontalMm: yFrontal,
      zCentroMm,
      borneEntrada: {
        id: `borne_entrada_${m.id}`,
        nome: `Borne de entrada (topo) do módulo ${m.id}`,
        posicao: [xCentroMm, yCentro, zTopo],
        direcao: [0, 0, 1],
        diametroCaboMm: diametro,
      },
      borneSaida: {
        id: `borne_saida_${m.id}`,
        nome: `Borne de saída (base) do módulo ${m.id}`,
        posicao: [xCentroMm, yCentro, zBase],
        direcao: [0, 0, -1],
        diametroCaboMm: diametro,
      },
    });
    if (m.trilho === undefined || m.slot === undefined) slot += larguraModulos;
    else { trilho = t; slot = s + larguraModulos; }
  });
  return saida;
}

/** Pontos de saída (borne inferior) nomeados dos módulos, na ordem da disposição. */
export function pontosDeSaidaDosModulos(disposicao: readonly DisposicaoModuloQuadro[]): PontoNomeadoQuadro[] {
  return disposicao.map((d) => d.borneSaida);
}

/** Normaliza os módulos DIN de quadros antigos (ficha elet-quadro-montagem): curva C e alavanca ligada por leitura. */
export function normalizarModulosDosQuadros(p: Project): Project {
  let mudou = false;
  const elements = { ...p.elements };
  for (const [id, el] of Object.entries(elements)) {
    if (el.kind !== 'component' || !Array.isArray(el.modulos)) continue;
    let mexeu = false;
    const modulos = el.modulos.map((m) => {
      if (!m || typeof m !== 'object') return m;
      const curva = curvaDoModulo(m);
      const ligado = moduloLigado(m);
      if (m.curva === curva && m.ligado === ligado) return m;
      mexeu = true;
      return { ...m, curva, ligado } as ModuloQuadro;
    });
    if (mexeu) {
      mudou = true;
      elements[id] = { ...el, modulos };
    }
  }
  return mudou ? { ...p, elements } : p;
}
