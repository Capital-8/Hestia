/**
 * "Atualizar todos": gera os detalhamentos em fatias, nos intervalos livres do navegador, para a tela não travar com
 * centenas de peças. O progresso é avisado a cada fatia e o lote pode ser interrompido.
 */
import type { Id, ProjectStore } from '@hestia/model';
import { marcasIguaisDoElemento, type Lang } from '@hestia/render';
import { gerarDetalhe, notificarDetalhamento } from './detalhamentoEstrutural.ts';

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
  /** Resolve quando terminar (ou ao cancelar), com a quantidade processada. */
  fim: Promise<number>;
  /** Ids cujo detalhamento lançou exceção; o lote seguiu para as peças seguintes. */
  falhas: readonly Id[];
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
  const falhas: Id[] = [];
  const fim = new Promise<number>((resolver) => {
    const passo = (): void => {
      const limite = agora() + FATIA_MS;
      while (!cancelado && i < ids.length && agora() < limite) {
        const id = ids[i++]!;
        try {
          gerarDetalhe(store, id, { lang, perfil: 'cor', marcasIguais: marcasIguaisDoElemento(store.project, id) });
        } catch {
          falhas.push(id);
        }
      }
      aoAndar(i, ids.length);
      notificarDetalhamento();
      if (cancelado || i >= ids.length) resolver(i);
      else agendar(passo);
    };
    agendar(passo);
  });
  return { cancelar: () => { cancelado = true; }, fim, falhas };
}
