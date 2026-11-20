import { describe, expect, it, vi } from 'vitest';
import { pedirQuadro, provaDoQuadro, urlDoQuadro } from './quadroRenderer.ts';

const TOKEN = 'a'.repeat(64);
const base = { host: '127.0.0.1', port: 47800, token: TOKEN, largura: 960, altura: 540, azimute: 135, elevacao: 50 };

describe('quadro do renderizador externo', () => {
  it('a prova é o HMAC-SHA256 do token sobre "hestia-render|<ms>" (valor feito fora do código testado)', async () => {
    expect(await provaDoQuadro(TOKEN, 1_700_000_000_000, globalThis.crypto.subtle)).toBe(
      '1700000000000.44e7d555788c8766597d6272e8f8905438661d90437a5b931ceb09c3295915f1',
    );
  });

  it('a URL leva só loopback, tamanho e sol', () => {
    expect(urlDoQuadro(base)).toBe('http://127.0.0.1:47800/render.png?width=960&height=540&az=135&el=50');
  });

  it('sem token não faz pedido algum', async () => {
    const fetchFn = vi.fn();
    expect(await pedirQuadro({ ...base, token: undefined }, { fetchFn })).toEqual({ ok: false, motivo: 'sem_token' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('200 devolve a imagem e as medidas; o cabeçalho de prova vai junto', async () => {
    const fetchFn = vi.fn(async () => new Response(new Blob(['png']), { status: 200, headers: { 'x-hestia-render-ms': '42', 'x-hestia-triangles': '24' } }));
    const r = await pedirQuadro(base, { fetchFn: fetchFn as unknown as typeof fetch, agora: () => 1_700_000_000_000 });
    expect(r).toMatchObject({ ok: true, ms: 42, triangulos: 24 });
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Hestia-Proof']).toMatch(/^1700000000000\.[0-9a-f]{64}$/);
  });

  it.each([
    [401, 'auth'],
    [409, 'cena'],
    [504, 'tempo'],
    [500, 'outro'],
  ] as const)('HTTP %i vira o motivo %s', async (status, motivo) => {
    const fetchFn = vi.fn(async () => new Response('x', { status }));
    expect(await pedirQuadro(base, { fetchFn: fetchFn as unknown as typeof fetch })).toMatchObject({ ok: false, motivo });
  });

  it('falha de rede vira "rede"', async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await pedirQuadro(base, { fetchFn: fetchFn as unknown as typeof fetch })).toMatchObject({ ok: false, motivo: 'rede' });
  });
});
