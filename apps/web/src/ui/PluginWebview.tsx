import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { PluginText } from '@hestia/plugin-api';
import { useT, type Lang } from '../editor/i18n.ts';
import {
  WEBVIEW_SANDBOX, WebviewError, createWebviewBridge, getWebviewHostProvider,
  type WebviewBridge, type WebviewHostProvider,
} from '../plugins/webviewBridge.ts';
import { txt } from './ribbon/model.ts';

const MESSAGES: Record<string, { pt: string; en: string }> = {
  no_host: { pt: 'O painel web deste suplemento ainda não está disponível neste aplicativo.', en: 'This add-in web panel is not available in this app yet.' },
  missing_files: { pt: 'Os arquivos do pacote do suplemento não foram encontrados.', en: 'The add-in package files were not found.' },
  missing_entry: { pt: 'A página do painel não foi encontrada no pacote do suplemento.', en: 'The panel page was not found in the add-in package.' },
  bad_entry: { pt: 'O caminho da página do painel é inválido.', en: 'The panel page path is invalid.' },
  bad_files: { pt: 'Os arquivos do pacote do suplemento são inválidos.', en: 'The add-in package files are invalid.' },
  too_large: { pt: 'O painel do suplemento excede o tamanho máximo permitido.', en: 'The add-in panel exceeds the maximum allowed size.' },
  bad_nonce: { pt: 'Não foi possível iniciar a ponte segura do painel.', en: 'Could not start the panel secure bridge.' },
  failed: { pt: 'Não foi possível carregar o painel do suplemento.', en: 'Could not load the add-in panel.' },
};

function errorText(code: string, lang: Lang): string {
  const m = MESSAGES[code] ?? MESSAGES.failed!;
  return lang === 'pt' ? m.pt : m.en;
}
function loadingText(lang: Lang): string {
  return lang === 'pt' ? 'Carregando painel…' : 'Loading panel…';
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  | { kind: 'ready'; html: string; url?: string };

export interface PluginWebviewProps {
  pluginId: string;
  panelId: string;
  title: PluginText;
  entry: string;
  /** Provedor alternativo (testes); o padrão é o registrado por `setWebviewHostProvider`. */
  provider?: WebviewHostProvider | null;
}

/**
 * Painel de suplemento com interface web própria (`ui.webview`): iframe em sandbox (`allow-scripts` sem mesma origem,
 * formulários, popups ou navegação do topo), documento montado pelo serviço host com CSP restritiva e nonce, ponte
 * `postMessage` validada, Blob URL revogada e assinatura de mensagens removida ao desmontar. Erros viram texto amigável
 * e nunca derrubam o app.
 */
export function PluginWebview({ pluginId, panelId, title, entry, provider }: PluginWebviewProps): ReactElement {
  const { lang } = useT();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    const host = provider === undefined ? getWebviewHostProvider() : provider;
    let cancelled = false;
    let bridge: WebviewBridge | null = null;
    setState({ kind: 'loading' });
    if (!host) {
      setState({ kind: 'error', code: 'no_host' });
      return () => { cancelled = true; };
    }
    const onMessage = (ev: MessageEvent): void => {
      const frame = iframeRef.current;
      if (!frame || !bridge || ev.source !== frame.contentWindow) return;
      void bridge.receive(ev.data).then((res) => {
        if (cancelled || !res) return;
        iframeRef.current?.contentWindow?.postMessage(res, '*');
      }).catch(() => undefined);
    };
    window.addEventListener('message', onMessage);
    void (async () => {
      try {
        const files = await host.files(pluginId);
        if (cancelled) return;
        if (!files) { setState({ kind: 'error', code: 'missing_files' }); return; }
        bridge = createWebviewBridge({
          pluginId, panelId, entry, files,
          methods: host.methods(pluginId, panelId) ?? {},
          isGranted: (cap) => host.isGranted(pluginId, cap),
          log: (level, text) => host.log?.(pluginId, level, text),
        });
        if (cancelled) { bridge.dispose(); return; }
        let url: string | undefined;
        try { url = bridge.createUrl(); } catch (e) {
          if (!(e instanceof WebviewError) || e.code !== 'no_blob') throw e;
        }
        setState({ kind: 'ready', html: bridge.html(), ...(url ? { url } : {}) });
      } catch (e) {
        if (!cancelled) setState({ kind: 'error', code: e instanceof WebviewError ? e.code : 'failed' });
      }
    })();
    return () => {
      cancelled = true;
      window.removeEventListener('message', onMessage);
      bridge?.dispose();
    };
  }, [pluginId, panelId, entry, provider]);

  if (state.kind === 'error') {
    return <p className="pp-webview-error" role="status" data-webview-error={state.code}>{errorText(state.code, lang)}</p>;
  }
  if (state.kind === 'loading') {
    return <p className="pp-text" data-webview-state="loading">{loadingText(lang)}</p>;
  }
  return (
    <iframe
      ref={iframeRef}
      className="pp-webview-frame"
      title={txt(title, lang)}
      sandbox={WEBVIEW_SANDBOX}
      referrerPolicy="no-referrer"
      data-plugin-webview={panelId}
      {...(state.url ? { src: state.url } : { srcDoc: state.html })}
    />
  );
}
