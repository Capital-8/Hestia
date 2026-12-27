import { describe, expect, it } from 'vitest';
import { buscarImagemExternaSegura } from '../../tools/hestia-mcp/src/fetchSeguro.ts';
import { TOOLS } from '../../tools/hestia-mcp/src/tools.ts';
import type { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import type { HostConnection } from '../../tools/hestia-mcp/src/host.ts';

const PNG_MIN = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe('fetchSeguro', () => {
  it('recusa URL local, DNS privado e redirecionamento para rede interna', async () => {
    const rLocal = await buscarImagemExternaSegura('http://127.0.0.1/x.png', {
      resolverDns: async () => ['127.0.0.1'],
    });
    expect(rLocal.ok).toBe(false);

    const rDnsPrivado = await buscarImagemExternaSegura('https://externo.example/x.png', {
      resolverDns: async () => ['10.20.30.40'],
    });
    expect(rDnsPrivado.ok).toBe(false);

    const rRedir = await buscarImagemExternaSegura('https://externo.example/redir.png', {
      resolverDns: async (host) => (host === 'externo.example' ? ['93.184.216.34'] : ['192.168.1.5']),
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { location: 'http://interno.example/foto.png' } }),
    });
    expect(rRedir.ok).toBe(false);
    if (!rRedir.ok) expect(rRedir.motivo).toContain('rede local');
  });

  it('aceita PNG publico valido e recusa MIME falso ou arquivo acima do limite', async () => {
    const ok = await buscarImagemExternaSegura('https://externo.example/ok.png', {
      resolverDns: async () => ['93.184.216.34'],
      fetchImpl: async () => new Response(PNG_MIN, { status: 200, headers: { 'content-type': 'image/png' } }),
    });
    expect(ok.ok).toBe(true);

    const falso = await buscarImagemExternaSegura('https://externo.example/falso.png', {
      resolverDns: async () => ['93.184.216.34'],
      fetchImpl: async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'image/png' } }),
    });
    expect(falso.ok).toBe(false);

    const grande = await buscarImagemExternaSegura('https://externo.example/grande.png', {
      maxBytes: 4,
      resolverDns: async () => ['93.184.216.34'],
      fetchImpl: async () => new Response(PNG_MIN, { status: 200, headers: { 'content-type': 'image/png' } }),
    });
    expect(grande.ok).toBe(false);
  });

  it('encerra por timeout quando o corpo trava apos os cabecalhos e fixa o IP validado', async () => {
    const fixados: Array<{ host: string; ip: string }> = [];
    const travado = await buscarImagemExternaSegura('https://externo.example/lento.png', {
      timeoutMs: 60,
      resolverDns: async () => ['93.184.216.34'],
      aoFixarIp: (host, ip) => fixados.push({ host, ip }),
      fetchImpl: async () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(PNG_MIN.slice(0, 4));
            // Nunca encerra o stream para simular corpo travado após os cabeçalhos.
          },
        });
        return new Response(body, { status: 200, headers: { 'content-type': 'image/png' } });
      },
    });
    expect(fixados).toEqual([{ host: 'externo.example', ip: '93.184.216.34' }]);
    expect(travado.ok).toBe(false);
    if (!travado.ok) expect(travado.motivo).toContain('tempo esgotado');
  });
});

describe('MCP action criador.comparar', () => {
  it('devolve imagem PNG e numeros estruturados sem imagemBase64 no JSON', async () => {
    const actionTool = TOOLS.find((t) => t.name === 'action')!;
    const conn = {
      sessionId: 's1',
      transport: {
        kind: 'mock',
        runAction: async () => ({
          rev: 2,
          commands: [],
          result: { familiaId: 'fam_1', vista: 'lado', medidas: [{ nome: 'altura', fichaMm: 800, modeloMm: 800, diferencaMm: 0, diferencaPct: 0 }], imagemBase64: 'iVBORw0KGgo=' },
        }),
      },
    } as unknown as HostConnection;
    const res = await actionTool.run({ bridge: {} as McpBridge, conn, args: { id: 'criador.comparar', params: { familiaId: 'fam_1', vista: 'lado' } } });
    expect(res.content).toHaveLength(2);
    expect(res.content[1]).toEqual({ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' });
    expect(res.content[0]!.type === 'text' ? res.content[0]!.text : '').not.toContain('imagemBase64');
  });
});
