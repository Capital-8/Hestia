/**
 * Montagem dos ouvintes de ponteiro/teclado da câmera Render (W28-C3b).
 *
 * Extraído de `input.ts` para o dono do roteamento caber no limite de linhas. Nada aqui decide
 * gestos: os dublês de teste passam `AlvoCamera`/`JanelaCamera` e o dono recebe os eventos já
 * tipados. O teclado é registrado em **captura** (`true`) para o editor não ver `W` (`T-V1-037`).
 */

import type {
  AlvoCamera,
  EventoClique,
  EventoPonteiro,
  EventoRoda,
  EventoTecla,
  JanelaCamera,
} from './eventos.ts';

export interface OuvinteCamera {
  alvo: AlvoCamera | JanelaCamera;
  tipo: string;
  fn: (evento: never) => void;
  opcoes?: unknown;
}

/** O que a montagem chama no dono da entrada (o `EntradaCamera` satisfaz sem adaptador). */
export interface DonoMontagem {
  aoPonteiroDown(evento: EventoPonteiro): void;
  aoPonteiroMove(evento: EventoPonteiro): void;
  aoPonteiroUp(evento?: EventoPonteiro): void;
  aoRoda(evento: EventoRoda): void;
  aoDuploClique(evento: EventoClique): boolean;
  aoKeyDown(evento: EventoTecla): boolean;
  aoKeyUp(evento: EventoTecla): void;
  definirFoco(focado: boolean): void;
  soltarTudo(): void;
}

/** Registra ponteiro, roda, duplo clique e teclado (captura na `window`). */
export function montarOuvintes(alvo: AlvoCamera, janela: JanelaCamera, dono: DonoMontagem): OuvinteCamera[] {
  const ouvintes: OuvinteCamera[] = [];
  const escutar = (destino: AlvoCamera | JanelaCamera, tipo: string, fn: (evento: never) => void, opcoes?: unknown): void => {
    (destino as AlvoCamera).addEventListener(tipo, fn, opcoes);
    ouvintes.push({ alvo: destino, tipo, fn, opcoes });
  };
  escutar(alvo, 'pointerdown', (e) => dono.aoPonteiroDown(e as EventoPonteiro));
  escutar(alvo, 'pointermove', (e) => dono.aoPonteiroMove(e as EventoPonteiro));
  escutar(alvo, 'pointerup', (e) => dono.aoPonteiroUp(e as EventoPonteiro));
  escutar(alvo, 'pointercancel', () => dono.aoPonteiroUp());
  escutar(alvo, 'wheel', (e) => dono.aoRoda(e as EventoRoda), { passive: false });
  escutar(alvo, 'dblclick', (e) => dono.aoDuploClique(e as EventoClique));
  escutar(alvo, 'focus', () => dono.definirFoco(true));
  escutar(alvo, 'blur', () => dono.definirFoco(false));
  escutar(janela, 'keydown', (e) => dono.aoKeyDown(e as EventoTecla), true);
  escutar(janela, 'keyup', (e) => dono.aoKeyUp(e as EventoTecla), true);
  escutar(janela, 'blur', () => dono.soltarTudo());
  return ouvintes;
}

/** Remove todos os ouvintes registrados (desmontagem da view). */
export function removerOuvintes(ouvintes: readonly OuvinteCamera[]): void {
  for (const ouvinte of ouvintes) {
    ouvinte.alvo.removeEventListener?.(ouvinte.tipo, ouvinte.fn, ouvinte.opcoes);
  }
}
