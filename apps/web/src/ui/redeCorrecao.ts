import { diagnosticarRede, planejarCorrecao, type Diagnostico, type ResultadoCorrecao } from '@hestia/engine';
import type { Project, ProjectStore } from '@hestia/model';
import { corrigirAviso, corrigirTudoSeguro, type AmbienteCorrecao } from '@hestia/tools';

/*
 * Lógica (sem React) da correção guiada do painel "Verificar rede" (ficha F10): a lista com o plano de cada aviso, o 'Corrigir' de um aviso
 * e o 'Corrigir tudo que for seguro'. Tudo grava pelo ensaio de `corrigirAviso`/`corrigirTudoSeguro`, um passo de desfazer por correção.
 */

type Tradutor = (chave: never, params?: Record<string, string | number>) => string;

/** Um aviso da lista com o texto e o que a correção pode fazer por ele. */
export interface ItemRede<T> {
  d: Diagnostico;
  texto: T;
  correcao: ResultadoCorrecao;
}

/** O botão do item: 'corrigir' (há plano), 'tracar' (eletroduto sem correção automática, mas com porta livre para sair) ou nenhum. */
export function acaoDoItem(c: ResultadoCorrecao): 'corrigir' | 'tracar' | null {
  if (c.ok) return 'corrigir';
  return c.tracar ? 'tracar' : null;
}

/** Itens da lista (diagnóstico + plano). Calculado uma vez por versão do projeto: o planejamento roda o diagnóstico mais de uma vez. */
export function itensDaRede<T>(p: Project, texto: (d: Diagnostico) => T): Array<ItemRede<T>> {
  return diagnosticarRede(p).map((d) => ({ d, texto: texto(d), correcao: planejarCorrecao(p, d) }));
}

export const ambienteDe = (store: ProjectStore): AmbienteCorrecao => ({ project: () => store.project, exec: (c) => store.exec(c), transaction: (rotulo, fn) => store.transaction(rotulo, fn) });

/** Corrige um aviso e devolve a mensagem de status (a descrição e os alertas, ou o motivo de não ter corrigido). */
export function corrigirUm(store: ProjectStore, d: Diagnostico, t: Tradutor): string {
  const r = corrigirAviso(ambienteDe(store), d);
  if (!r.ok) return t('rede_corrigir_recusa' as never, { motivo: r.motivo });
  return [t('rede_corrigido' as never, { desc: r.descricao }), ...r.alertas].join(' ');
}

/** Corrige tudo que for seguro e devolve o resumo 'N corrigidos, M sem correção automática' (com o aviso de parada, se foi o caso). */
export function corrigirTudo(store: ProjectStore, t: Tradutor): string {
  const r = corrigirTudoSeguro(ambienteDe(store));
  const resumo = t('rede_corrigir_resumo' as never, { n: r.corrigidos, m: r.semCorrecao });
  return r.parou ? `${resumo} ${t('rede_corrigir_parou' as never)}` : resumo;
}
