import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWebviewBridge } from './webviewBridge.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('D25: documento webview sem charset declarado no HTML do autor', () => {
  it('cria o Blob como text/html;charset=utf-8 para os acentos não virarem latin-1', () => {
    const blobs: Blob[] = [];
    class BlobGravado extends Blob {
      constructor(partes?: BlobPart[], opcoes?: BlobPropertyBag) {
        super(partes, opcoes);
        blobs.push(this);
      }
    }
    vi.stubGlobal('Blob', BlobGravado);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:teste');
    const html = new TextEncoder().encode('<!doctype html><html><body>Conteúdo e sobreposição</body></html>');
    const bridge = createWebviewBridge({
      pluginId: 'dev.exemplo.painel', panelId: 'dev.exemplo.painel:painel', entry: 'painel.html',
      files: { 'painel.html': html }, isGranted: () => true, nonce: 'test_nonce_123',
    });
    expect(bridge.createUrl()).toBe('blob:teste');
    expect(blobs).toHaveLength(1);
    expect(blobs[0]!.type).toBe('text/html;charset=utf-8');
  });
});
