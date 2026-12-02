import type { Component, ProjectStore } from '@hestia/model';
import { aplicarComprimento, ehTrechoDeTubo } from '@hestia/tools';
import type { ResultadoDaTrocaNoPainel } from './componentPropBitola.ts';

/*
 * Comprimento digitável do trecho selecionado (fase 4, ficha F6a, PARTE 2): para tubo ou eletroduto único na seleção, editar `L` no
 * painel estica (ou encurta) a ponta livre pelo motor de rede; numa sequência de barras (F6c) o valor digitado é o do trecho LÓGICO e as barras e emendas são recalculadas (a conexão da ponta ligada acompanha; acima do L máximo da família ou com
 * a rede ficando com problema, recusa com motivo e nada muda). Qualquer outra seleção segue o caminho de sempre (`tratado: false`).
 */
export function trocarComprimentoPeloPainel(store: ProjectStore, componentes: readonly Component[], mm: number): ResultadoDaTrocaNoPainel {
  const c = componentes.length === 1 ? componentes[0] : undefined;
  if (!c || !Number.isFinite(mm) || !ehTrechoDeTubo(store.project, c.id)) return { tratado: false, mensagem: '' };
  const r = aplicarComprimento({ project: () => store.project, exec: (cmd) => store.exec(cmd), transaction: (rotulo, fn) => store.transaction(rotulo, fn) }, c.id, mm);
  if (!r.ok) return { tratado: true, recusa: r.motivo, mensagem: r.motivo };
  return { tratado: true, mensagem: [`Comprimento do trecho alterado para ${Math.round(mm)} mm.`, ...r.mensagens].join(' ') };
}
