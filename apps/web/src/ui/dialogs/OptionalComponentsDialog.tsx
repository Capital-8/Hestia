/**
 * Diálogo "Componentes opcionais" (`Configurações › Componentes opcionais`): baixa, verifica por
 * SHA-256 e gerencia componentes pesados mantidos fora do instalador principal (ex.: Intel OIDN).
 */

import { useEffect, type ReactElement } from 'react';
import { formatComponentMb, useOptionalComponents } from '../../editor/optionalComponents.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Dialog } from './Dialog.tsx';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });

export function OptionalComponentsDialog(): ReactElement {
  const { t, lang } = useT();
  const hookOidn = useOptionalComponents((s) => s.oidn);
  // Em SSR/vitest Node sem DOM, `renderToStaticMarkup` lê `getServerSnapshot` (`getInitialState`) no hook.
  const oidn = typeof document === 'undefined' ? useOptionalComponents.getState().oidn : hookOidn;
  const refresh = useOptionalComponents((s) => s.refresh);
  const installOidn = useOptionalComponents((s) => s.installOidn);
  const cancelOidn = useOptionalComponents((s) => s.cancelOidn);
  const removeOidn = useOptionalComponents((s) => s.removeOidn);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const statusText = oidn.busy
    ? oidn.phase === 'verifying'
      ? t('comp_oidn_verifying')
      : oidn.phase === 'extracting'
        ? t('comp_oidn_extracting')
        : oidn.totalBytes
          ? `${t('comp_oidn_downloading')} (${formatComponentMb(oidn.downloadedBytes, lang)} / ${formatComponentMb(oidn.totalBytes, lang)})`
          : `${t('comp_oidn_downloading')} (${formatComponentMb(oidn.downloadedBytes, lang)})`
    : oidn.installed
      ? `${t('comp_oidn_installed')} · v${oidn.version ?? '2.3.3'}`
      : oidn.supported
        ? t('comp_oidn_not_installed')
        : t('comp_desktop_only');

  return (
    <Dialog
      title={t('comp_title')}
      sub={t('comp_sub')}
      size="mid"
      onClose={fechar}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn primary" onClick={fechar}>
            {t('dlm_btn_close')}
          </button>
        </>
      }
    >
      <div className="hint" style={{ marginBottom: 10 }} data-component="intel-oidn">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>{t('comp_oidn_name', { mb: oidn.sizeEstimateMb })}</strong>
          <span className="badge">{statusText}</span>
        </div>
        <p style={{ margin: '6px 0' }}>{t('comp_oidn_desc')}</p>
        {oidn.busy ? (
          <div style={{ margin: '8px 0' }}>
            <progress value={oidn.percent} max={100} style={{ width: '100%' }} />
          </div>
        ) : null}
        {oidn.error ? (
          <p role="alert" style={{ color: '#c62828', margin: '6px 0' }}>
            {oidn.error}
          </p>
        ) : null}
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {oidn.busy ? (
            <button type="button" id="comp-oidn-cancel" className="btn" onClick={() => void cancelOidn()}>
              {t('comp_btn_cancel')}
            </button>
          ) : oidn.installed ? (
            <button type="button" id="comp-oidn-remove" className="btn" onClick={() => void removeOidn()}>
              {t('comp_btn_remove')}
            </button>
          ) : (
            <button
              type="button"
              id="comp-oidn-download"
              className="btn primary"
              disabled={!oidn.supported}
              onClick={() => void installOidn('hestia')}
            >
              {t('comp_btn_download', { mb: oidn.sizeEstimateMb })}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
