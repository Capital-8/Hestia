import { nomeSimboloEletrico, type Lang } from '../i18n.ts';

/** " · Quadro geral" / " · Quadro de distribuição" no título das tabelas e diagramas; vazio quando não informado. */
export function usoLegivel(uso: 'geral' | 'distribuicao' | undefined, lang: Lang): string {
  if (!uso) return '';
  const geral = uso === 'geral';
  return ` · ${nomeSimboloEletrico(lang, `fam_quadro_distribuicao_eletrico${geral ? '#geral' : ''}`, geral ? 'Quadro geral' : 'Quadro de distribuição')}`;
}
