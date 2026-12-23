/**
 * Passos de desfazer do assistente: o texto gravado no histórico (traduzido na hora de mostrar) e, para o registro da
 * conversa, se cada um está desfeito.
 */

import { create } from 'zustand';
import type { ProjectStore } from '@hestia/model';

/** O que é preciso do histórico; o projeto do app tem as duas. */
type Historico = { readonly subscribe?: ProjectStore['subscribe']; readonly situacaoDoPasso?: ProjectStore['situacaoDoPasso'] };

export const PREFIXO_PASSO = 'ia:';

let sequencia = 0;
let ultimo: string | undefined;
const vigiados = new WeakMap<Historico, Set<string>>();

export const usePassos = create<{ readonly desfeitos: ReadonlySet<string> }>(() => ({ desfeitos: new Set() }));

export function rotuloDoPasso(passo: { op: string; tipo: string; n: number; nome?: string } | null): string {
  sequencia += 1;
  const { op, tipo, n, nome } = passo ?? { op: '', tipo: '', n: 0 };
  return `${PREFIXO_PASSO}${op}:${tipo}:${n}:${sequencia}:${nome ?? ''}`;
}

export const ultimoPasso = (): string | undefined => ultimo;

/** Guarda o passo recém-gravado e passa a acompanhar o Desfazer e o Refazer do projeto. */
export function registrarPasso(store: Historico, rotulo: string): void {
  ultimo = rotulo;
  let passos = vigiados.get(store);
  if (!passos) {
    const doProjeto = new Set<string>();
    passos = doProjeto;
    vigiados.set(store, doProjeto);
    store.subscribe?.(() => {
      const desfeitos = new Set(usePassos.getState().desfeitos);
      let mudou = false;
      for (const passo of doProjeto) {
        // Passo que saiu das duas pilhas (edição nova depois do Desfazer) fica como estava.
        const situacao = store.situacaoDoPasso?.(passo);
        if (situacao === 'desfeito' && !desfeitos.has(passo)) mudou = !!desfeitos.add(passo);
        if (situacao === 'feito' && desfeitos.delete(passo)) mudou = true;
      }
      if (mudou) usePassos.setState({ desfeitos });
    });
  }
  passos.add(rotulo);
}
