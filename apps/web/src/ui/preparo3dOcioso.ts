/*
 * Preparo da vista 3D em segundo plano (ficha h-busca): enquanto a pessoa trabalha na planta, a malha 3D é montada em
 * tempo ocioso, depois de uma pausa nas edições. A primeira abertura da aba 3D deixa de pagar a montagem inteira; o
 * progresso aparece quando a aba abre no meio do preparo (`Progresso3D`). Só vale antes do primeiro uso do 3D.
 */

/** Acima deste total de elementos, evita pré-aquecer 3D/vistas em segundo plano logo na abertura (economia de RAM no desktop). */
export const LIMITE_ELEMENTOS_PREAQUECER_3D = 4000;
/** Limite para pré-montar a malha 3D inteira em segundo plano: acima disso a abertura progressiva da aba 3D entrega o 1º quadro bem mais rápido. */
export const LIMITE_ELEMENTOS_PREAQUECER_MALHA_3D = 1000;

/** Vale preparar a malha 3D? Ainda não viu o 3D, não está na aba 3D e o projeto tem o que montar (até o limite da malha). */
export function podePreaquecer3d(viu3d: boolean, vista: string, elementos: number): boolean {
  return !viu3d && vista !== '3d' && elementos > 0 && elementos <= LIMITE_ELEMENTOS_PREAQUECER_MALHA_3D;
}

export interface AgendaPreparo3d {
  /** (Re)agenda o preparo para depois da pausa + ocioso. Chamadas seguidas substituem a anterior. */
  pedir: () => void;
  /** Cancela o que estiver agendado (sem desfazer o que já começou). */
  cancelar: () => void;
}

/** Agenda ocioso padrão: `requestIdleCallback` com prazo, ou `setTimeout` como reserva. */
export function agendarOciosoPadrao(tarefa: () => void): () => void {
  const g = globalThis as {
    requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (n: number) => void;
  };
  if (typeof g.requestIdleCallback === 'function') {
    const id = g.requestIdleCallback(tarefa, { timeout: 2000 });
    return () => g.cancelIdleCallback?.(id);
  }
  const id = setTimeout(tarefa, 0);
  return () => clearTimeout(id);
}

export interface OpcoesAgendaPreparo3d {
  /** Confere na hora de executar (a pessoa pode ter aberto o 3D ou apagado o projeto). */
  pode: () => boolean;
  iniciar: () => void;
  /** Pausa nas edições antes de pedir o tempo ocioso (padrão 2500 ms). */
  atrasoMs?: number;
  /** Agendador ocioso injetável (teste); o padrão é `agendarOciosoPadrao`. */
  agendarOcioso?: (tarefa: () => void) => () => void;
  /** Trabalho vivo agora (prévia de ferramenta/gesto): adia o preparo e tenta de novo depois. */
  ocupado?: () => boolean;
  /** Espera (ms) entre tentativas enquanto `ocupado` (padrão 200 ms). */
  esperaOcupadoMs?: number;
}

/**
 * Debounce do preparo 3D: cada `pedir` cancela o anterior; após `atrasoMs` sem pedidos, entra na fila ociosa e só
 * executa se `pode()` ainda for verdadeiro. `cancelar` desfaz o timer e o pedido ocioso pendente.
 */
export function criarAgendaPreparo3d(opcoes: OpcoesAgendaPreparo3d): AgendaPreparo3d {
  const agendarOcioso = opcoes.agendarOcioso ?? agendarOciosoPadrao;
  const atrasoMs = opcoes.atrasoMs ?? 2500;
  const esperaOcupadoMs = opcoes.esperaOcupadoMs ?? 200;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelarOcioso: (() => void) | null = null;

  const limpar = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (cancelarOcioso !== null) {
      cancelarOcioso();
      cancelarOcioso = null;
    }
  };

  return {
    pedir: (): void => {
      limpar();
      if (!opcoes.pode()) return;
      const tentar = (): void => {
        if (!opcoes.pode()) return;
        if (opcoes.ocupado?.()) {
          timer = setTimeout(tentar, esperaOcupadoMs);
          return;
        }
        cancelarOcioso = agendarOcioso(() => {
          cancelarOcioso = null;
          if (!opcoes.pode()) return;
          if (opcoes.ocupado?.()) {
            tentar();
            return;
          }
          opcoes.iniciar();
        });
      };
      timer = setTimeout(() => {
        timer = null;
        tentar();
      }, atrasoMs);
    },
    cancelar: limpar,
  };
}
