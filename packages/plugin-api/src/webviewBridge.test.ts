import { describe, expect, it } from 'vitest';
import { validateContributes, type ContributesCheck } from './contributes.ts';
import { validateManifestV2 } from './manifestV2.ts';
import {
  WEBVIEW_CSP, WEBVIEW_LIMITS, WEBVIEW_PROTOCOL, WEBVIEW_SANDBOX,
  isValidWebviewEntry, parseWebviewInbound, parseWebviewOutbound, resolveWebviewLimits,
  serializeWebviewInbound, serializeWebviewOutbound,
  type WebviewInboundMessage, type WebviewOutboundMessage,
} from './webviewBridge.ts';

describe('contrato de painel webview no manifesto', () => {
  const check = (over: Partial<ContributesCheck> = {}): ContributesCheck => ({
    runtime: 'script', capabilities: ['ui.panels', 'ui.webview'], i18n: {}, ...over,
  });
  const panel = { id: 'painel', title: 'Painel', dock: 'properties', webview: { entry: 'painel.html' } };

  it('aceita webview relativo .html com ui.webview e ui.panels', () => {
    const r = validateContributes({ panels: [panel] }, check());
    expect(r.issues).toEqual([]);
    expect(r.value.panels?.[0]).toEqual(panel);
  });

  it('mantém o painel declarativo comum com view offline intacto', () => {
    const view = [{ type: 'text', text: 'Olá' }];
    const r = validateContributes({ panels: [{ id: 'p', title: 'P', dock: 'browser', view }] }, check({ capabilities: ['ui.panels'] }));
    expect(r.issues).toEqual([]);
    expect(r.value.panels?.[0]).toMatchObject({ id: 'p', view });
    expect(r.value.panels?.[0]?.webview).toBeUndefined();
  });

  it.each([
    '/etc/painel.html', 'https://evil.test/painel.html', 'data:text/html,<b>x</b>', 'blob:https://x/y.html',
    '../painel.html', 'a/../../painel.html', 'a//painel.html', 'a\\painel.html', 'painel.js', 'painel.htm',
    'painel.HTML', 'painel.html?x=1', 'painel.html#x', 'a b/painel.html', '',
  ])('rejeita entry perigoso ou não .html: %s', (entry) => {
    expect(isValidWebviewEntry(entry)).toBe(false);
    const r = validateContributes({ panels: [{ ...panel, webview: { entry } }] }, check());
    expect(r.value.panels ?? []).toEqual([]);
    expect(r.issues).toContainEqual({ code: 'bad_field', path: 'contributes.panels[0].webview.entry' });
  });

  it('aceita entry em subpasta e normaliza o contrato', () => {
    expect(isValidWebviewEntry('ui/panels/painel.html')).toBe(true);
    const r = validateContributes({ panels: [{ ...panel, webview: { entry: 'ui/panels/painel.html' } }] }, check());
    expect(r.issues).toEqual([]);
    expect(r.value.panels?.[0]?.webview).toEqual({ entry: 'ui/panels/painel.html' });
  });

  it('exige ui.webview (e ui.panels pelo ponto) e recusa ter view junto de webview', () => {
    const semWebview = validateContributes({ panels: [panel] }, check({ capabilities: ['ui.panels'] }));
    expect(semWebview.issues).toEqual([{ code: 'missing_capability', path: 'contributes.panels[0].webview', capability: 'ui.webview' }]);
    const semPainel = validateContributes({ panels: [panel] }, check({ capabilities: ['ui.webview'] }));
    expect(semPainel.issues).toContainEqual({ code: 'missing_capability', path: 'contributes.panels', capability: 'ui.panels' });
    const ambos = validateContributes({ panels: [{ ...panel, view: { type: 'text', text: 'x' } }] }, check());
    expect(ambos.value.panels ?? []).toEqual([]);
    expect(ambos.issues.some((i) => i.code === 'bad_field' && i.path === 'contributes.panels[0].webview')).toBe(true);
    const camposExtras = validateContributes({ panels: [{ ...panel, webview: { entry: 'painel.html', js: 'alert(1)' } }] }, check());
    expect(camposExtras.value.panels ?? []).toEqual([]);
    expect(camposExtras.issues.some((i) => i.code === 'bad_field' && i.path === 'contributes.panels[0].webview')).toBe(true);
  });

  it('recusa painel webview no runtime declarativo', () => {
    const r = validateContributes({ panels: [panel] }, check({ runtime: 'declarative' }));
    expect(r.issues).toContainEqual({ code: 'runtime_conflict', path: 'contributes.panels[0].webview' });
  });

  it('valida no manifesto 2.0: script aceita; declarativo e sem dependência recusam', () => {
    const base = {
      manifestVersion: 2, id: 'dev.exemplo.painel', name: 'Painel', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'script', entry: 'main.js',
    };
    const ok = validateManifestV2({ ...base, capabilities: ['ui.panels', 'ui.webview'], contributes: { panels: [panel] } });
    expect(ok.ok && ok.manifest.contributes.panels?.[0]?.webview).toEqual({ entry: 'painel.html' });
    const semDep = validateManifestV2({ ...base, capabilities: ['ui.webview'], contributes: {} });
    expect(semDep.ok ? [] : semDep.issues).toContainEqual({ code: 'missing_dependency', capability: 'ui.webview', requires: 'ui.panels' });
    const decl = validateManifestV2({
      manifestVersion: 2, id: 'dev.exemplo.painel', name: 'Painel', version: '1.0.0', hestiaApi: '1.0',
      runtime: 'declarative', capabilities: ['ui.panels', 'ui.webview'], contributes: { panels: [panel] },
    });
    expect(decl.ok ? [] : decl.issues).toContainEqual({ code: 'capability_not_allowed', capability: 'ui.webview' });
  });

  it('constantes do sandbox/CSP/limites são as restritas do contrato', () => {
    expect(WEBVIEW_SANDBOX).toBe('allow-scripts');
    expect(WEBVIEW_CSP).toBe("default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; connect-src 'none'");
    expect(WEBVIEW_SANDBOX).not.toMatch(/allow-same-origin|allow-forms|allow-popups|allow-top-navigation/);
    expect(WEBVIEW_LIMITS.jsonDepth).toBeLessThanOrEqual(16);
  });
});

describe('mensagens da ponte webview (parse/serialize estritos)', () => {
  const limits = { requestChars: 300, responseChars: 300, eventChars: 300, jsonDepth: 6, maxIdChars: 16, maxMethodChars: 20 };

  it('aceita ready e rpc.request válidos e devolve forma normalizada', () => {
    const ready = parseWebviewInbound({ type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: 'n_1' }, limits);
    expect(ready).toEqual({ ok: true, message: { type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: 'n_1' } });
    const req = parseWebviewInbound({ type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.apply', params: { label: 'x', commands: [] } }, limits);
    expect(req).toEqual({ ok: true, message: { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.apply', params: { label: 'x', commands: [] } } });
    expect(serializeWebviewInbound(req.ok ? req.message : ({} as WebviewInboundMessage), limits)).toMatchObject({ ok: true });
  });

  it.each([
    null, undefined, 3, 'x', [],
    { type: 'ready', protocol: 'outra', nonce: 'n_1' },
    { type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: '<script>' },
    { type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: 'n_1', extra: 1 },
    { type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: 'n_1', nonce2: 'x' },
    { type: 'rpc.request', nonce: 'n_1', id: 'a b', method: 'model.read' },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: '<script>alert(1)</script>' },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'Model.Read' },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', __proto__: { polluted: true } },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', params: { f: () => 1 } },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', params: { n: Number.NaN } },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', params: { a: { b: { c: { d: { e: { f: 1 } } } } } } },
    { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', evil: true },
    { type: 'event', nonce: 'n_1', topic: 'x' },
  ])('recusa mensagem de entrada inválida: %j', (raw) => {
    expect(parseWebviewInbound(raw, limits)).toEqual({ ok: false, error: 'bad_message' });
  });

  it('recusa parâmetro com chave de poluição vindo de JSON.parse', () => {
    const raw = JSON.parse('{"type":"rpc.request","nonce":"n_1","id":"r1","method":"model.read","params":{"__proto__":{"x":1}}}');
    expect(parseWebviewInbound(raw, limits)).toEqual({ ok: false, error: 'bad_message' });
  });

  it('aplica limite de tamanho e profundidade configuráveis', () => {
    const grande = { type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', params: { x: 'a'.repeat(400) } };
    expect(parseWebviewInbound(grande, limits)).toEqual({ ok: false, error: 'too_large' });
    let fundo: unknown = 1;
    for (let i = 0; i < 10; i++) fundo = { a: fundo };
    expect(parseWebviewInbound({ type: 'rpc.request', nonce: 'n_1', id: 'r1', method: 'model.read', params: fundo }, limits)).toEqual({ ok: false, error: 'bad_message' });
    expect(resolveWebviewLimits({ jsonDepth: 0, rpcTimeoutMs: 5 }).jsonDepth).toBe(WEBVIEW_LIMITS.jsonDepth);
    expect(resolveWebviewLimits({ jsonDepth: 4 }).jsonDepth).toBe(4);
  });

  it('valida mensagens de saída (rpc.response/event) e serializa só JSON puro', () => {
    const res: WebviewOutboundMessage = { type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: true, result: { a: [1, true, null] } };
    expect(parseWebviewOutbound(res, limits)).toMatchObject({ ok: true });
    expect(serializeWebviewOutbound(res, limits)).toEqual({ ok: true, value: res });
    expect(parseWebviewOutbound({ type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: false, error: { code: 'forbidden', message: 'model.write' } }, limits))
      .toMatchObject({ ok: true });
    expect(parseWebviewOutbound({ type: 'event', nonce: 'n_1', topic: 'model.change', payload: { ids: ['a'] } }, limits))
      .toMatchObject({ ok: true });
    for (const bad of [
      { type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: true, error: { code: 'forbidden' } },
      { type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: false, result: 1 },
      { type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: false, error: { code: '<script>' } },
      { type: 'rpc.response', nonce: 'n_1', id: 'r1', ok: true, result: { f: () => 1 } },
      { type: 'event', nonce: 'n_1', topic: 'Model.Change' },
      { type: 'event', nonce: 'n_1', topic: 'x', payload: { s: 'z'.repeat(400) } },
      { type: 'event', nonce: 'n_1', topic: 'x', extra: 1 },
    ]) {
      expect(parseWebviewOutbound(bad, limits).ok).toBe(false);
    }
  });
});
