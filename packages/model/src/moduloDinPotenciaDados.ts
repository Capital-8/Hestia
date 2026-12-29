/*
 * Dados dos módulos de potência e demais acessórios do catálogo do quadro (ficha elet-disjuntores-potencia):
 * correntes padrão por tipo, tabela de carcaças do disjuntor de caixa moldada, larguras/alturas/profundidades típicas
 * de mercado (conferir, editáveis) e diâmetro de cabo dos bornes. Sem marcas nem nomes de normas.
 */

/** Tipos acrescentados por esta ficha. A lista antiga de `quadroModulos.ts` fica intacta. */
export const TIPOS_MODULO_POTENCIA = [
  '1P_N', '4P', 'DIN_ALTO', 'CAIXA_MOLDADA', 'GUARDA_MOTOR', 'FUSIVEL', 'MEDIDOR',
  'TEMPORIZADOR', 'SINALIZADOR', 'VOLTIMETRO', 'AMPERIMETRO', 'RELE_FALTA_FASE', 'BORNE_PASSAGEM',
] as const;
export type TipoModuloPotencia = (typeof TIPOS_MODULO_POTENCIA)[number];

export type TamanhoCarcaca = 'pequena' | 'media' | 'grande';
export const TAMANHOS_CARCACA = ['pequena', 'media', 'grande'] as const;
export type FormatoFusivel = '10x38' | '14x51';
export const FORMATOS_FUSIVEL = ['10x38', '14x51'] as const;
export type CorSinalizador = 'verde' | 'amarelo' | 'vermelho';
export const CORES_SINALIZADOR = ['verde', 'amarelo', 'vermelho'] as const;
export type FuncaoBorne = 'fase' | 'neutro' | 'terra' | 'comando';
export const FUNCOES_BORNE = ['fase', 'neutro', 'terra', 'comando'] as const;

/** Dimensões típicas de mercado (mm) da caixa moldada por tamanho de carcaça. CONFERIR: editáveis por módulo. */
export interface DimensoesCarcacaMm {
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
}

export const DIMENSOES_CAIXA_MOLDADA_MM: Readonly<Record<TamanhoCarcaca, DimensoesCarcacaMm>> = {
  pequena: { larguraMm: 75, alturaMm: 130, profundidadeMm: 70 },
  media: { larguraMm: 105, alturaMm: 160, profundidadeMm: 82 },
  grande: { larguraMm: 140, alturaMm: 260, profundidadeMm: 105 },
};

export const CORRENTES_DISJUNTOR_DIN = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125] as const;
export const CORRENTES_DISJUNTOR_1PN = [6, 10, 16, 20, 25, 32, 40, 50, 63] as const;
export const CORRENTES_DISJUNTOR_ALTO = [80, 100, 125] as const;
export const CORRENTES_CAIXA_MOLDADA = [100, 125, 160, 200, 250, 400, 630] as const;
export const CORRENTES_GUARDA_MOTOR = [1, 1.6, 2.5, 4, 6.3, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100] as const;
export const CORRENTES_FUSIVEL = [10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125] as const;
export const CORRENTES_MEDIDOR = [5, 10, 20, 40, 60, 80, 100] as const;
export const CORRENTES_TEMPORIZADOR = [1, 2, 3, 5, 10, 16] as const;
export const CORRENTES_SINALIZADOR = [1, 2, 3, 5, 10] as const;
export const CORRENTES_VOLTIMETRO = [1] as const;
export const CORRENTES_AMPERIMETRO = [1, 5, 10, 20, 40, 60, 80, 100] as const;
export const CORRENTES_RELE_FALTA_FASE = [1, 2, 3, 5, 10, 16] as const;
export const CORRENTES_BORNE = [10, 16, 25, 32, 40, 63, 80, 100, 125, 150] as const;

const CORRENTES_POR_TIPO: Readonly<Record<string, readonly number[]>> = {
  '1P': CORRENTES_DISJUNTOR_DIN,
  '2P': CORRENTES_DISJUNTOR_DIN,
  '3P': CORRENTES_DISJUNTOR_DIN,
  '4P': CORRENTES_DISJUNTOR_DIN,
  '1P_N': CORRENTES_DISJUNTOR_1PN,
  DIN_ALTO: CORRENTES_DISJUNTOR_ALTO,
  CAIXA_MOLDADA: CORRENTES_CAIXA_MOLDADA,
  GERAL: CORRENTES_DISJUNTOR_DIN,
  SECCIONADOR: CORRENTES_DISJUNTOR_DIN,
  DR2P: CORRENTES_DISJUNTOR_DIN,
  DR4P: CORRENTES_DISJUNTOR_DIN,
  DPS: CORRENTES_DISJUNTOR_1PN,
  GUARDA_MOTOR: CORRENTES_GUARDA_MOTOR,
  FUSIVEL: CORRENTES_FUSIVEL,
  MEDIDOR: CORRENTES_MEDIDOR,
  TEMPORIZADOR: CORRENTES_TEMPORIZADOR,
  SINALIZADOR: CORRENTES_SINALIZADOR,
  VOLTIMETRO: CORRENTES_VOLTIMETRO,
  AMPERIMETRO: CORRENTES_AMPERIMETRO,
  RELE_FALTA_FASE: CORRENTES_RELE_FALTA_FASE,
  BORNE_PASSAGEM: CORRENTES_BORNE,
  CONTATOR: CORRENTES_GUARDA_MOTOR,
  RELE_IMPULSO: CORRENTES_TEMPORIZADOR,
  TOMADA_DIN: [10, 16, 20, 32] as const,
  CEGO: [16] as const,
};

/** Correntes comerciais padrão selecionáveis para cada tipo (lista fechada). */
export function correntesPadraoDoTipo(tipo: string): readonly number[] {
  return CORRENTES_POR_TIPO[tipo] ?? CORRENTES_DISJUNTOR_DIN;
}

/** Corrente inicial sugerida ao trocar para o tipo (valor típico de mercado). */
export function correntePadraoDoTipo(tipo: string): number {
  switch (tipo) {
    case '1P': return 16;
    case '2P': return 25;
    case '3P': return 32;
    case '4P': return 63;
    case '1P_N': return 20;
    case 'DIN_ALTO': return 100;
    case 'CAIXA_MOLDADA': return 100;
    case 'GERAL': return 63;
    case 'SECCIONADOR': return 63;
    case 'DR2P':
    case 'DR4P': return 40;
    case 'DPS': return 20;
    case 'GUARDA_MOTOR': return 16;
    case 'FUSIVEL': return 32;
    case 'MEDIDOR': return 60;
    case 'TEMPORIZADOR': return 10;
    case 'SINALIZADOR': return 2;
    case 'VOLTIMETRO': return 1;
    case 'AMPERIMETRO': return 5;
    case 'RELE_FALTA_FASE': return 10;
    case 'BORNE_PASSAGEM': return 32;
    case 'CONTATOR': return 32;
    case 'RELE_IMPULSO': return 16;
    case 'TOMADA_DIN': return 16;
    case 'CEGO': return 16;
    default: return 16;
  }
}

/** Tipos em que a curva B/C/D é selecionável. */
export const TIPOS_COM_CURVA: readonly string[] = ['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'CAIXA_MOLDADA', 'GERAL', 'DR2P', 'DR4P'];

/** Tipos que aceitam capacidade de interrupção em kA. */
export const TIPOS_COM_CAPACIDADE_INTERRUPCAO: readonly string[] = [
  '1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'CAIXA_MOLDADA', 'GERAL', 'DR2P', 'DR4P', 'DPS', 'GUARDA_MOTOR', 'FUSIVEL',
];

export function tipoAceitaCurva(tipo: string): boolean {
  return TIPOS_COM_CURVA.includes(tipo);
}

export function tipoAceitaCapacidadeInterrupcao(tipo: string): boolean {
  return TIPOS_COM_CAPACIDADE_INTERRUPCAO.includes(tipo);
}

export function capacidadeInterrupcaoPadraoKa(tipo: string, corrente = 0): number {
  if (tipo === 'CAIXA_MOLDADA') {
    const t = tamanhoCarcacaPorCorrente(corrente);
    return t === 'pequena' ? 25 : t === 'media' ? 36 : 50;
  }
  if (tipo === 'DIN_ALTO') return 10;
  if (tipo === 'DPS') return 20;
  if (tipo === 'GUARDA_MOTOR') return 10;
  if (tipo === 'FUSIVEL') return 50;
  if (TIPOS_MODULO_POTENCIA.includes(tipo as TipoModuloPotencia)) return 6;
  return 6;
}

/** Tamanho de carcaça típico pela corrente nominal (100/125 pequena; 160/200/250 média; 400/630 grande). */
export function tamanhoCarcacaPorCorrente(corrente: number): TamanhoCarcaca {
  if (Number.isFinite(corrente) && corrente > 250) return 'grande';
  if (Number.isFinite(corrente) && corrente > 125) return 'media';
  return 'pequena';
}

/** Campos aditivos dos módulos novos (capacidade de interrupção, cor/função, carcaça, posição de potência, fusível). */
export interface CamposPotenciaModulo {
  capacidadeInterrupcaoKa?: number;
  cor?: string;
  tamanhoCarcaca?: TamanhoCarcaca;
  dimensoesPotenciaMm?: { larguraMm?: number; alturaMm?: number; profundidadeMm?: number };
  posicaoPotenciaMm?: { x: number; z: number };
  fusivel?: FormatoFusivel;
}

export interface DimensoesModuloPotencia {
  larguraMm: number;
  alturaMm: number;
  profundidadeMm: number;
}

export interface OpcoesDimensaoPotencia {
  corrente?: number;
  fusivel?: string;
  tamanhoCarcaca?: string;
  dimensoesPotenciaMm?: Partial<DimensoesCarcacaMm>;
}

function positivo(v: unknown, padrao: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : padrao;
}

/**
 * Dimensões (mm) dos tipos desta ficha, a partir do tipo, dos polos e das opções editáveis do módulo.
 * Retorna `undefined` para os tipos antigos (que mantêm a tabela original de `quadroModulos.ts`).
 */
export function dimensoesModuloPotencia(
  tipo: string,
  polos: number,
  opcoes: OpcoesDimensaoPotencia = {},
): DimensoesModuloPotencia | undefined {
  const p = Math.max(1, Math.round(Number.isFinite(polos) ? polos : 1));
  switch (tipo) {
    case '4P': return { larguraMm: p * 18, alturaMm: 83, profundidadeMm: 70 };
    case '1P_N': return { larguraMm: 18, alturaMm: 83, profundidadeMm: 70 };
    case 'DIN_ALTO': return { larguraMm: p * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'CAIXA_MOLDADA': {
      const tamanho = (TAMANHOS_CARCACA as readonly string[]).includes(opcoes.tamanhoCarcaca ?? '')
        ? (opcoes.tamanhoCarcaca as TamanhoCarcaca)
        : tamanhoCarcacaPorCorrente(opcoes.corrente ?? 0);
      const base = DIMENSOES_CAIXA_MOLDADA_MM[tamanho];
      const o = opcoes.dimensoesPotenciaMm ?? {};
      return {
        larguraMm: positivo(o.larguraMm, base.larguraMm),
        alturaMm: positivo(o.alturaMm, base.alturaMm),
        profundidadeMm: positivo(o.profundidadeMm, base.profundidadeMm),
      };
    }
    case 'GUARDA_MOTOR': return { larguraMm: p * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'FUSIVEL': {
      const porPolo = opcoes.fusivel === '14x51' ? 2 : 1;
      return { larguraMm: p * porPolo * 18, alturaMm: 90, profundidadeMm: 70 };
    }
    case 'MEDIDOR': return { larguraMm: p * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'TEMPORIZADOR': return { larguraMm: p * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'SINALIZADOR': return { larguraMm: 18, alturaMm: 83, profundidadeMm: 70 };
    case 'VOLTIMETRO':
    case 'AMPERIMETRO': return { larguraMm: 4 * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'RELE_FALTA_FASE': return { larguraMm: 3 * 18, alturaMm: 90, profundidadeMm: 70 };
    case 'BORNE_PASSAGEM': return { larguraMm: 18, alturaMm: 70, profundidadeMm: 55 };
    default: return undefined;
  }
}

/** Quantidade de polos/módulos válida para os tipos desta ficha. */
export function polosValidosDoTipoPotencia(tipo: string, polos: number): boolean | undefined {
  if (!Number.isInteger(polos) || polos < 1 || polos > 6) return false;
  switch (tipo) {
    case '1P_N': return polos === 2;
    case '4P': return polos === 4;
    case 'DIN_ALTO': return polos >= 1 && polos <= 4;
    case 'CAIXA_MOLDADA': return polos >= 2 && polos <= 4;
    case 'GUARDA_MOTOR': return polos >= 1 && polos <= 3;
    case 'FUSIVEL': return polos >= 1 && polos <= 3;
    case 'MEDIDOR': return polos === 4 || polos === 6;
    case 'TEMPORIZADOR': return polos >= 1 && polos <= 2;
    case 'SINALIZADOR': return polos === 1;
    case 'VOLTIMETRO':
    case 'AMPERIMETRO': return polos === 4;
    case 'RELE_FALTA_FASE': return polos === 3;
    case 'BORNE_PASSAGEM': return polos === 1;
    default: return undefined;
  }
}

export function polosPadraoDoTipoPotencia(tipo: string): number | undefined {
  switch (tipo) {
    case '1P_N': return 2;
    case '4P': return 4;
    case 'DIN_ALTO': return 3;
    case 'CAIXA_MOLDADA': return 3;
    case 'GUARDA_MOTOR': return 3;
    case 'FUSIVEL': return 1;
    case 'MEDIDOR': return 4;
    case 'TEMPORIZADOR': return 2;
    case 'SINALIZADOR': return 1;
    case 'VOLTIMETRO': return 4;
    case 'AMPERIMETRO': return 4;
    case 'RELE_FALTA_FASE': return 3;
    case 'BORNE_PASSAGEM': return 1;
    default: return undefined;
  }
}

/** Diâmetro típico do cabo (mm) aceito pelos bornes do módulo; a caixa moldada tem bornes grandes. */
export function diametroCaboDoModulo(tipo: string, opcoes: OpcoesDimensaoPotencia = {}): number {
  switch (tipo) {
    case 'CAIXA_MOLDADA': {
      const t = (TAMANHOS_CARCACA as readonly string[]).includes(opcoes.tamanhoCarcaca ?? '')
        ? (opcoes.tamanhoCarcaca as TamanhoCarcaca)
        : tamanhoCarcacaPorCorrente(opcoes.corrente ?? 0);
      return t === 'pequena' ? 14 : t === 'media' ? 18 : 25;
    }
    case 'GUARDA_MOTOR':
    case 'FUSIVEL': return 10;
    case 'DIN_ALTO': return 9;
    case 'BORNE_PASSAGEM': return 8;
    case 'MEDIDOR': return 6;
    default: return 8;
  }
}
