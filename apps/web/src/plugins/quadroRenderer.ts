/**
 * Pedido de um quadro ao renderizador externo (`GET /render.png`, mesma porta do WebSocket, só em loopback).
 * O protocolo de plugins não aceita imagem, então o quadro vem por esta rota HTTP separada, com prova de posse do token
 * (`X-Hestia-Proof: <ms>.<hex>`, `hex = HMAC-SHA256(token, "hestia-render|<ms>")`, válida por 60 s). O token nunca trafega.
 */

export interface PedidoQuadro {
  host: string;
  port: number;
  token: string | undefined;
  largura: number;
  altura: number;
  /** Graus, do norte para o leste. */
  azimute: number;
  /** Graus, do horizonte para cima. */
  elevacao: number;
}

export type MotivoQuadro = 'sem_token' | 'sem_cripto' | 'rede' | 'auth' | 'cena' | 'tempo' | 'outro';

export type ResultadoQuadro =
  | { ok: true; imagem: Blob; ms: number; triangulos: number }
  | { ok: false; motivo: MotivoQuadro; detalhe?: string };

export interface DepsQuadro {
  fetchFn?: typeof fetch;
  subtle?: SubtleCrypto | undefined;
  agora?: () => number;
}

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Valor do cabeçalho `X-Hestia-Proof`. */
export async function provaDoQuadro(token: string, ts: number, subtle: SubtleCrypto): Promise<string> {
  const enc = new TextEncoder();
  const chave = await subtle.importKey('raw', enc.encode(token.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await subtle.sign('HMAC', chave, enc.encode(`hestia-render|${ts}`));
  return `${ts}.${hex(mac)}`;
}

export function urlDoQuadro(p: Pick<PedidoQuadro, 'host' | 'port' | 'largura' | 'altura' | 'azimute' | 'elevacao'>): string {
  const q = new URLSearchParams({ width: String(Math.round(p.largura)), height: String(Math.round(p.altura)), az: String(p.azimute), el: String(p.elevacao) });
  return `http://${p.host}:${p.port}/render.png?${q.toString()}`;
}

export async function pedirQuadro(p: PedidoQuadro, deps: DepsQuadro = {}): Promise<ResultadoQuadro> {
  if (!p.token) return { ok: false, motivo: 'sem_token' };
  const subtle = deps.subtle ?? globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, motivo: 'sem_cripto' };
  const f = deps.fetchFn ?? fetch;
  try {
    const prova = await provaDoQuadro(p.token, (deps.agora ?? Date.now)(), subtle);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 125_000);
    let r: Response;
    try {
      r = await f(urlDoQuadro(p), { headers: { 'X-Hestia-Proof': prova }, signal: ctl.signal, cache: 'no-store' });
    } finally {
      clearTimeout(timer);
    }
    if (r.status === 200) {
      return { ok: true, imagem: await r.blob(), ms: Number(r.headers.get('x-hestia-render-ms') ?? 0), triangulos: Number(r.headers.get('x-hestia-triangles') ?? 0) };
    }
    if (r.status === 401) return { ok: false, motivo: 'auth' };
    if (r.status === 409) return { ok: false, motivo: 'cena' };
    if (r.status === 504) return { ok: false, motivo: 'tempo' };
    return { ok: false, motivo: 'outro', detalhe: `HTTP ${r.status}` };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return { ok: false, motivo: 'tempo' };
    return { ok: false, motivo: 'rede', detalhe: e instanceof Error ? e.message : String(e) };
  }
}
