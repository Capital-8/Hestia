/**
 * Busca segura de imagem externa pelo bridge MCP:
 * - valida URL pública (`http:`/`https:`), bloqueia hosts/IPs locais e internos;
 * - resolve DNS e recusa se QUALQUER endereço devolvido for privado/local;
 * - segue redirecionamentos manualmente, revalidando URL + DNS a cada salto;
 * - valida tipo (MIME + assinatura mágica PNG/JPEG/WebP) e tamanho máximo.
 */

import { lookup as dnsLookup } from 'node:dns/promises';
import {
  MAX_IMAGEM_EXTERNA_BYTES,
  ehIpPrivadoOuLocal,
  validarAssinaturaImagem,
  validarUrlExternaSegura,
  type MimeImagemValido,
} from '../../../packages/action-api/src/chatCore/segurancaUrl.ts';

export type ResolverDnsFn = (hostname: string) => Promise<readonly string[]>;

export interface OpcoesFetchSeguro {
  readonly fetchImpl?: typeof globalThis.fetch;
  readonly resolverDns?: ResolverDnsFn;
  readonly maxRedirecionamentos?: number;
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
}

export type ResultadoFetchImagem =
  | { readonly ok: true; readonly mime: MimeImagemValido; readonly bytes: Uint8Array; readonly urlFinal: string }
  | { readonly ok: false; readonly motivo: string };

const dnsPadrao: ResolverDnsFn = async (hostname) => {
  const registros = await dnsLookup(hostname, { all: true, verbatim: true });
  return registros.map((r) => r.address);
};

async function validarDestinoCompleto(rawUrl: string, resolverDns: ResolverDnsFn): Promise<{ readonly ok: true; readonly url: string } | { readonly ok: false; readonly motivo: string }> {
  const validacao = validarUrlExternaSegura(rawUrl);
  if (!validacao.ok) return validacao;
  let enderecos: readonly string[];
  try {
    enderecos = await resolverDns(validacao.hostname);
  } catch {
    return { ok: false, motivo: 'não foi possível resolver o endereço' };
  }
  if (enderecos.length === 0) return { ok: false, motivo: 'endereço sem resposta DNS' };
  for (const ip of enderecos) {
    if (ehIpPrivadoOuLocal(ip)) {
      return { ok: false, motivo: 'o endereço resolve para rede local ou interna e foi recusado' };
    }
  }
  return { ok: true, url: validacao.url };
}

async function lerCorpoLimitado(resposta: Response, maxBytes: number): Promise<Uint8Array | null> {
  const lenHeader = resposta.headers.get('content-length');
  if (lenHeader) {
    const n = Number(lenHeader);
    if (Number.isFinite(n) && n > maxBytes) return null;
  }
  if (!resposta.body) {
    const buf = new Uint8Array(await resposta.arrayBuffer());
    return buf.length <= maxBytes ? buf : null;
  }
  const reader = resposta.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      partes.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) {
    out.set(parte, pos);
    pos += parte.length;
  }
  return out;
}

export async function buscarImagemExternaSegura(
  urlInicial: string,
  opcoes: OpcoesFetchSeguro = {},
): Promise<ResultadoFetchImagem> {
  const fetchImpl = opcoes.fetchImpl ?? globalThis.fetch;
  const resolverDns = opcoes.resolverDns ?? dnsPadrao;
  const maxRedir = opcoes.maxRedirecionamentos ?? 5;
  const maxBytes = opcoes.maxBytes ?? MAX_IMAGEM_EXTERNA_BYTES;
  const timeoutMs = opcoes.timeoutMs ?? 10_000;

  let atual = urlInicial;
  for (let salto = 0; salto <= maxRedir; salto++) {
    const destino = await validarDestinoCompleto(atual, resolverDns);
    if (!destino.ok) return destino;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resposta: Response;
    try {
      resposta = await fetchImpl(destino.url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { accept: 'image/png,image/jpeg,image/webp' },
      });
    } catch {
      return { ok: false, motivo: 'falha ao baixar a imagem externa' };
    } finally {
      clearTimeout(timer);
    }

    if (resposta.status >= 300 && resposta.status < 400) {
      const location = resposta.headers.get('location');
      if (!location) return { ok: false, motivo: 'redirecionamento sem destino' };
      if (salto >= maxRedir) return { ok: false, motivo: 'muitos redirecionamentos' };
      try {
        atual = new URL(location, destino.url).toString();
      } catch {
        return { ok: false, motivo: 'endereço de redirecionamento inválido' };
      }
      continue;
    }

    if (!resposta.ok) {
      return { ok: false, motivo: `o servidor devolveu HTTP ${resposta.status}` };
    }

    const bytes = await lerCorpoLimitado(resposta, maxBytes);
    if (!bytes) return { ok: false, motivo: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` };

    const validada = validarAssinaturaImagem(bytes, resposta.headers.get('content-type') ?? undefined, maxBytes);
    if (!validada.ok) return validada;

    return { ok: true, mime: validada.mime, bytes, urlFinal: destino.url };
  }
  return { ok: false, motivo: 'muitos redirecionamentos' };
}
