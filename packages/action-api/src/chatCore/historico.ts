/**
 * Economia de tokens no laço de ferramentas: cada rodada reenvia a conversa inteira, então resultados grandes de
 * rodadas passadas (listas de elementos, esquemas) são encurtados. As duas rodadas mais recentes ficam inteiras.
 */

import type { WireMessage } from './wire.ts';

/** Rodadas de ferramentas mantidas inteiras. */
const RODADAS_INTEIRAS = 2;
/** Teto de um resultado antigo (caracteres). */
export const TETO_RESULTADO_ANTIGO = 500;
const AVISO = '… [resultado antigo encurtado; consulte de novo só se precisar]';

export function encurtarResultadosAntigos(mensagens: readonly WireMessage[]): readonly WireMessage[] {
  let rodadas = 0;
  let corte = 0;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i]!;
    if (m.role === 'assistant' && 'tool_calls' in m && m.tool_calls && ++rodadas === RODADAS_INTEIRAS) {
      corte = i;
      break;
    }
  }
  return mensagens.map((m, i) =>
    i < corte && m.role === 'tool' && typeof m.content === 'string' && m.content.length > TETO_RESULTADO_ANTIGO
      ? { ...m, content: m.content.slice(0, TETO_RESULTADO_ANTIGO - AVISO.length) + AVISO }
      : m,
  );
}
