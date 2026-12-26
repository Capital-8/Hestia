import type { CorpoResolvido } from './corposTipos.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import type { Malha } from './malha.ts';

/*
 * Malha sólida dos corpos por vista (corte, elevação), usada por `cortarCorpos.ts`.
 */

/**
 * Malha local (sólida) dos corpos por vista, memoizada pela lista de corpos da resolução (`resolverComponente` devolve a MESMA lista
 * para a mesma família, tipo e valores). A malha de um tê tem milhares de triângulos e levava dezenas de ms a cada corte, elevação ou
 * silhueta; agora é calculada uma vez por resolução. Quem chama com uma lista nova (testes, editor de famílias) só não aproveita o cache.
 */
const MALHA_POR_VISTA = new WeakMap<CorpoResolvido[], Map<string, Malha>>();

export function solidasDaVista(corpos: CorpoResolvido[], vistas: VistaCorte[]): Malha {
  const chave = vistas.join('+');
  let porVista = MALHA_POR_VISTA.get(corpos);
  if (!porVista) { porVista = new Map(); MALHA_POR_VISTA.set(corpos, porVista); }
  let m = porVista.get(chave);
  if (!m) { m = malhaDosCorpos(filtrarPorVista(corpos, vistas)).solidas; porVista.set(chave, m); }
  return m;
}

export type VistaCorte = 'corte' | 'elevacao';

function corpoNaVista(c: CorpoResolvido, vista: VistaCorte): boolean {
  return !c.vazio && (c.vistas === null || c.vistas.includes(vista));
}

/** Os corpos que não entram nas vistas dadas viram "vazios" (a malha sólida os ignora). */
const filtrarPorVista = (corpos: CorpoResolvido[], vistas: VistaCorte[]): CorpoResolvido[] =>
  corpos.map((c) => (vistas.some((v) => corpoNaVista(c, v)) ? c : { ...c, vazio: true }));
