import { decimalSymbolFor, type ValidationIssue } from '@hestia/model';
import { t as tr, type Lang } from './i18nMessages.ts';

/**
 * Avisos normativos de porta (nunca bloqueiam). Os valores vêm de RESUMOS PÚBLICOS de busca, não da norma lida
 * (coleta em docs/estudo-esquadrias/coleta/16-publico-normas-resumos.md); a mensagem diz só a medida e o limite usado.
 */

/** referência: vão livre mínimo de porta, com a folha aberta (m). */
export const PORTA_VAO_LIVRE_MIN_LARGURA_M = 0.8;
export const PORTA_VAO_LIVRE_MIN_ALTURA_M = 2.1;
/** Porta de banheiro em edificação residencial, fora de rota acessível (m). */
export const PORTA_BANHEIRO_RESIDENCIAL_MIN_LARGURA_M = 0.7;
/** referência (edição 2020, segundo resumo): desnível máximo de soleira na rota acessível (mm). */
export const PORTA_SOLEIRA_MAX_MM = 5;

/** Tolerância numérica para comparar medidas em metros (1 µm). */
const EPS_M = 1e-6;

/** Dados de uma porta, já resolvidos pelo chamador. Não depende do modelo do projeto. */
export interface PortaNormaInput {
  id: string;
  /** Nome da peça e ambiente, para a mensagem; sem ele vale o id. */
  rotulo?: string;
  /** Vão livre com a folha aberta (m). */
  vaoLivreLarguraM: number;
  vaoLivreAlturaM: number;
  /** Desnível da soleira (mm). `null` ou ausente = não informado. */
  soleiraMm?: number | null;
  /** Porta situada na rota acessível. */
  rotaAcessivel?: boolean;
  /** Porta de um banheiro de edificação declarada residencial. Ausente = não se sabe: vale o mínimo geral. */
  banheiroResidencial?: boolean;
  /** Porta de banheiro que só não aceita o mínimo menor porque o uso da edificação não foi declarado. */
  faltaDeclararUso?: boolean;
  /** Porta com painel de vidro. */
  comVidro?: boolean;
  /** Vidro classificado como seguro. `undefined` ou `null` = não informado (sem aviso). */
  vidroSeguro?: boolean | null;
}

// units-ok: valor de norma em m/mm; texto fixo em pt
const fmt = (v: number): string => String(Math.round(v * 1000) / 1000).replace('.', ',');

const nomeDe = (p: PortaNormaInput): string => p.rotulo ?? `Porta ${p.id}`;

/** Porta com vão livre menor que o mínimo: 0,80 x 2,10 m; a de banheiro residencial fora de rota acessível aceita 0,70 m. */
export function portaVaoLivreIssues(p: PortaNormaInput, lang: Lang = 'pt'): ValidationIssue[] {
  const larguraMin = p.banheiroResidencial && !p.rotaAcessivel ? PORTA_BANHEIRO_RESIDENCIAL_MIN_LARGURA_M : PORTA_VAO_LIVRE_MIN_LARGURA_M;
  const estreita = p.vaoLivreLarguraM < larguraMin - EPS_M;
  const baixa = p.vaoLivreAlturaM < PORTA_VAO_LIVRE_MIN_ALTURA_M - EPS_M;
  if (!estreita && !baixa) return [];
  const medida = (v: number): string => fmt(v).replace(',', decimalSymbolFor(lang));
  const mensagem = tr(lang, 'egb_issue_porta_vao', {
    nome: nomeDe(p),
    largura: medida(p.vaoLivreLarguraM),
    altura: medida(p.vaoLivreAlturaM),
    larguraMin: medida(larguraMin),
    alturaMin: medida(PORTA_VAO_LIVRE_MIN_ALTURA_M),
  });
  // A dica só aparece quando declarar a residência resolveria o aviso.
  const dica = p.faltaDeclararUso && !p.rotaAcessivel && !baixa && p.vaoLivreLarguraM >= PORTA_BANHEIRO_RESIDENCIAL_MIN_LARGURA_M - EPS_M;
  return [{
    severity: 'warning',
    code: 'porta-vao-livre-menor',
    elementId: p.id,
    message: dica ? `${mensagem} ${tr(lang, 'egb_issue_porta_declare_uso')}` : mensagem,
  }];
}

/** referência: soleira acima de 5 mm em porta de rota acessível. */
export function portaSoleiraIssues(p: PortaNormaInput): ValidationIssue[] {
  if (!p.rotaAcessivel || p.soleiraMm == null) return [];
  if (!(p.soleiraMm > PORTA_SOLEIRA_MAX_MM)) return [];
  return [{
    severity: 'warning',
    code: 'porta-soleira-acima-5mm',
    elementId: p.id,
    message: `${nomeDe(p)}: soleira de ${fmt(p.soleiraMm)} mm na rota acessível; o máximo usado é ${PORTA_SOLEIRA_MAX_MM} mm.`,
  }];
}

/** referência: painel de vidro em porta sem classificação de vidro de segurança. */
export function portaVidroIssues(p: PortaNormaInput): ValidationIssue[] {
  if (!p.comVidro || p.vidroSeguro !== false) return [];
  return [{
    severity: 'warning',
    code: 'porta-vidro-nao-seguro',
    elementId: p.id,
    message: `${nomeDe(p)}: painel de vidro não seguro.`,
  }];
}

/** Todos os avisos normativos de porta, na ordem: vão livre, soleira, vidro. Lista vazia quando nada se aplica. */
export function openingNormIssues(portas: readonly PortaNormaInput[], lang: Lang = 'pt'): ValidationIssue[] {
  return portas.flatMap((p) => [...portaVaoLivreIssues(p, lang), ...portaSoleiraIssues(p), ...portaVidroIssues(p)]);
}
