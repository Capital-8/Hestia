import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Aviso de gaveta no sistema de frentes: uma frente de gaveta SEM `caixaGaveta` é só a FRENTE (sem caixa nem corrediça
 * na lista de corte; o puxador vem da E10). Desde a E4 a gaveta desenhada na fachada já nasce completa; as antigas
 * continuam só frente até o usuário pedir a caixa (`completarGavetasDaFachada`), para o projeto não mudar sozinho.
 */

/** Gavetas (peças de frente) que o registro de frentes gera sem caixa nem corrediça; 0 sem frentes. */
export function gavetasSemCaixaEmFrentes(cx: Caixaria | undefined): number {
  const frentes = cx?.frentes?.frentes ?? [];
  let total = 0;
  for (const f of frentes) if (f.tipo === 'gavetas' && f.caixaGaveta === undefined) total += f.quantidade ?? 3;
  return total;
}
