import { describe, expect, it, vi } from 'vitest';
import {
  WEBVIEW_CSP, WEBVIEW_PROTOCOL, WEBVIEW_SANDBOX,
  WebviewError, buildWebviewDocument, createWebviewBridge, getWebviewHostProvider, setWebviewHostProvider,
  type WebviewBridgeOptions, type WebviewOutboundMessage, type WebviewRpcFailure,
} from './webviewBridge.ts';

const enc = new TextEncoder();
const file = (text: string): Uint8Array => enc.encode(text);

const files = (): Record<string, Uint8Array> => ({
  'painel.html': file('<!doctype html><html><head><link rel="stylesheet" href="assets/painel.css"></head><body><h1>Oi</h1><img src="assets/logo.png"><script src="assets/app.js"></script></body></html>'),
  'assets/painel.css': file('body { color: #222; }'),
  'assets/app.js': file('window.HestiaWebview.call("model.read").then(function (p) { window.p = p; });'),
  'assets/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
});

const grants = (...caps: string[]) => {
  const set = new Set(caps);
  return { set, isGranted: (cap: string) => set.has(cap) };
};
const ALL = ['ui.panels', 'ui.webview', 'model.read', 'model.write', 'jobs.run', 'events.model'];

function make(over: Partial<WebviewBridgeOptions> = {}) {
  const g = grants(...ALL);
  const methods: NonNullable<WebviewBridgeOptions['methods']> = {
    'model.read': vi.fn((_p, ctx) => ({ ok: true, pluginId: ctx.pluginId, panelId: ctx.panelId, method: ctx.method })),
    'model.apply': vi.fn((p) => ({ applied: p.commands.length, label: p.label })),
    'jobs.run': vi.fn((p) => ({ job: p ?? null })),
    'plugin.call': vi.fn((p) => ({ called: p.handler, args: p.args })),
  };
  const bridge = createWebviewBridge({
    pluginId: 'dev.exemplo.painel', panelId: 'dev.exemplo.painel:painel', entry: 'painel.html', files: files(),
    methods, isGranted: g.isGranted, nonce: 'test_nonce_123', ...over,
  });
  return { bridge, methods, g };
}

const ready = () => ({ type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: 'test_nonce_123' });
const rpc = (id: string, method: string, params?: unknown) => ({
  type: 'rpc.request', nonce: 'test_nonce_123', id, method, ...(params !== undefined ? { params } : {}),
});
const failOf = (m: WebviewOutboundMessage | null): WebviewRpcFailure => {
  expect(m?.type).toBe('rpc.response');
  const r = m as WebviewOutboundMessage;
  if (r.type !== 'rpc.response' || r.ok) throw new Error('esperava rpc.response de erro');
  return r;
};

describe('documento webview do pacote', () => {
  it('injeta CSP restritiva e bootstrap com nonce antes do conteúdo e inlina assets relativos', () => {
    const html = buildWebviewDocument({ files: files(), entry: 'painel.html', nonce: 'abc123' });
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${WEBVIEW_CSP}">`);
    expect(html).toContain('window.HestiaWebview=api');
    expect(html).toContain('"abc123"');
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('window.HestiaWebview'));
    expect(html.indexOf('window.HestiaWebview')).toBeLessThan(html.indexOf('<h1>Oi</h1>'));
    expect(html).toContain('<style>body { color: #222; }</style>');
    expect(html).toContain('<script>window.HestiaWebview.call("model.read")');
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+stylesheet/i);
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).toContain('connect-src');
    expect(WEBVIEW_SANDBOX).toBe('allow-scripts');
  });

  it('a CSP vem antes de qualquer conteúdo do pacote, mesmo com `<head>` falso em comentário, título ou atributo', () => {
    const falsos = [
      '<!-- <head> --><html><head></head><body><p id="x">corpo</p></body></html>',
      '<!doctype html><title><head></title><html><head></head><body><p id="x">corpo</p></body></html>',
      '\uFEFF  <!DOCTYPE html>\n<div data-x="<head>"></div><p id="x">corpo</p>',
      '<p id="x">sem cabeçalho nenhum</p>',
    ];
    for (const conteudo of falsos) {
      const html = buildWebviewDocument({ files: { 'p.html': file(conteudo) }, entry: 'p.html', nonce: 'n1' });
      const csp = html.indexOf('Content-Security-Policy');
      expect(csp).toBeGreaterThan(-1);
      expect(csp).toBeLessThan(html.indexOf('id="x"'));
      const falsoHead = html.indexOf('<head>');
      if (falsoHead !== -1) expect(csp).toBeLessThan(falsoHead);
      expect(html.indexOf('window.HestiaWebview')).toBeGreaterThan(csp);
    }
  });

  it('reescreve caminho relativo em subpasta e escapa fechamento de script/style inline', () => {
    const f: Record<string, Uint8Array> = {
      'ui/painel.html': file('<html><head></head><body><script src="app.js"></script><link rel="stylesheet" href="s.css"></body></html>'),
      'ui/app.js': file('var s = "</script><img src=x onerror=alert(1)>";'),
      'ui/s.css': file('/* </style> */ body{}'),
    };
    const html = buildWebviewDocument({ files: f, entry: 'ui/painel.html', nonce: 'n1' });
    expect(html).toContain('var s = "<\\/script><img src=x onerror=alert(1)>";');
    expect(html).toContain('/* <\\/style> */ body{}');
  });

  it('recusa entry inválido, ausente, arquivo grande demais e assets acima dos limites', () => {
    for (const entry of ['../x.html', '/x.html', 'https://x/y.html', 'x.js']) {
      expect(() => buildWebviewDocument({ files: files(), entry, nonce: 'n1' })).toThrowError(WebviewError);
    }
    expect(() => buildWebviewDocument({ files: {}, entry: 'painel.html', nonce: 'n1' })).toThrowError(WebviewError);
    expect(() => buildWebviewDocument({ files: files(), entry: 'painel.html', nonce: 'n1', limits: { htmlBytes: 10 } })).toThrowError(WebviewError);
    expect(() => buildWebviewDocument({ files: files(), entry: 'painel.html', nonce: 'n1', limits: { assetBytes: 5 } })).toThrowError(WebviewError);
    expect(() => createWebviewBridge({
      pluginId: 'p', panelId: 'p:q', entry: 'painel.html', files: files(), isGranted: () => true, nonce: 'bad nonce',
    })).toThrowError(WebviewError);
  });

  it('ignora referências externas/data e assets ausentes (CSP bloqueia o que sobrar)', () => {
    const f: Record<string, Uint8Array> = {
      'painel.html': file('<html><body><script src="https://evil/x.js"></script><script src="some.js"></script><img src="http://evil/x.png"></body></html>'),
    };
    const html = buildWebviewDocument({ files: f, entry: 'painel.html', nonce: 'n1' });
    expect(html).toContain('src="https://evil/x.js"');
    expect(html).toContain('src="http://evil/x.png"');
  });
});

describe('ciclo de vida do Blob URL', () => {
  it('cria, revoga no dispose e recusa uso depois de descartado', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      const { bridge } = make();
      const url = bridge.createUrl();
      expect(url).toMatch(/^blob:/);
      bridge.revokeUrl(url);
      expect(revoke).toHaveBeenCalledWith(url);
      bridge.revokeUrl(url); // idempotente
      const outro = bridge.createUrl();
      bridge.dispose();
      expect(revoke).toHaveBeenCalledWith(outro);
      expect(() => bridge.createUrl()).toThrowError(WebviewError);
    } finally {
      revoke.mockRestore();
    }
  });

  it('registra/recupera o provedor host global', () => {
    const prev = getWebviewHostProvider();
    const provider = { files: () => null, methods: () => null, isGranted: () => false };
    expect(setWebviewHostProvider(provider)).toBe(prev);
    expect(getWebviewHostProvider()).toBe(provider);
    setWebviewHostProvider(prev);
    expect(getWebviewHostProvider()).toBe(prev);
  });
});

describe('ponte host: handshake, allowlist e permissões', () => {
  it('só aceita ready com o nonce; rpc antes do ready devolve not_ready', async () => {
    const { bridge, methods } = make();
    expect(await bridge.receive({ ...ready(), nonce: 'outro' })).toBeNull();
    expect(bridge.isReady()).toBe(false);
    expect(await bridge.receive(rpc('r0', 'model.read'))).toMatchObject({ ok: false, error: { code: 'not_ready' } });
    expect(await bridge.receive(ready())).toBeNull();
    expect(bridge.isReady()).toBe(true);
    expect(methods['model.read']).not.toHaveBeenCalled();
  });

  it('encaminha model.read/model.apply/plugin.call/jobs para os callbacks injetados', async () => {
    const { bridge, methods } = make();
    await bridge.receive(ready());
    expect(await bridge.receive(rpc('r1', 'model.read'))).toEqual({
      type: 'rpc.response', nonce: 'test_nonce_123', id: 'r1', ok: true,
      result: { ok: true, pluginId: 'dev.exemplo.painel', panelId: 'dev.exemplo.painel:painel', method: 'model.read' },
    });
    expect(await bridge.receive(rpc('r2', 'model.apply', { label: '  Gerar  ', commands: [{ type: 'a' }] }))).toMatchObject({
      id: 'r2', ok: true, result: { applied: 1, label: 'Gerar' },
    });
    expect(methods['model.apply']).toHaveBeenCalledWith({ label: 'Gerar', commands: [{ type: 'a' }] }, expect.objectContaining({ method: 'model.apply' }));
    expect(await bridge.receive(rpc('r3', 'plugin.call', { handler: 'gerar', args: [1, 'x'] }))).toMatchObject({
      id: 'r3', ok: true, result: { called: 'gerar', args: [1, 'x'] },
    });
    expect(await bridge.receive(rpc('r4', 'jobs.run', { name: 'j' }))).toMatchObject({ id: 'r4', ok: true, result: { job: { name: 'j' } } });
  });

  it('nega método fora da allowlist mesmo se injetado, método sem callback e parâmetros inválidos', async () => {
    const { bridge, methods } = make();
    const extra = vi.fn();
    (methods as Record<string, unknown>)['editor.exec'] = extra;
    await bridge.receive(ready());
    expect(failOf(await bridge.receive(rpc('a', 'editor.exec', { cmd: 'x' }))).error.code).toBe('unknown_method');
    expect(extra).not.toHaveBeenCalled();
    expect(failOf(await bridge.receive(rpc('b', 'jobs.list'))).error.code).toBe('unavailable');
    expect(failOf(await bridge.receive(rpc('c', 'model.read', { x: 1 }))).error.code).toBe('invalid_params');
    expect(failOf(await bridge.receive(rpc('d', 'model.apply', { label: 'x', commands: 'nao' }))).error.code).toBe('invalid_params');
    expect(failOf(await bridge.receive(rpc('e', 'plugin.call', { handler: '../x', args: [] }))).error.code).toBe('invalid_params');
    expect(failOf(await bridge.receive(rpc('f', 'plugin.call', { handler: 'x', args: 'nao' }))).error.code).toBe('invalid_params');
  });

  it('confere a permissão concedida a cada chamada (revogar ui.webview ou model.write nega)', async () => {
    const { bridge, methods, g } = make();
    await bridge.receive(ready());
    g.set.delete('model.write');
    expect(failOf(await bridge.receive(rpc('r1', 'model.apply', { label: 'x', commands: [] }))).error.code).toBe('forbidden');
    expect(methods['model.apply']).not.toHaveBeenCalled();
    g.set.delete('ui.webview');
    expect(failOf(await bridge.receive(rpc('r2', 'model.read'))).error.code).toBe('forbidden');
    g.set.add('ui.webview');
    g.set.add('events.model');
    expect(failOf(await bridge.receive(rpc('r3', 'events.subscribe'))).error.code).toBe('unavailable');
  });

  it('valida mensagem inválida/nonce errado e tamanho da requisição', async () => {
    const { bridge, methods } = make({ limits: { requestChars: 300 } });
    await bridge.receive(ready());
    expect(await bridge.receive({ type: 'rpc.request', id: 'x', method: 'model.read' })).toBeNull();
    expect(await bridge.receive({ ...rpc('x', 'model.read'), nonce: 'errado_123' })).toBeNull();
    expect(await bridge.receive(rpc('big', 'jobs.run', { x: 'a'.repeat(600) }))).toBeNull();
    expect(await bridge.receive({ type: 'rpc.request', nonce: 'test_nonce_123', id: 'x', method: '<script>' })).toBeNull();
    expect(methods['model.read']).not.toHaveBeenCalled();
  });
});

describe('ponte host: limites, erros e eventos', () => {
  it('aplica limite de taxa por janela e libera depois da janela', async () => {
    let t = 1000;
    const { bridge } = make({ now: () => t, limits: { maxRequestsPerWindow: 2, rateWindowMs: 500 } });
    await bridge.receive(ready());
    expect(await bridge.receive(rpc('a', 'model.read'))).toMatchObject({ ok: true });
    expect(await bridge.receive(rpc('b', 'model.read'))).toMatchObject({ ok: true });
    expect(failOf(await bridge.receive(rpc('c', 'model.read'))).error.code).toBe('rate_limited');
    t += 600;
    expect(await bridge.receive(rpc('d', 'model.read'))).toMatchObject({ ok: true });
  });

  it('limita requisições simultâneas e libera ao terminar', async () => {
    let release: (() => void) | undefined;
    const { bridge, methods } = make({ limits: { maxInflight: 1 } });
    methods['model.read'] = vi.fn()
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ ok: 1 }); }))
      .mockImplementation(() => ({ ok: 2 }));
    await bridge.receive(ready());
    const p1 = bridge.receive(rpc('a', 'model.read'));
    expect(failOf(await bridge.receive(rpc('b', 'model.read'))).error.code).toBe('too_many_inflight');
    await Promise.resolve();
    release!();
    expect(await p1).toMatchObject({ ok: true, id: 'a', result: { ok: 1 } });
    expect(await bridge.receive(rpc('c', 'model.read'))).toMatchObject({ ok: true, id: 'c', result: { ok: 2 } });
  });

  it('timeout, erro do handler, resultado não-JSON e resultado grande demais viram respostas de erro', async () => {
    const { bridge, methods } = make({ limits: { rpcTimeoutMs: 20, responseChars: 200 } });
    methods['model.read'] = vi.fn()
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockImplementationOnce(() => { throw new Error('boom\n<script>'); })
      .mockImplementationOnce(() => ({ f: () => 1 }))
      .mockImplementationOnce(() => ({ text: 'x'.repeat(300) }));
    await bridge.receive(ready());
    expect(failOf(await bridge.receive(rpc('1', 'model.read'))).error).toEqual({ code: 'timeout' });
    const boom = failOf(await bridge.receive(rpc('2', 'model.read')));
    expect(boom.error.code).toBe('handler_error');
    expect(boom.error.message).toBe('boom <script>');
    expect(failOf(await bridge.receive(rpc('3', 'model.read'))).error.code).toBe('bad_result');
    expect(failOf(await bridge.receive(rpc('4', 'model.read'))).error.code).toBe('too_large');
  });

  it('pushEvent valida tópico/payload/tamanho e inclui nonce', async () => {
    const { bridge } = make({ limits: { eventChars: 120 } });
    await bridge.receive(ready());
    expect(bridge.pushEvent('model.change', { ids: ['a'] })).toEqual({
      type: 'event', nonce: 'test_nonce_123', topic: 'model.change', payload: { ids: ['a'] },
    });
    expect(bridge.pushEvent('Model.Change')).toBeNull();
    expect(bridge.pushEvent('model.change', { x: 'a'.repeat(200) })).toBeNull();
    expect(bridge.pushEvent('model.change', { f: () => 1 } as never)).toBeNull();
  });

  it('depois de dispose ignora mensagens e eventos', async () => {
    const { bridge } = make();
    await bridge.receive(ready());
    bridge.dispose();
    expect(await bridge.receive(rpc('a', 'model.read'))).toBeNull();
    expect(bridge.pushEvent('model.change')).toBeNull();
    expect(bridge.isReady()).toBe(false);
  });
});
