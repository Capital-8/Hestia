/**
 * Resolução e canonicalização da pasta de saída padrão antes do `welcome` (`W71/F1.20-D1`).
 */

import type { RenderMaterialPreviewResultMsg, RenderPickResultMsg } from '@hestia/plugin-api';
import type { BackendRender, RelogioSessao } from './boot.ts';
import { normalizarCaminhoSaida } from './helpers.ts';
import { ErroSessaoRender, falhaDe, type RenderFailure } from './types.ts';

export interface PastaSaidaPreparada {
  dir: string;
  /** `true` quando a pasta pedida não pôde ser usada e o host caiu no padrão. */
  fallback: boolean;
}

export interface OpcoesSessaoRender {
  /** Backend injetado (testes/web); ausente = supervisor da view (F1.8). */
  backend?: BackendRender;
  viewId?: string;
  relogio?: RelogioSessao;
  perfil?: 'desktop' | 'web';
  timeoutPreparoMs?: number;
  /** Override do `deadlineMs` do pedido (default `PROTOCOLO §3.6`). */
  deadlineMs?: number;
  criarJobId?: (agora: number, sequencia: number) => string;
  /** Segmento `HESTIA_PREVIEW_SHM` criado pelo app; `null` = fallback `ws` (`DV-71`). */
  nomeShm?: string | null;
  /**
   * Pasta padrão das capturas no desktop (F1.20/D1). Só é consultada quando o rascunho não traz
   * `dir`; devolve um caminho absoluto já criado pelo host, ou `null` quando não há.
   */
  pastaSaidaPadrao?: () => Promise<string | null>;
  /**
   * W71: cria/canonicaliza a pasta de saída antes do `welcome` (e do still). Devolve a pasta
   * utilizável ou `null` quando o host não sabe; `fallback` pede o aviso traduzido na UI.
   */
  prepararPastaSaida?: (dir: string | null) => Promise<PastaSaidaPreparada | null>;
}

export function despacharRespostaRpcMaterial(
  mensagem: Record<string, unknown>,
  picksPendentes: Map<string, (res: RenderPickResultMsg | null) => void>,
  esferasPendentes: Map<string, (res: RenderMaterialPreviewResultMsg | null) => void>,
): boolean {
  if (mensagem.t === 'render.pick.result' && typeof mensagem.re === 'string') {
    const resolver = picksPendentes.get(mensagem.re);
    if (resolver) {
      picksPendentes.delete(mensagem.re);
      resolver(mensagem as unknown as RenderPickResultMsg);
    }
    return true;
  }
  if (mensagem.t === 'render.materialPreview.result' && typeof mensagem.re === 'string') {
    const resolver = esferasPendentes.get(mensagem.re);
    if (resolver) {
      esferasPendentes.delete(mensagem.re);
      resolver(mensagem as unknown as RenderMaterialPreviewResultMsg);
    }
    return true;
  }
  return false;
}

export function limparMapaRpcPendentes(
  picksPendentes: Map<string, (res: RenderPickResultMsg | null) => void>,
  esferasPendentes: Map<string, (res: RenderMaterialPreviewResultMsg | null) => void>,
): void {
  for (const r of picksPendentes.values()) r(null);
  picksPendentes.clear();
  for (const r of esferasPendentes.values()) r(null);
  esferasPendentes.clear();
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
