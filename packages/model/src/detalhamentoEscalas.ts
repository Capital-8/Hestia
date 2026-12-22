import type { Id } from './types.ts';

/**
 * Escalas dos desenhos de detalhamento estrutural (por tipo de desenho). São denominares (50 = 1:50). Campos
 * opcionais e aditivos: ausentes valem as escalas de sempre e não mudam `SCHEMA_VERSION`.
 */
export const TIPOS_ESCALA_DETALHAMENTO = ['elevacao', 'corte', 'forma', 'ganchos', 'planta'] as const;
export type TipoEscalaDetalhamento = (typeof TIPOS_ESCALA_DETALHAMENTO)[number];

export interface EscalasDetalhamento {
  /** Elevação, lances do pilar e vistas verticais (laje: planta quando não há `planta`). */
  elevacao?: number;
  /** Cortes e seções (inclui a continuidade da laje). */
  corte?: number;
  /** Barras desdobradas (formas da direita). */
  forma?: number;
  /** Detalhe típico de ganchos. */
  ganchos?: number;
  /** Plantas (sapata, bloco, laje e planta de armação do pavimento). */
  planta?: number;
}

/** Configuração de uma peça: a escala por tipo e, opcionalmente, a escala própria de um desenho (id do bloco). */
export interface EscalaDetalhamentoPeca extends EscalasDetalhamento {
  desenhos?: Record<string, number>;
}

/** Opções de escala oferecidas na interface (as mesmas escalas práticas da prancha). */
export const ESCALAS_DETALHAMENTO_OPCOES = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 125, 150, 200, 250, 500] as const;

export const ehEscalaDetalhamentoValida = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Normaliza uma escala (positiva e finita) ou lança erro com a mensagem dada. */
export function normalizarEscalaDetalhamento(v: unknown, erro: () => Error): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (!ehEscalaDetalhamentoValida(v)) throw erro();
  return v;
}

/** Normaliza um mapa de escalas por tipo (descarta ausentes e campos vazios). */
export function normalizarEscalasDetalhamento(
  raw: (EscalasDetalhamento & { desenhos?: Record<string, number> }) | undefined,
  erro: () => Error,
  comDesenhos = false,
): EscalaDetalhamentoPeca | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: EscalaDetalhamentoPeca = {};
  for (const tipo of TIPOS_ESCALA_DETALHAMENTO) {
    const v = normalizarEscalaDetalhamento(raw[tipo as keyof EscalasDetalhamento], erro);
    if (v !== undefined) out[tipo] = v;
  }
  if (comDesenhos && raw.desenhos && typeof raw.desenhos === 'object') {
    const desenhos: Record<string, number> = {};
    for (const [id, v] of Object.entries(raw.desenhos)) {
      const n = normalizarEscalaDetalhamento(v, erro);
      if (id.trim() !== '' && n !== undefined) desenhos[id] = n;
    }
    if (Object.keys(desenhos).length > 0) out.desenhos = desenhos;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Escala configurada de um tipo numa configuração (ou indefinida). */
export function escalaDetalhamentoDe(cfg: EscalasDetalhamento | undefined, tipo: TipoEscalaDetalhamento): number | undefined {
  const v = cfg?.[tipo];
  return ehEscalaDetalhamentoValida(v) ? v : undefined;
}

/** Ids de elementos que usam uma escala própria (utilitário de limpeza/consulta). */
export const idsComEscalaDetalhamento = (mapa: Readonly<Record<Id, EscalaDetalhamentoPeca>> | undefined): Id[] =>
  Object.keys(mapa ?? {});
