/**
 * Abas de detalhamento que não são de uma peça só: os resumos do projeto (`resumo:ferros`, `resumo:pesos`,
 * `resumo:pilares`) e a planta de armação de um pavimento (`nivel:<pavimento>`). Usam a mesma aba de desenho.
 */
import type { Id, Project } from '@hestia/model';
import { detalharArmacaoDoNivel, detalharResumo, PREFIXO_ARMACAO_NIVEL, PREFIXO_RESUMO, type DetalheElemento, type OpcoesDetalhe, type TipoResumo } from '@hestia/render';
import { t, type Lang } from './i18n.ts';

export const RESUMOS: readonly TipoResumo[] = ['ferros', 'pesos', 'pilares'];

export type DetalheVirtual = { tipo: 'resumo'; resumo: TipoResumo } | { tipo: 'nivel'; levelId: Id };

export const idDoResumo = (r: TipoResumo): Id => `${PREFIXO_RESUMO}${r}`;
export const idDoNivel = (levelId: Id): Id => `${PREFIXO_ARMACAO_NIVEL}${levelId}`;

export function lerVirtual(id: string): DetalheVirtual | null {
  if (id.startsWith(PREFIXO_RESUMO)) {
    const r = id.slice(PREFIXO_RESUMO.length) as TipoResumo;
    return RESUMOS.includes(r) ? { tipo: 'resumo', resumo: r } : null;
  }
  if (id.startsWith(PREFIXO_ARMACAO_NIVEL)) return { tipo: 'nivel', levelId: id.slice(PREFIXO_ARMACAO_NIVEL.length) };
  return null;
}

/** Nome da aba virtual; `null` quando o id não é virtual ou o pavimento deixou de existir. */
export function rotuloVirtual(project: Project, id: string, lang: Lang): string | null {
  const v = lerVirtual(id);
  if (!v) return null;
  if (v.tipo === 'resumo') return t(lang, v.resumo === 'ferros' ? 'det031_resumo_ferros' : v.resumo === 'pesos' ? 'det031_resumo_pesos' : 'det031_resumo_pilares');
  const nivel = project.levels.find((n) => n.id === v.levelId);
  return nivel ? t(lang, 'det031_planta_armacao', { nivel: nivel.name }) : null;
}

export function gerarVirtual(project: Project, id: string, opcoes: OpcoesDetalhe): DetalheElemento | null {
  const v = lerVirtual(id);
  if (!v) return null;
  if (v.tipo === 'resumo') return detalharResumo(project, v.resumo, opcoes);
  return detalharArmacaoDoNivel(project, v.levelId, opcoes);
}
