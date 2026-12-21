/**
 * "Atualizar todos": gera os detalhamentos em fatias, nos intervalos livres do navegador, para a tela não travar com
 * centenas de peças. O progresso é avisado a cada fatia e o lote pode ser interrompido.
 */
import type { Id, ProjectStore } from '@hestia/model';
import type { Lang } from '@hestia/render';
import { gerarDetalhe, notificarDetalhamento } from './detalhamentoEstrutural.ts';
import { marcasIguaisDe } from './detalhamentoNavegador.ts';

/** Orçamento de cada fatia (ms): abaixo disso a interface continua respondendo. */
export const FATIA_MS = 24;

export type Agendador = (passo: () => void) => void;

export const agendarNoOcioso: Agendador = (passo) => {
  const w = globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(passo, { timeout: 200 });
  else setTimeout(passo, 0);
};

export interface Lote {
  cancelar: () => void;
  /** Resolve quando terminar (ou ao cancelar), com a quantidade gerada. */
  fim: Promise<number>;
}

export function atualizarEmLote(
  store: ProjectStore,
  ids: readonly Id[],
  lang: Lang,
  aoAndar: (feito: number, total: number) => void = () => {},
  agendar: Agendador = agendarNoOcioso,
  agora: () => number = () => performance.now(),
): Lote {
  let cancelado = false;
  let i = 0;
  const fim = new Promise<number>((resolver) => {
    const passo = (): void => {
      const limite = agora() + FATIA_MS;
      while (!cancelado && i < ids.length && agora() < limite) {
        const id = ids[i++]!;
        gerarDetalhe(store, id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDe(store.project, id) });
      }
      aoAndar(i, ids.length);
      notificarDetalhamento();
      if (cancelado || i >= ids.length) resolver(i);
      else agendar(passo);
    };
    agendar(passo);
  });
  return { cancelar: () => { cancelado = true; }, fim };
}
