import {
  TIPOS_ESCALA_DETALHAMENTO,
  type EscalaDetalhamentoPeca,
  type EscalasDetalhamento,
  type Id,
  type Project,
  type TipoEscalaDetalhamento,
} from '@hestia/model';
import { gruposDePecasIguais } from './iguais.ts';
import type { OpcoesDetalhe } from './tipos.ts';

const valida = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Escalas padrão do projeto (vazio quando o projeto não configurou). */
export const escalasDetalhamentoDoProjeto = (project: Project): EscalasDetalhamento => project.detalhamentoEscalas ?? {};

/**
 * Overrides próprios da peça (por tipo e por desenho), resolvidos pelo grupo de peças iguais: o grupo usa a MESMA
 * escala, inclusive uma peça nova que entre depois no grupo.
 */
export function configuracaoEscalasDaPeca(project: Project, elementoId: Id): EscalaDetalhamentoPeca {
  const mapa = project.detalhamentoEscalasPorElemento;
  if (!mapa) return {};
  const grupo = gruposDePecasIguais(project).porId.get(elementoId);
  const ids = grupo ? [...grupo.ids, elementoId] : [elementoId];
  const out: EscalaDetalhamentoPeca = {};
  let desenhos: Record<string, number> | undefined;
  for (const id of ids) {
    const cfg = mapa[id];
    if (!cfg) continue;
    for (const tipo of TIPOS_ESCALA_DETALHAMENTO) {
      const v = cfg[tipo];
      if (valida(v)) out[tipo] = v;
    }
    if (cfg.desenhos) {
      for (const [k, v] of Object.entries(cfg.desenhos)) {
        if (!valida(v)) continue;
        desenhos ??= {};
        desenhos[k] = v;
      }
    }
  }
  if (desenhos && Object.keys(desenhos).length > 0) out.desenhos = desenhos;
  return out;
}

/** Escalas efetivas da peça: padrão do projeto + overrides por tipo da peça (sem os overrides por desenho). */
export function escalasDetalhamentoDaPeca(project: Project, elementoId: Id): EscalasDetalhamento {
  const out: EscalasDetalhamento = {};
  const cfg = configuracaoEscalasDaPeca(project, elementoId);
  for (const tipo of TIPOS_ESCALA_DETALHAMENTO) {
    const base = project.detalhamentoEscalas?.[tipo];
    if (valida(base)) out[tipo] = base;
    const proprio = cfg[tipo];
    if (valida(proprio)) out[tipo] = proprio;
  }
  return out;
}

/** Escala própria de um desenho específico da peça (id do bloco, ex. `corte-A`), se houver. */
export function escalaPropriaDoDesenho(project: Project, elementoId: Id, desenho: string): number | undefined {
  const desenhos = configuracaoEscalasDaPeca(project, elementoId).desenhos;
  if (!desenhos) return undefined;
  const exato = desenhos[desenho];
  if (valida(exato)) return exato;
  for (const parte of desenho.split('+')) {
    const v = desenhos[parte];
    if (valida(v)) return v;
  }
  return undefined;
}

/** Tipo de escala de um desenho da composição; `null` para tabelas, resumos e simbologia (papel fixo). */
export function tipoEscalaDoDesenho(desenho: string): TipoEscalaDetalhamento | null {
  const id = desenho.split('+')[0] ?? desenho;
  if (id === 'simbologia' || id === 'resumo' || id.startsWith('tabela') || id.startsWith('resumo') || id.startsWith('quadro')) return null;
  if (id === 'ganchos' || id.startsWith('ganchos')) return 'ganchos';
  if (id.startsWith('forma')) return 'forma';
  if (id.startsWith('corte') || id.startsWith('secao') || id === 'continuidade') return 'corte';
  if (id.startsWith('planta') || id.startsWith('nivel-')) return 'planta';
  return 'elevacao';
}

const campoDaOpcao: Record<TipoEscalaDetalhamento, keyof Pick<OpcoesDetalhe, 'escalaElevacao' | 'escalaCorte' | 'escalaForma' | 'escalaGanchos' | 'escalaPlanta'>> = {
  elevacao: 'escalaElevacao',
  corte: 'escalaCorte',
  forma: 'escalaForma',
  ganchos: 'escalaGanchos',
  planta: 'escalaPlanta',
};

/** Mescla escalas num OpcoesDetalhe sem sobrescrever opções já passadas explicitamente. */
export function aplicarEscalasEmOpcoes(opcoes: OpcoesDetalhe, escalas: EscalasDetalhamento): OpcoesDetalhe {
  let mudou = false;
  const out: OpcoesDetalhe = { ...opcoes };
  for (const tipo of TIPOS_ESCALA_DETALHAMENTO) {
    const v = escalas[tipo];
    const campo = campoDaOpcao[tipo];
    if (valida(v) && out[campo] === undefined) {
      (out as Record<string, unknown>)[campo] = v;
      mudou = true;
    }
  }
  return mudou ? out : opcoes;
}

/** Opções de geração com as escalas padrão do projeto (vistas virtuais, ganchos gerais). */
export function opcoesComEscalasDoProjeto(project: Project, opcoes: OpcoesDetalhe = {}): OpcoesDetalhe {
  return aplicarEscalasEmOpcoes(opcoes, escalasDetalhamentoDoProjeto(project));
}

/** Opções de geração com as escalas efetivas da peça (projeto + peça). */
export function opcoesComEscalasDaPeca(project: Project, elementoId: Id, opcoes: OpcoesDetalhe = {}): OpcoesDetalhe {
  return aplicarEscalasEmOpcoes(opcoes, escalasDetalhamentoDaPeca(project, elementoId));
}

/** Opções de geração para uma vista específica: escalas da peça e, se houver, a escala própria do desenho. */
export function opcoesComEscalasDoDesenho(
  project: Project,
  elementoId: Id,
  desenho: string,
  opcoes: OpcoesDetalhe = {},
): OpcoesDetalhe {
  let out = opcoesComEscalasDaPeca(project, elementoId, opcoes);
  const propria = escalaPropriaDoDesenho(project, elementoId, desenho);
  const tipo = tipoEscalaDoDesenho(desenho);
  if (propria !== undefined && tipo) {
    const campo = campoDaOpcao[tipo];
    if (out[campo] !== propria) {
      const next: OpcoesDetalhe = { ...out };
      (next as Record<string, unknown>)[campo] = propria;
      out = next;
    }
  }
  return out;
}
