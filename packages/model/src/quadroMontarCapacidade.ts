import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';

/*
 * Quantos condutores cada borne recebe, contados como se apertam: um fio é um condutor e o dente de um pente é mais um.
 * Saída de disjuntor de circuito, parafuso de barra e ponta solta levam um; borne de alimentação (entrada de
 * disjuntor, saída do geral ou do diferencial) aceita dois.
 */

/** Proteções que alimentam outras peças (não têm condutor de circuito saindo para o eletroduto). */
export const PECAS_SEM_SAIDA_DE_CIRCUITO: ReadonlySet<string> = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'DPS', 'CAIXA_MOLDADA']);

/** Condutor de fase do protetor contra surto (valor típico de mercado, conferir). */
export const SECAO_DO_PROTETOR = 6;

export interface ContextoCapacidade {
  modulos: readonly ModuloQuadro[];
}

export function contextoDeCapacidade(_p: Pick<Project, 'componentFamilies'>, c: Component, _pontos?: readonly PontoLigacaoQuadro[]): ContextoCapacidade {
  return { modulos: c.modulos ?? [] };
}

const normalizar = (id: string): string => (id.startsWith('bar_') ? `bus_${id.slice(4)}` : id);

function moduloDe(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): ModuloQuadro | undefined {
  return pt.moduloId === undefined ? undefined : ctx.modulos.find((m) => m.id === pt.moduloId);
}

/** Saída de um disjuntor de circuito (um condutor: outro circuito pede outro disjuntor). */
export function ehSaidaDeCircuito(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): boolean {
  if (pt.categoria !== 'modulo_saida') return false;
  const m = moduloDe(ctx, pt);
  return m?.circuitoId !== undefined && !PECAS_SEM_SAIDA_DE_CIRCUITO.has(m.tipo);
}

export function capacidadeDoBorne(ctx: ContextoCapacidade, pt: PontoLigacaoQuadro): 1 | 2 {
  if (pt.categoria === 'terra_carcaca') return 2;
  if (pt.categoria === 'circuito' || pt.categoria === 'barramento' || pt.categoria === 'barramento_entrada' || pt.categoria === 'entrada_geral') return 1;
  // Neutro e terra de circuito fora do corpo da peça: é a ponta do próprio fio.
  if (pt.funcaoBorne === 'neutro' || pt.funcaoBorne === 'terra') return 1;
  return ehSaidaDeCircuito(ctx, pt) ? 1 : 2;
}

/**
 * Dois fios no mesmo aperto somam seção: devolve a soma quando há dois ou mais fios (o dente de pente não conta) num
 * borne de peça, e zero nos demais casos.
 */
export function secaoSomadaNoBorne(pt: PontoLigacaoQuadro, ligacoes: readonly Pick<LigacaoInternaQuadro, 'origem' | 'destino' | 'pente' | 'secaoMm2'>[]): number {
  if (pt.categoria !== 'modulo_entrada' && pt.categoria !== 'modulo_saida') return 0;
  const fios = ligacoes.filter((l) => !l.pente && (normalizar(l.origem) === pt.id || normalizar(l.destino) === pt.id));
  return fios.length < 2 ? 0 : fios.reduce((s, l) => s + l.secaoMm2, 0);
}

/** Condutores no borne: cada fio conta um; todos os elos de um mesmo pente são o único dente que ele tem ali. */
export function condutoresNoBorne(_ctx: ContextoCapacidade, pt: PontoLigacaoQuadro, ligacoes: readonly Pick<LigacaoInternaQuadro, 'origem' | 'destino' | 'pente'>[]): number {
  let fios = 0;
  const dentes = new Set<string>();
  for (const l of ligacoes) {
    if (normalizar(l.origem) !== pt.id && normalizar(l.destino) !== pt.id) continue;
    if (l.pente) dentes.add(l.pente);
    else fios += 1;
  }
  return fios + dentes.size;
}
