import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { erroSuplementoAtual, fecharErroSuplemento, subscribeErroSuplemento } from '../plugins/supErrors.ts';
import { Aviso, Botao } from './kit/index.ts';
import './PluginErrorToast.css';

/** Toast de falha de suplemento: mostra o nome e o motivo completo, com fechamento manual. */
export function PluginErrorToast(): ReactElement | null {
  const { t } = useT();
  const erro = useSyncExternalStore(subscribeErroSuplemento, erroSuplementoAtual, erroSuplementoAtual);
  if (!erro) return null;
  return (
    <section className="sup-toast" aria-label={t('sup_notice_title', { name: erro.pluginName })}>
      <Aviso nivel="erro">
        <div className="sup-toast-head">
          <strong>{t('sup_notice_title', { name: erro.pluginName })}</strong>
          <Botao
            variante="icon"
            icone="close"
            aria-label={t('sup_notice_close')}
            title={t('sup_notice_close')}
            onClick={() => fecharErroSuplemento(erro.id)}
          />
        </div>
        <p className="sup-toast-detail">{erro.detail}</p>
      </Aviso>
    </section>
  );
}
