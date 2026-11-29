/**
 * Diálogo "Componentes opcionais" (`Configurações › Componentes opcionais`): baixa, verifica por
 * SHA-256 e gerencia pacotes pesados mantidos fora do instalador principal (`oidn` + `ffmpeg`).
 */

import { useEffect, type ReactElement } from 'react';
import {
  chaveErroComponenteOpcional,
  formatComponentMb,
  useOptionalComponents,
  type OidnComponentStatus,
  type OptionalComponentId,
} from '../../editor/optionalComponents.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Dialog } from './Dialog.tsx';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });

interface CardProps {
  id: OptionalComponentId;
  dataAttr: string;
  domPrefix: string;
  titleKey: 'comp_oidn_name' | 'comp_ffmpeg_name';
  descKey: 'comp_oidn_desc' | 'comp_ffmpeg_desc';
  defaultVersion: string;
  status: OidnComponentStatus;
  onInstall: () => void;
  onInstallFromFile: () => void;
  onCancel: () => void;
  onRemove: () => void;
}

function ComponentCard(props: CardProps): ReactElement {
  const {
    dataAttr,
    domPrefix,
    titleKey,
    descKey,
    defaultVersion,
    status,
    onInstall,
    onInstallFromFile,
    onCancel,
    onRemove,
  } = props;
  const { t, lang } = useT();
  const errorKey = chaveErroComponenteOpcional(status.error);
  const statusText = status.busy
    ? status.phase === 'verifying'
      ? t('comp_oidn_verifying')
      : status.phase === 'extracting'
        ? t('comp_oidn_extracting')
        : status.totalBytes
          ? `${t('comp_oidn_downloading')} (${formatComponentMb(status.downloadedBytes, lang)} / ${formatComponentMb(status.totalBytes, lang)})`
          : `${t('comp_oidn_downloading')} (${formatComponentMb(status.downloadedBytes, lang)})`
    : status.installed
      ? `${t('comp_oidn_installed')} · v${status.version ?? defaultVersion}`
      : status.supported
        ? t('comp_oidn_not_installed')
        : t('comp_desktop_only');

  return (
    <div className="hint" style={{ marginBottom: 10 }} data-component={dataAttr}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong>{t(titleKey, { mb: status.sizeEstimateMb })}</strong>
        <span className="badge">{statusText}</span>
      </div>
      <p style={{ margin: '6px 0' }}>{t(descKey)}</p>
      {status.busy ? (
        <div style={{ margin: '8px 0' }}>
          <progress value={status.percent} max={100} style={{ width: '100%' }} />
        </div>
      ) : null}
      {errorKey ? (
        <p role="alert" style={{ color: '#c62828', margin: '6px 0' }}>
          {t(errorKey)}
        </p>
      ) : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        {status.busy ? (
          <button type="button" id={`${domPrefix}-cancel`} className="btn" onClick={onCancel}>
            {t('comp_btn_cancel')}
          </button>
        ) : status.installed ? (
          <button type="button" id={`${domPrefix}-remove`} className="btn" onClick={onRemove}>
            {t('comp_btn_remove')}
          </button>
        ) : (
          <>
            <button
              type="button"
              id={`${domPrefix}-download`}
              className="btn primary"
              disabled={!status.supported}
              onClick={onInstall}
            >
              {t('comp_btn_download', { mb: status.sizeEstimateMb })}
            </button>
            <button
              type="button"
              id={`${domPrefix}-install-file`}
              className="btn"
              disabled={!status.supported}
              onClick={onInstallFromFile}
            >
              {t('comp_btn_install_file')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function OptionalComponentsDialog(): ReactElement {
  const { t } = useT();
  const hookOidn = useOptionalComponents((s) => s.oidn);
  const hookFfmpeg = useOptionalComponents((s) => s.ffmpeg);
  // Em SSR/vitest Node sem DOM, `renderToStaticMarkup` lê `getServerSnapshot` (`getInitialState`) no hook.
  const oidn = typeof document === 'undefined' ? useOptionalComponents.getState().oidn : hookOidn;
  const ffmpeg = typeof document === 'undefined' ? useOptionalComponents.getState().ffmpeg : hookFfmpeg;
  const refresh = useOptionalComponents((s) => s.refresh);
  const installComponent = useOptionalComponents((s) => s.installComponent);
  const installComponentFromFile = useOptionalComponents((s) => s.installComponentFromFile);
  const cancelComponent = useOptionalComponents((s) => s.cancelComponent);
  const removeComponent = useOptionalComponents((s) => s.removeComponent);

  useEffect(() => {
    void refresh();
  }, [refresh]);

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
      <ComponentCard
        id="oidn"
        dataAttr="intel-oidn"
        domPrefix="comp-oidn"
        titleKey="comp_oidn_name"
        descKey="comp_oidn_desc"
        defaultVersion="2.3.3"
        status={oidn}
        onInstall={() => void installComponent('oidn', 'hestia')}
        onInstallFromFile={() => void installComponentFromFile('oidn')}
        onCancel={() => void cancelComponent('oidn')}
        onRemove={() => void removeComponent('oidn')}
      />
      <ComponentCard
        id="ffmpeg"
        dataAttr="ffmpeg"
        domPrefix="comp-ffmpeg"
        titleKey="comp_ffmpeg_name"
        descKey="comp_ffmpeg_desc"
        defaultVersion="7.1"
        status={ffmpeg}
        onInstall={() => void installComponent('ffmpeg', 'hestia')}
        onInstallFromFile={() => void installComponentFromFile('ffmpeg')}
        onCancel={() => void cancelComponent('ffmpeg')}
        onRemove={() => void removeComponent('ffmpeg')}
      />
    </Dialog>
  );
}
