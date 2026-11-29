/**
 * Resolução e canonicalização da pasta de saída padrão antes do `welcome` (`W71/F1.20-D1`).
 */

import { normalizarCaminhoSaida } from './helpers.ts';
import { ErroSessaoRender, falhaDe, type RenderFailure } from './types.ts';

export interface PastaSaidaPreparada {
  dir: string;
  /** `true` quando a pasta pedida não pôde ser usada e o host caiu no padrão. */
  fallback: boolean;
}

export async function resolverPastaPadraoCaptura(opts: {
  perfil: 'desktop' | 'web';
  captureDraft: { dir?: string };
  prepararPastaSaida?: ((dir: string | null) => Promise<PastaSaidaPreparada | null>) | null;
  resolverPastaPadrao?: (() => Promise<string | null>) | null;
}): Promise<RenderFailure | null> {
  if (opts.perfil !== 'desktop') return null;
  if (opts.prepararPastaSaida) {
    try {
      const preparada = await opts.prepararPastaSaida(opts.captureDraft.dir ?? null);
      const normalizado = preparada ? normalizarCaminhoSaida(preparada.dir) : null;
      if (normalizado) {
        opts.captureDraft.dir = normalizado;
        if (preparada?.fallback) {
          return falhaDe(
            new ErroSessaoRender('bad_output', `a pasta de saída pedida não pôde ser usada; usando ${normalizado}`, false, {
              fallback: true,
              dir: normalizado,
            }),
            'job',
          );
        }
        return null;
      }
    } catch {
      // Host indisponível: o caminho antigo (`pastaSaidaPadrao`) ainda pode resolver.
    }
  }
  if (opts.captureDraft.dir || !opts.resolverPastaPadrao) return null;
  try {
    const padrao = await opts.resolverPastaPadrao();
    const normalizado = padrao ? normalizarCaminhoSaida(padrao) : null;
    if (normalizado) opts.captureDraft.dir = normalizado;
  } catch {
    // Sem pasta padrão a captura avisa (`rejeitarCaptura`); a prévia não depende dela.
  }
  return null;
}
