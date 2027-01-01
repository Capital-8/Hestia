import type { DominioLigacao, Project } from '@hestia/model';

/*
 * Dados do dimensionamento hidráulico simplificado (frente c-dimens): aparelhos com unidades de descarga e pesos, séries de
 * diâmetro e limites. Nada aqui é norma: são valores típicos de mercado (conferir), guardados em `Project.notasProjeto` sob as
 * chaves `hidro.*` para o usuário ajustar na tabela do painel. O cálculo fica em `dimensionamentoHidraulico.ts`.
 */

export type DominioHidraulico = 'esgoto' | 'agua_fria' | 'agua_quente';

export const DOMINIOS_HIDRAULICOS: readonly DominioHidraulico[] = ['esgoto', 'agua_fria', 'agua_quente'];

/** Domínio hidráulico de uma ligação, ou null (ventilação, pluvial, elétrica etc. ficam de fora nesta fase). */
export function dominioHidraulico(d: DominioLigacao): DominioHidraulico | null {
  return d === 'esgoto' || d === 'agua_fria' || d === 'agua_quente' ? d : null;
}

export interface AparelhoHidraulicoPadrao {
  /** Id estável usado na chave da nota (`hidro.ud.<id>` e `hidro.peso.<id>`) e no texto da interface. */
  id: string;
  /** Famílias da biblioteca que representam o aparelho. */
  familias: readonly string[];
  /** Trecho do nome normalizado, para famílias renomeadas ou de arquivo antigo. */
  nomes: readonly string[];
  unidadeDescarga: number;
  peso: number;
}

/*
 * CONFERIR: valor típico de mercado (conferir). Unidade de descarga (esgoto) e peso (água) por aparelho; o usuário os edita no
 * painel e o valor editado vale sobre o padrão.
 */
export const APARELHOS_HIDRAULICOS: readonly AparelhoHidraulicoPadrao[] = [
  { id: 'vaso', familias: ['fam_vaso_sanitario'], nomes: ['vaso'], unidadeDescarga: 6, peso: 0.5 },
  { id: 'lavatorio', familias: ['fam_lavatorio', 'fam_torneira_lavatorio', 'fam_misturador_lavatorio', 'fam_misturador_parede', 'fam_cuba_apoio'], nomes: ['lavatorio'], unidadeDescarga: 1, peso: 0.5 },
  { id: 'pia', familias: ['fam_pia_cozinha'], nomes: ['pia de cozinha', 'pia'], unidadeDescarga: 2, peso: 0.7 },
  { id: 'tanque', familias: ['fam_tanque_lavar'], nomes: ['tanque'], unidadeDescarga: 2, peso: 1 },
  { id: 'maquina', familias: ['fam_maquina_lavar_roupa'], nomes: ['maquina de lavar'], unidadeDescarga: 2, peso: 1 },
  { id: 'chuveiro', familias: ['fam_chuveiro_eletrico', 'fam_chuveiro_misturador'], nomes: ['chuveiro'], unidadeDescarga: 2, peso: 0.5 },
  { id: 'torneira', familias: ['fam_torneira_jardim', 'fam_torneira_parede'], nomes: ['torneira'], unidadeDescarga: 1, peso: 0.5 },
  { id: 'ralo', familias: ['fam_ralo', 'fam_ralo_seco', 'fam_ralo_sifonado'], nomes: ['ralo'], unidadeDescarga: 1, peso: 0 },
  { id: 'mictorio', familias: ['fam_mictorio'], nomes: ['mictorio'], unidadeDescarga: 2, peso: 0.5 },
  { id: 'bide', familias: ['fam_bide', 'fam_ducha_higienica'], nomes: ['bide', 'ducha higienica'], unidadeDescarga: 1, peso: 0.5 },
] as const;

/** Chave da nota de um campo do aparelho. */
export function chaveDoAparelho(id: string, campo: 'ud' | 'peso'): string {
  return `hidro.${campo}.${id}`;
}

/** Valor efetivo da nota `hidro.*`: o editado no projeto, quando finito e não negativo; senão o padrão desta tabela. */
export function valorHidraulico(p: Pick<Project, 'notasProjeto'>, chave: string, padrao: number): number {
  const editado = p.notasProjeto?.[chave]?.valor;
  return typeof editado === 'number' && Number.isFinite(editado) && editado >= 0 ? editado : padrao;
}

/** Unidade de descarga do aparelho `id` (valor do projeto ou padrão). */
export function unidadeDescargaDe(p: Pick<Project, 'notasProjeto'>, id: string): number {
  return valorHidraulico(p, chaveDoAparelho(id, 'ud'), valorAparelho(id)?.unidadeDescarga ?? 0);
}

/** Peso de água do aparelho `id` (valor do projeto ou padrão). */
export function pesoDe(p: Pick<Project, 'notasProjeto'>, id: string): number {
  return valorHidraulico(p, chaveDoAparelho(id, 'peso'), valorAparelho(id)?.peso ?? 0);
}

export function valorAparelho(id: string): AparelhoHidraulicoPadrao | undefined {
  return APARELHOS_HIDRAULICOS.find((a) => a.id === id);
}

/** Minúsculas e sem acento, para casar o nome da família com a lista de apelidos. */
export function normalizarNomeHidraulico(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Aparelho da família: primeiro pelo id da biblioteca, depois pelo nome; null quando não é aparelho hidráulico. */
export function aparelhoDaFamilia(familiaId: string, familiaNome: string): AparelhoHidraulicoPadrao | null {
  const porId = APARELHOS_HIDRAULICOS.find((a) => a.familias.includes(familiaId));
  if (porId) return porId;
  const nome = normalizarNomeHidraulico(familiaNome);
  return APARELHOS_HIDRAULICOS.find((a) => a.nomes.some((n) => nome.includes(n))) ?? null;
}

/** Série de diâmetros nominais (mm) do esgoto: candidatos do cálculo, ampliados pelos da família do tubo. */
export const SERIE_DN_ESGOTO: readonly number[] = [40, 50, 75, 100, 150, 200, 250, 300];

/** Série de diâmetros nominais (mm) da água: candidatos do cálculo, ampliados pelos da família do tubo. */
export const SERIE_DN_AGUA: readonly number[] = [15, 20, 22, 25, 28, 32, 35, 40, 42, 50, 60, 75, 100];

export interface LimiteUdEsgoto {
  dn: number;
  /** Unidades de descarga acumuladas até este DN. */
  udMax: number;
  chave: string;
}

/*
 * CONFERIR: valor típico de mercado (conferir). Limite de unidades de descarga acumuladas por diâmetro; o usuário edita cada
 * limite no painel e o valor editado vale sobre o padrão.
 */
export const LIMITES_UD_ESGOTO: readonly LimiteUdEsgoto[] = [
  { dn: 40, udMax: 3, chave: 'hidro.esgoto.limiteUd40' },
  { dn: 50, udMax: 6, chave: 'hidro.esgoto.limiteUd50' },
  { dn: 75, udMax: 20, chave: 'hidro.esgoto.limiteUd75' },
  { dn: 100, udMax: 160, chave: 'hidro.esgoto.limiteUd100' },
  { dn: 150, udMax: 620, chave: 'hidro.esgoto.limiteUd150' },
  { dn: 200, udMax: 1400, chave: 'hidro.esgoto.limiteUd200' },
  { dn: 250, udMax: 2200, chave: 'hidro.esgoto.limiteUd250' },
  { dn: 300, udMax: 3600, chave: 'hidro.esgoto.limiteUd300' },
] as const;

/** Valor efetivo de um limite de UD (projeto ou padrão). */
export function limiteUdDe(p: Pick<Project, 'notasProjeto'>, limite: LimiteUdEsgoto): number {
  return valorHidraulico(p, limite.chave, limite.udMax);
}

/** Chaves e padrões das notas gerais do cálculo, na ordem em que o painel as mostra. */
export interface NotaHidraulica {
  chave: string;
  padrao: number;
  unidade: 'UD' | 'L/s' | 'm/s' | 'DN' | '%';
}

export const NOTAS_HIDRAULICAS: readonly NotaHidraulica[] = [
  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'hidro.esgoto.vazaoPorUd', padrao: 0.03, unidade: 'L/s' },
  { chave: 'hidro.esgoto.dnMinimo', padrao: 40, unidade: 'DN' },
  { chave: 'hidro.agua.coeficienteVazao', padrao: 0.3, unidade: 'L/s' },
  { chave: 'hidro.agua.velocidadeMax', padrao: 3, unidade: 'm/s' },
  { chave: 'hidro.agua.dnMinimo', padrao: 20, unidade: 'DN' },
] as const;

/** Valor efetivo de uma nota geral do cálculo. */
export function notaHidraulicaDe(p: Pick<Project, 'notasProjeto'>, chave: string): number {
  const nota = NOTAS_HIDRAULICAS.find((n) => n.chave === chave);
  return valorHidraulico(p, chave, nota?.padrao ?? 0);
}

/** Todas as chaves que o painel edita (aparelhos e notas gerais), para o botão "Restaurar tabela". */
export function chavesDaTabelaHidraulica(): string[] {
  const chaves: string[] = [];
  for (const a of APARELHOS_HIDRAULICOS) {
    chaves.push(chaveDoAparelho(a.id, 'ud'), chaveDoAparelho(a.id, 'peso'));
  }
  for (const n of NOTAS_HIDRAULICAS) chaves.push(n.chave);
  for (const l of LIMITES_UD_ESGOTO) chaves.push(l.chave);
  return chaves;
}
