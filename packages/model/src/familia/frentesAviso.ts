import type { Caixaria } from './tiposCaixaria.ts';

/*
 * Aviso de gaveta no sistema de frentes: nele a gaveta é só a FRENTE (sem caixa nem corrediça na lista de corte;
 * o puxador, desde a E10, aparece na lista e no 3D). A gaveta completa existe no preenchimento por espaço (sem
 * frentes). A correção completa (caixa e corrediça nas gavetas de frente) fica para a 0.2.8; por ora o editor avisa.
 */

/** Gavetas (peças de frente) que o registro de frentes gera sem caixa nem corrediça; 0 sem frentes. */
export function gavetasSemCaixaEmFrentes(cx: Caixaria | undefined): number {
  const frentes = cx?.frentes?.frentes ?? [];
  let total = 0;
  for (const f of frentes) if (f.tipo === 'gavetas') total += f.quantidade ?? 3;
  return total;
}
