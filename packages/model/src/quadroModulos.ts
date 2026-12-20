import type { Component, Id } from './types.ts';
import type { Familia, Valor } from './familia/tipos.ts';

/*
 * Módulos DIN do quadro de distribuição (0.3.1, ficha elet-quadro): dados da instância (`Component.modulos`), tabela de
 * dimensões típicas por número de módulos DIN, disposição exata de cada disjuntor nos trilhos (trilho, índice e ponto de
 * saída no borne inferior) e validação. Todas as medidas são de referência típica de mercado (conferir), em milímetros.
 */

export const TIPOS_MODULO_QUADRO = ['1P', '2P', '3P', 'DR2P', 'DR4P', 'DPS', 'GERAL'] as const;
export type TipoModuloQuadro = (typeof TIPOS_MODULO_QUADRO)[number];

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
export interface ModuloQuadro {
  id: Id;
  tipo: TipoModuloQuadro;
  polos: number;
  /** Corrente nominal, em ampères. */
  corrente: number;
  /** Circuito elétrico alimentado por este módulo, quando já atribuído. */
  circuitoId?: Id;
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
  switch (tipo) {
    case '1P': return 1;
    case '2P': return 2;
    case '3P': return 3;
    case 'DR2P': return 2;
    case 'DR4P': return 4;
    case 'DPS': return 1;
    case 'GERAL': return 3;
  }
}

/** O tipo admite esta quantidade de polos? DR de 2 e 4 polos e DPS/geral de 1 a 4; os demais têm polos fixos. */
export function polosValidosDoTipo(tipo: TipoModuloQuadro, polos: number): boolean {
  if (!Number.isInteger(polos) || polos < 1 || polos > 4) return false;
  switch (tipo) {
    case '1P': return polos === 1;
    case '2P': return polos === 2;
    case '3P': return polos === 3;
    case 'DR2P': return polos === 2;
    case 'DR4P': return polos === 4;
    case 'DPS':
    case 'GERAL': return polos >= 1 && polos <= 4;
  }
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
export function dimensoesModuloQuadro(tipo: TipoModuloQuadro, polos: number): DimensoesModuloQuadro {
  const alturaMm = tipo === 'GERAL' ? 100 : tipo === 'DR2P' || tipo === 'DR4P' || tipo === 'DPS' ? 90 : ALTURA_MODULO_PADRAO_MM;
  return { larguraMm: polos * LARGURA_MODULO_DIN_MM, alturaMm, profundidadeMm: PROFUNDIDADE_MODULO_MM };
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
    const tipo = typeof m.tipo === 'string' && (TIPOS_MODULO_QUADRO as readonly string[]).includes(m.tipo) ? (m.tipo as TipoModuloQuadro) : null;
    if (tipo === null) out.push({ codigo: 'quadro-modulo-tipo', mensagem: `Módulo ${rotulo}: tipo de disjuntor inválido.` });
    if (typeof m.polos !== 'number' || !Number.isInteger(m.polos) || m.polos < 1 || m.polos > 4) out.push({ codigo: 'quadro-modulo-polos', mensagem: `Módulo ${rotulo}: os polos precisam ser um inteiro de 1 a 4.` });
    else if (tipo !== null && !polosValidosDoTipo(tipo, m.polos)) out.push({ codigo: 'quadro-modulo-polos', mensagem: `Módulo ${rotulo}: o tipo ${tipo} não aceita ${m.polos} polo(s).` });
    if (typeof m.corrente !== 'number' || !Number.isFinite(m.corrente) || m.corrente <= 0) out.push({ codigo: 'quadro-modulo-corrente', mensagem: `Módulo ${rotulo}: a corrente precisa ser um número maior que zero.` });
    if (m.circuitoId !== undefined && (typeof m.circuitoId !== 'string' || m.circuitoId.trim() === '')) out.push({ codigo: 'quadro-modulo-circuito', mensagem: `Módulo ${rotulo}: o circuito precisa ser um id.` });
  });
  return out;
}

/** Os módulos cabem nas posições DIN do quadro (com quebra para o trilho seguinte)? */
export function modulosCabemNoQuadro(modulos: readonly Pick<ModuloQuadro, 'polos'>[], modulosDIN: number): boolean {
  const trilhos = trilhosPorModulosDin(modulosDIN);
  const porTrilho = posicoesPorTrilhoDe(modulosDIN);
  const totalMaximo = Math.max(0, Math.round(modulosDIN));
  let total = 0;
  let trilho = 1;
  let slot = 0;
  for (const m of modulos) {
    if (!Number.isInteger(m.polos) || m.polos < 1 || m.polos > porTrilho) return false;
    total += m.polos;
    if (total > totalMaximo) return false;
    if (slot + m.polos > porTrilho) {
      trilho += 1;
      slot = 0;
      if (trilho > trilhos) return false;
    }
    slot += m.polos;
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
}

export interface PontoNomeadoQuadro {
  id: string;
  nome: string;
  /** Ponto no sistema local da família, em mm. */
  posicao: [number, number, number];
  /** Sentido para fora do borne, em coordenadas da família. */
  direcao: [number, number, number];
}

export interface DisposicaoModuloQuadro {
  moduloId: Id;
  tipo: TipoModuloQuadro;
  polos: number;
  corrente: number;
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
  const trilhos = Math.max(1, Math.round(o.trilhos));
  const porTrilho = Math.max(1, Math.round(o.posicoesPorTrilho));
  const xBase = (o.L - porTrilho * LARGURA_MODULO_DIN_MM) / 2;
  const yFrontal = Math.max(8, (o.P - PROFUNDIDADE_MODULO_MM) / 2);
  const saida: DisposicaoModuloQuadro[] = [];
  let trilho = 1;
  let slot = 0;
  let indice = 0;
  modulos.forEach((m, ordem) => {
    const dim = dimensoesModuloQuadro(m.tipo, m.polos);
    const larguraModulos = Math.max(1, Math.ceil(dim.larguraMm / LARGURA_MODULO_DIN_MM));
    if (slot + larguraModulos > porTrilho && trilho < trilhos) {
      trilho += 1;
      slot = 0;
      indice = 0;
    }
    const xInicioMm = xBase + slot * LARGURA_MODULO_DIN_MM;
    const xCentroMm = xInicioMm + dim.larguraMm / 2;
    const zCentroMm = centroDoTrilhoQuadro(o.A, trilho);
    const zTopo = zCentroMm + dim.alturaMm / 2;
    const zBase = zCentroMm - dim.alturaMm / 2;
    const yCentro = yFrontal + dim.profundidadeMm / 2;
    saida.push({
      moduloId: m.id,
      tipo: m.tipo,
      polos: m.polos,
      corrente: m.corrente,
      ordem,
      trilho,
      indice,
      slot,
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
      },
      borneSaida: {
        id: `borne_saida_${m.id}`,
        nome: `Borne de saída (base) do módulo ${m.id}`,
        posicao: [xCentroMm, yCentro, zBase],
        direcao: [0, 0, -1],
      },
    });
    slot += larguraModulos;
    indice += 1;
  });
  return saida;
}

/** Pontos de saída (borne inferior) nomeados dos módulos, na ordem da disposição. */
export function pontosDeSaidaDosModulos(disposicao: readonly DisposicaoModuloQuadro[]): PontoNomeadoQuadro[] {
  return disposicao.map((d) => d.borneSaida);
}
