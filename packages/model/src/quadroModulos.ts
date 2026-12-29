import type { Component, Id, Project } from './types.ts';
import type { Familia, Valor } from './familia/tipos.ts';
import type { TrilhoQuadro } from './quadroTipos.ts';
import {
  DIMENSOES_TIPICAS_GERADAS_QUADRO,
  ESPECIFICACOES_TIPICAS_QUADRO,
  LARGURA_MODULO_DIN_MM,
  dimensoesTipicasPorFileiras,
  fileirasQueCabemNaAltura,
  posicoesQueCabemNoTrilho,
} from './quadroCapacidade.ts';
import {
  TIPOS_MODULO_POTENCIA,
  dimensoesModuloPotencia,
  polosPadraoDoTipoPotencia,
  polosValidosDoTipoPotencia,
  type CamposPotenciaModulo,
} from './moduloDinPotenciaDados.ts';
import {
  ehModuloDePotencia,
  problemasDosCamposPotencia,
} from './moduloDinPotenciaMontagem.ts';
export {
  CENTRO_PRIMEIRO_TRILHO_MM,
  ESPACAMENTO_TRILHOS_MM,
  centroDoTrilhoQuadro,
  dimensoesModuloQuadro,
  disporModulosQuadro,
  pontosDeSaidaDosModulos,
  type DimensoesModuloQuadro,
  type DisposicaoModuloQuadro,
  type OpcoesDisposicaoModulos,
  type PontoNomeadoQuadro,
} from './quadroModulosDisposicao.ts';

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

export const MODULOS_DIN = [4, 8, 12, 18, 24, 36, 54, 72, 96] as const;
export type ModulosDin = (typeof MODULOS_DIN)[number];
export const MONTAGENS_QUADRO = ['embutir', 'sobrepor'] as const;
export type MontagemQuadro = (typeof MONTAGENS_QUADRO)[number];


/** Largura do trilho DIN, em mm. CONFERIR: valor típico de mercado. */
export const LARGURA_TRILHO_DIN_MM = 35;
/** Diâmetros das entradas de eletroduto (knockouts), em mm. CONFERIR: valor típico de mercado. */
export const DIAMETROS_ENTRADA_QUADRO_MM = [25, 32] as const;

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
  /** Protetor contra surto com um polo a mais para o neutro. */
  poloNeutro?: boolean;
  /** Etiqueta legível do módulo; ausente = nome do circuito atribuído. */
  rotulo?: string;
  /** Sensibilidade nominal do diferencial (mA); ausente = 30 mA (valor típico). Aditivo. */
  sensibilidadeMa?: number;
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
 * CONFERIR: tabela de valores típicos de mercado por quantidade de módulos DIN, GERADA pelas funções de capacidade
 * (`quadroCapacidade.ts`) a partir de (fileiras, posições por fileira) + folgas de projeto. 18 é 1×18, 36 é 2×18, 54 é
 * 3×18, 72 é 4×18 e 96 é 4×24; P é 108 mm (embutir) ou 100 mm (sobrepor). Tabelas anteriores continuam reconhecidas
 * para instâncias já salvas (ver DIMENSOES_TIPICAS_LEGADAS_QUADRO e DIMENSOES_TIPICAS_ANTERIORES_QUADRO).
 */
function gerarTabelaTipica(): Readonly<Record<ModulosDin, Omit<DimensoesTipicasQuadro, 'posicoes'>>> {
  const out: Record<number, Omit<DimensoesTipicasQuadro, 'posicoes'>> = {};
  for (const n of MODULOS_DIN) {
    const spec = ESPECIFICACOES_TIPICAS_QUADRO[n]!;
    const gerado = DIMENSOES_TIPICAS_GERADAS_QUADRO[n] ?? dimensoesTipicasPorFileiras(spec.fileiras, spec.posicoesPorFileira, {
      folgaLateralMm: spec.folgaLateralMm, folgaVerticalMm: spec.folgaVerticalMm,
    });
    out[n] = { L: gerado.L, A: gerado.A, P: gerado.P, trilhos: gerado.trilhos, posicoesPorTrilho: gerado.posicoesPorTrilho };
  }
  return out as Readonly<Record<ModulosDin, Omit<DimensoesTipicasQuadro, 'posicoes'>>>;
}

export const DIMENSOES_TIPICAS_QUADRO: Readonly<Record<ModulosDin, Omit<DimensoesTipicasQuadro, 'posicoes'>>> = gerarTabelaTipica();

/** Tabela anterior (18 em 2×9 e 54 em 5×11), mantida só para reconhecer instâncias antigas pelos valores de L/A gravados. */
export const DIMENSOES_TIPICAS_LEGADAS_QUADRO: Readonly<Record<number, Omit<DimensoesTipicasQuadro, 'posicoes'>>> = {
  4: { L: 136, A: 221, P: 95, trilhos: 1, posicoesPorTrilho: 4 },
  8: { L: 200, A: 250, P: 95, trilhos: 1, posicoesPorTrilho: 8 },
  12: { L: 275, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 12 },
  18: { L: 275, A: 330, P: 95, trilhos: 2, posicoesPorTrilho: 9 },
  24: { L: 330, A: 360, P: 95, trilhos: 2, posicoesPorTrilho: 12 },
  36: { L: 330, A: 460, P: 95, trilhos: 3, posicoesPorTrilho: 12 },
  54: { L: 330, A: 680, P: 95, trilhos: 5, posicoesPorTrilho: 11 },
};

/**
 * Tabela anterior: largura e altura (mm) que ela gravava sozinha (quem as tem na instância não escolheu a medida à
 * mão, então trocar o número de módulos DIN pode substituí-las pelas novas) e as fileiras dos trilhos padrão dela.
 */
export const DIMENSOES_TIPICAS_ANTERIORES_QUADRO: Readonly<Record<number, Omit<DimensoesTipicasQuadro, 'posicoes'>>> = {
  4: { L: 136, A: 221, P: 95, trilhos: 1, posicoesPorTrilho: 4 },
  8: { L: 200, A: 250, P: 95, trilhos: 1, posicoesPorTrilho: 8 },
  12: { L: 275, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 12 },
  18: { L: 380, A: 210, P: 95, trilhos: 1, posicoesPorTrilho: 18 },
  24: { L: 330, A: 360, P: 95, trilhos: 2, posicoesPorTrilho: 12 },
  36: { L: 330, A: 460, P: 95, trilhos: 3, posicoesPorTrilho: 12 },
  54: { L: 380, A: 460, P: 95, trilhos: 3, posicoesPorTrilho: 18 },
  72: { L: 380, A: 610, P: 95, trilhos: 4, posicoesPorTrilho: 18 },
  96: { L: 490, A: 610, P: 95, trilhos: 4, posicoesPorTrilho: 24 },
};

/** O valor gravado é o que a tabela (atual ou anterior) preenche sozinha para este tamanho e montagem? */
export function ehMedidaDeTabelaDoQuadro(modulosDIN: number, montagem: MontagemQuadro, dim: 'L' | 'A' | 'P', valor: number): boolean {
  const igual = (v: number | undefined): boolean => v !== undefined && Math.abs(valor - v) < 1e-6;
  const anterior = DIMENSOES_TIPICAS_ANTERIORES_QUADRO[modulosDIN];
  const legada = DIMENSOES_TIPICAS_LEGADAS_QUADRO[modulosDIN];
  if (igual(dimensoesTipicasQuadro(modulosDIN, montagem)[dim])) return true;
  if (dim === 'P') return igual(montagem === 'sobrepor' ? 100 : anterior?.P);
  return igual(anterior?.[dim]) || igual(legada?.[dim]);
}

/** Quantos trilhos o quadro tem para a quantidade de módulos DIN (tabela típica; tamanho desconhecido cai em 12/por fileira). */
export function trilhosPorModulosDin(modulosDIN: number): number {
  const tabela = DIMENSOES_TIPICAS_QUADRO[modulosDIN as ModulosDin];
  if (tabela) return tabela.trilhos;
  return Math.max(1, Math.ceil(Math.max(0, modulosDIN) / 12));
}

/** Posições DIN por trilho para a quantidade de módulos DIN (tabela típica; total cabe nos trilhos). */
export function posicoesPorTrilhoDe(modulosDIN: number): number {
  const tabela = DIMENSOES_TIPICAS_QUADRO[modulosDIN as ModulosDin];
  if (tabela) return tabela.posicoesPorTrilho;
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

/** A geometria informada corresponde à tabela legada de um tamanho cuja fileira/posições mudou (18/54)? */
export function geometriaLegadaDoQuadro(modulosDIN: number, L: number, A: number, trilhos: number, posicoesPorTrilho: number): boolean {
  const legado = DIMENSOES_TIPICAS_LEGADAS_QUADRO[modulosDIN];
  if (!legado) return false;
  const revisada = DIMENSOES_TIPICAS_QUADRO[modulosDIN as ModulosDin];
  if (revisada && legado.L === revisada.L && legado.A === revisada.A && legado.trilhos === revisada.trilhos && legado.posicoesPorTrilho === revisada.posicoesPorTrilho) return false;
  return Math.abs(L - legado.L) < 1e-6 && Math.abs(A - legado.A) < 1e-6 && trilhos === legado.trilhos && posicoesPorTrilho === legado.posicoesPorTrilho;
}

/** Tabela efetiva da instância: a legada quando L/A gravados batem com a tabela antiga; senão a revisada. */
export function dimensoesTipicasDaInstancia(
  modulosDIN: number,
  montagem: MontagemQuadro,
  valores: Component['values'] | undefined,
): DimensoesTipicasQuadro {
  const revisada = dimensoesTipicasQuadro(modulosDIN, montagem);
  const legado = DIMENSOES_TIPICAS_LEGADAS_QUADRO[modulosDIN];
  if (!legado || !valores) return revisada;
  const L = Number(valores.L);
  const A = Number(valores.A);
  if (!Number.isFinite(L) || !Number.isFinite(A)) return revisada;
  const p = montagem === 'sobrepor' ? 100 : legado.P;
  if (Math.abs(L - legado.L) < 1e-6 && Math.abs(A - legado.A) < 1e-6 && (legado.trilhos !== revisada.trilhos || legado.posicoesPorTrilho !== revisada.posicoesPorTrilho)) {
    return { L: legado.L, A: legado.A, P: p, trilhos: legado.trilhos, posicoesPorTrilho: legado.posicoesPorTrilho, posicoes: modulosDIN };
  }
  return revisada;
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

export interface OpcoesCapacidadeModulosQuadro {
  L?: number;
  A?: number;
  trilhos?: number;
  posicoesPorTrilho?: number;
  trilhosConfig?: readonly TrilhoQuadro[];
}

/**
 * Capacidades efetivas por trilho (posições DIN) usando as MESMAS funções de capacidade da geometria: largura útil do
 * espelho (`posicoesQueCabemNoTrilho(L)`), fileiras que cabem na altura A e comprimentos configurados.
 */
export function capacidadesEfetivasDosTrilhos(modulosDIN: number, opcoes: OpcoesCapacidadeModulosQuadro = {}): number[] {
  const tip = dimensoesTipicasQuadro(modulosDIN, 'embutir');
  const L = Number.isFinite(opcoes.L) ? (opcoes.L as number) : tip.L;
  const A = Number.isFinite(opcoes.A) ? (opcoes.A as number) : tip.A;
  const config = opcoes.trilhosConfig;
  const trilhos = config
    ? config.length
    : Math.max(1, Math.round(opcoes.trilhos ?? tip.trilhos));
  const porTrilho = config
    ? Math.max(0, ...config.map((t) => Math.max(0, Math.round(t.comprimentoModulos))))
    : Math.max(1, Math.round(opcoes.posicoesPorTrilho ?? tip.posicoesPorTrilho));
  const larguraCap = posicoesQueCabemNoTrilho(L);
  const maxFileiras = fileirasQueCabemNaAltura(A);
  const comprimentos = config
    ? config.map((t) => Math.max(0, Math.round(t.comprimentoModulos)))
    : Array.from({ length: trilhos }, () => porTrilho);
  return comprimentos.map((c, i) => (i < maxFileiras ? Math.min(c, larguraCap) : 0));
}

/** Os módulos cabem nas posições DIN do quadro (com quebra para o trilho seguinte)? Usa a capacidade física da geometria. */
export function modulosCabemNoQuadro(
  modulos: readonly (Partial<Pick<ModuloQuadro, 'tipo' | 'polos' | 'corrente' | 'fusivel' | 'tamanhoCarcaca' | 'dimensoesPotenciaMm'>> & { polos: number; trilho?: number; slot?: number })[],
  modulosDIN: number,
  opcoes: OpcoesCapacidadeModulosQuadro = {},
): boolean {
  const tipTabela = dimensoesTipicasQuadro(modulosDIN, 'embutir');
  const legado = DIMENSOES_TIPICAS_LEGADAS_QUADRO[modulosDIN];
  const posicaoForaDaTabelaNova = !!legado && modulos.some((m) =>
    (m.trilho !== undefined && Number.isInteger(m.trilho) && m.trilho > tipTabela.trilhos) ||
    (m.slot !== undefined && Number.isInteger(m.slot) && m.slot >= tipTabela.posicoesPorTrilho));
  const usarLegado = posicaoForaDaTabelaNova && opcoes.trilhosConfig === undefined && opcoes.trilhos === undefined && opcoes.posicoesPorTrilho === undefined;
  const capacidades = usarLegado
    ? Array.from({ length: legado!.trilhos }, () => legado!.posicoesPorTrilho)
    : capacidadesEfetivasDosTrilhos(modulosDIN, opcoes);
  const trilhos = capacidades.length;
  if (trilhos === 0) return modulos.every((m) => m.tipo && ehModuloDePotencia(m.tipo));
  const tip = dimensoesTipicasQuadro(modulosDIN, 'embutir');
  const L = usarLegado ? legado!.L : (Number.isFinite(opcoes.L) ? (opcoes.L as number) : tip.L);
  const A = usarLegado ? legado!.A : (Number.isFinite(opcoes.A) ? (opcoes.A as number) : tip.A);
  const maxFileiras = usarLegado ? trilhos : fileirasQueCabemNaAltura(A);
  if (maxFileiras < trilhos) return false;
  const larguraCap = posicoesQueCabemNoTrilho(L);
  const totalMaximo = Math.max(0, Math.round(modulosDIN));
  let total = 0;
  const ocupados = new Set<string>();
  const chave = (trilho: number, slot: number): string => `${trilho}:${slot}`;
  const ocupa = (trilho: number, slot: number, polos: number): boolean => {
    const cap = capacidades[trilho - 1] ?? 0;
    if (slot < 0 || slot + polos > cap) return false;
    for (let k = 0; k < polos; k++) {
      if (ocupados.has(chave(trilho, slot + k))) return false;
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
    if (!Number.isInteger(largura) || largura < 1) return false;
    total += largura;
    if (total > totalMaximo) return false;
    if (m.trilho !== undefined || m.slot !== undefined) {
      if (m.trilho === undefined || m.slot === undefined) return false;
      if (!Number.isInteger(m.trilho) || !Number.isInteger(m.slot) || m.trilho < 1 || m.slot < 0) return false;
      if (m.trilho > trilhos || m.slot + largura > (capacidades[m.trilho - 1] ?? 0)) return false;
      if (!ocupa(m.trilho, m.slot, largura)) return false;
      continue;
    }
    if (slot + largura > (capacidades[trilho - 1] ?? 0)) {
      trilho += 1;
      slot = 0;
      if (trilho > trilhos) return false;
    }
    let guarda = 0;
    while (!ocupa(trilho, slot, largura)) {
      slot += 1;
      guarda += 1;
      if (guarda > Math.max(1, larguraCap * trilhos)) return false;
      if (slot + largura > (capacidades[trilho - 1] ?? 0)) {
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
  // `posicoes` é o nome antigo/do planejador para o total de posições DIN: quando `modulosDIN` não veio, lê dele para a
  // capacidade acompanhar o quadro que nasceu com `posicoes: 24` em vez de cair no tamanho padrão 12.
  const brutoDin = c.values?.modulosDIN ?? c.values?.posicoes ?? tipo?.valores.modulosDIN ?? familia?.parametros.find((q) => q.id === 'modulosDIN')?.padrao;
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
  const din = values?.modulosDIN ?? values?.posicoes;
  if (din === undefined || !values) return values;
  if (!familia || !familia.parametros.some((q) => q.id === 'modulosDIN')) return values;
  const n = Number(din);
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
