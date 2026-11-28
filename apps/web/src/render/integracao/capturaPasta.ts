/**
 * W71: preparo da pasta de saída antes do still, fora da classe da view (limite de linhas).
 *
 * O host cria/canonicaliza a pasta pedida; se ela não puder ser usada — ou estiver fora das
 * raízes negociadas no `welcome` — a captura usa a pasta atual da sessão (que existe) e a UI
 * avisa. Nada aqui fala com o backend: devolve o diretório e o aviso traduzido.
 */

import type { PastaSaidaPreparada } from '../session/storeBase.ts';
import type { RenderCaptureDraft, RenderSessionState } from '../session/types.ts';
import { avisoPastaDeFallback } from './sessaoViewTipos.ts';

/** O mínimo da sessão usado para decidir/usar a pasta. */
export interface SessaoDeCaptura {
  estado(): RenderSessionState;
  pastaDeCaptura(): string | null;
  pastaDeCapturaPermitida(dir: string): boolean;
  iniciarStill(patch?: Partial<RenderCaptureDraft>): string | null;
}

export interface ContextoCaptura {
  perfil: 'desktop' | 'web';
  prepararPastaSaida(dir: string | null): Promise<PastaSaidaPreparada | null>;
  store: SessaoDeCaptura;
  /** A view continua aberta com a mesma sessão? */
  aberto(): boolean;
  avisar(aviso: string | null): void;
  rascunho: Partial<RenderCaptureDraft>;
  formats: RenderCaptureDraft['formats'];
}

/**
 * Resolve a pasta (host primeiro), avisa em fallback e só então pede o still. Devolve `false`
 * quando a view fechou durante a preparação (nada é enviado).
 */
export async function capturarComPasta(ctx: ContextoCaptura): Promise<boolean> {
  const { store } = ctx;
  let dir = ctx.rascunho.dir ?? store.pastaDeCaptura() ?? null;
  let aviso: string | null = null;
  if (ctx.perfil === 'desktop') {
    let preparada: PastaSaidaPreparada | null = null;
    try {
      preparada = await ctx.prepararPastaSaida(dir);
    } catch {
      preparada = null;
    }
    if (preparada) {
      if (store.pastaDeCapturaPermitida(preparada.dir)) {
        dir = preparada.dir;
        if (preparada.fallback) aviso = avisoPastaDeFallback(preparada.dir);
      } else {
        // Pasta nova fora da allowlist do `welcome` (ou fallback): usa a raiz atual, que existe.
        dir = store.pastaDeCaptura();
        aviso = avisoPastaDeFallback(dir ?? preparada.dir);
      }
    }
  }
  if (!ctx.aberto()) return false;
  ctx.avisar(aviso);
  store.iniciarStill({ ...ctx.rascunho, ...(dir ? { dir } : {}), formats: ctx.formats });
  return true;
}
