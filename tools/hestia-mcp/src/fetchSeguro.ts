/**
 * Busca segura de imagem externa pelo bridge MCP:
 * - valida URL pública (`http:`/`https:`), bloqueia hosts/IPs locais e internos;
 * - resolve DNS e recusa se QUALQUER endereço devolvido for privado/local;
 * - **fixa o IP validado** na conexão (`node:http`/`node:https` com `lookup` fixo + SNI `servername`),
 *   impedindo troca de DNS entre conferência e download;
 * - segue redirecionamentos manualmente, revalidando URL + DNS + fixando IP a cada salto;
 * - prazo total cobrindo conexão, cabeçalhos **e leitura completa do corpo**;
 * - valida tipo (MIME + assinatura mágica PNG/JPEG/WebP) e tamanho máximo.
 */

import { lookup as dnsLookup } from 'node:dns/promises';
import * as http from 'node:http';
import * as https from 'node:https';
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
  /** Callback de observação/teste para confirmar qual IP foi fixado em cada salto. */
  readonly aoFixarIp?: (hostname: string, ip: string) => void;
}

export type ResultadoFetchImagem =
  | { readonly ok: true; readonly mime: MimeImagemValido; readonly bytes: Uint8Array; readonly urlFinal: string }
  | { readonly ok: false; readonly motivo: string };

interface DestinoValidado {
  readonly ok: true;
  readonly url: string;
  readonly hostname: string;
  readonly ipFixado: string;
  readonly familia: 4 | 6;
}

const dnsPadrao: ResolverDnsFn = async (hostname) => {
  const registros = await dnsLookup(hostname, { all: true, verbatim: true });
  return registros.map((r) => r.address);
};

async function validarDestinoCompleto(
  rawUrl: string,
  resolverDns: ResolverDnsFn,
): Promise<DestinoValidado | { readonly ok: false; readonly motivo: string }> {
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
  const ipFixado = enderecos[0]!;
  return {
    ok: true,
    url: validacao.url,
    hostname: validacao.hostname,
    ipFixado,
    familia: ipFixado.includes(':') ? 6 : 4,
  };
}

/** Lê o corpo respeitando limite de bytes e `signal` de prazo total. */
async function lerCorpoLimitado(
  resposta: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ readonly bytes: Uint8Array } | { readonly erro: string }> {
  const lenHeader = resposta.headers.get('content-length');
  if (lenHeader) {
    const n = Number(lenHeader);
    if (Number.isFinite(n) && n > maxBytes) {
      return { erro: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` };
    }
  }
  if (!resposta.body) {
    if (signal.aborted) return { erro: 'tempo esgotado ao baixar imagem externa' };
    const buf = new Uint8Array(await resposta.arrayBuffer());
    return buf.length <= maxBytes
      ? { bytes: buf }
      : { erro: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` };
  }
  const reader = resposta.body.getReader();
  const aoAbortar = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', aoAbortar, { once: true });
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      if (signal.aborted) return { erro: 'tempo esgotado ao baixar imagem externa' };
      const { value, done } = await reader.read();
      if (signal.aborted) return { erro: 'tempo esgotado ao baixar imagem externa' };
      if (done) break;
      if (!value) continue;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { erro: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` };
      }
      partes.push(value);
    }
  } catch {
    if (signal.aborted) return { erro: 'tempo esgotado ao baixar imagem externa' };
    return { erro: 'falha ao ler o corpo da imagem externa' };
  } finally {
    signal.removeEventListener('abort', aoAbortar);
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) {
    out.set(parte, pos);
    pos += parte.length;
  }
  return { bytes: out };
}

interface RespostaNativa {
  readonly status: number;
  readonly location?: string;
  readonly contentType?: string;
  readonly bytes: Uint8Array;
}

/** Requisição HTTP/HTTPS fixando o IP já validado (zero segunda consulta DNS) e com prazo total. */
function baixarComIpFixado(
  destino: DestinoValidado,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ readonly ok: true; readonly res: RespostaNativa } | { readonly ok: false; readonly motivo: string }> {
  return new Promise((resolve) => {
    const parsed = new URL(destino.url);
    const ehHttps = parsed.protocol === 'https:';
    const modulo = ehHttps ? https : http;
    let finalizado = false;
    const concluir = (v: { readonly ok: true; readonly res: RespostaNativa } | { readonly ok: false; readonly motivo: string }): void => {
      if (finalizado) return;
      finalizado = true;
      signal.removeEventListener('abort', aoAbortar);
      resolve(v);
    };
    const lookupFixo = (
      _host: string,
      opts: { all?: boolean },
      cb: (err: Error | null, addr: string | { address: string; family: number }[], family?: number) => void,
    ): void => {
      if (opts?.all) cb(null, [{ address: destino.ipFixado, family: destino.familia }]);
      else cb(null, destino.ipFixado, destino.familia);
    };
    const req = modulo.request(
      parsed,
      {
        method: 'GET',
        headers: { accept: 'image/png,image/jpeg,image/webp', host: parsed.host },
        lookup: lookupFixo as unknown as typeof import('node:dns').lookup,
        ...(ehHttps ? { servername: destino.hostname } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === 'string' ? res.headers.location : undefined;
        const contentType = typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : undefined;
        if (status >= 300 && status < 400) {
          res.resume();
          concluir({
            ok: true,
            res: { status, ...(location ? { location } : {}), ...(contentType ? { contentType } : {}), bytes: new Uint8Array(0) },
          });
          return;
        }
        const lenRaw = res.headers['content-length'];
        if (lenRaw && Number.isFinite(Number(lenRaw)) && Number(lenRaw) > maxBytes) {
          res.destroy();
          concluir({ ok: false, motivo: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            res.destroy();
            concluir({ ok: false, motivo: `imagem acima do limite de ${Math.round(maxBytes / 1_000_000)} MB` });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          concluir({
            ok: true,
            res: {
              status,
              ...(location ? { location } : {}),
              ...(contentType ? { contentType } : {}),
              bytes: new Uint8Array(Buffer.concat(chunks)),
            },
          });
        });
        res.on('error', () => {
          concluir({
            ok: false,
            motivo: signal.aborted ? 'tempo esgotado ao baixar imagem externa' : 'falha ao ler o corpo da imagem externa',
          });
        });
      },
    );
    const aoAbortar = (): void => {
      req.destroy(new Error('timeout'));
      concluir({ ok: false, motivo: 'tempo esgotado ao baixar imagem externa' });
    };
    if (signal.aborted) {
      aoAbortar();
      return;
    }
    signal.addEventListener('abort', aoAbortar, { once: true });
    req.on('error', () => {
      concluir({
        ok: false,
        motivo: signal.aborted ? 'tempo esgotado ao baixar imagem externa' : 'falha ao baixar a imagem externa',
      });
    });
    req.end();
  });
}

export async function buscarImagemExternaSegura(
  urlInicial: string,
  opcoes: OpcoesFetchSeguro = {},
): Promise<ResultadoFetchImagem> {
  const resolverDns = opcoes.resolverDns ?? dnsPadrao;
  const maxRedir = opcoes.maxRedirecionamentos ?? 5;
  const maxBytes = opcoes.maxBytes ?? MAX_IMAGEM_EXTERNA_BYTES;
  const timeoutMs = opcoes.timeoutMs ?? 10_000;

  let atual = urlInicial;
  for (let salto = 0; salto <= maxRedir; salto++) {
    const destino = await validarDestinoCompleto(atual, resolverDns);
    if (!destino.ok) return destino;
    opcoes.aoFixarIp?.(destino.hostname, destino.ipFixado);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status = 0;
    let location: string | undefined;
    let contentType: string | undefined;
    let bytes: Uint8Array;
    try {
      if (opcoes.fetchImpl) {
        const resposta = await opcoes.fetchImpl(destino.url, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { accept: 'image/png,image/jpeg,image/webp' },
        });
        status = resposta.status;
        location = resposta.headers.get('location') ?? undefined;
        contentType = resposta.headers.get('content-type') ?? undefined;
        if (status >= 300 && status < 400) {
          bytes = new Uint8Array(0);
        } else if (!resposta.ok) {
          return { ok: false, motivo: `o servidor devolveu HTTP ${status}` };
        } else {
          const lido = await lerCorpoLimitado(resposta, maxBytes, controller.signal);
          if ('erro' in lido) return { ok: false, motivo: lido.erro };
          bytes = lido.bytes;
        }
      } else {
        const nativo = await baixarComIpFixado(destino, maxBytes, controller.signal);
        if (!nativo.ok) return nativo;
        status = nativo.res.status;
        location = nativo.res.location;
        contentType = nativo.res.contentType;
        bytes = nativo.res.bytes;
      }
    } catch {
      return {
        ok: false,
        motivo: controller.signal.aborted ? 'tempo esgotado ao baixar imagem externa' : 'falha ao baixar a imagem externa',
      };
    } finally {
      clearTimeout(timer);
    }

    if (status >= 300 && status < 400) {
      if (!location) return { ok: false, motivo: 'redirecionamento sem destino' };
      if (salto >= maxRedir) return { ok: false, motivo: 'muitos redirecionamentos' };
      try {
        atual = new URL(location, destino.url).toString();
      } catch {
        return { ok: false, motivo: 'endereço de redirecionamento inválido' };
      }
      continue;
    }

    if (status < 200 || status >= 300) {
      return { ok: false, motivo: `o servidor devolveu HTTP ${status}` };
    }

    const validada = validarAssinaturaImagem(bytes, contentType, maxBytes);
    if (!validada.ok) return validada;

    return { ok: true, mime: validada.mime, bytes, urlFinal: destino.url };
  }
  return { ok: false, motivo: 'muitos redirecionamentos' };
}
