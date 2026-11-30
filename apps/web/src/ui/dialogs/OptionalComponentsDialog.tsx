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
import { Icon } from '../Icon.tsx';
import { Dialog } from './Dialog.tsx';

const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
const VC_REDIST_URL = 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist';

interface CardProps {
  id: OptionalComponentId;
  dataAttr: string;
  domPrefix: string;
  titleKey: 'comp_oidn_name' | 'comp_ffmpeg_name';
  descKey: 'comp_oidn_desc' | 'comp_ffmpeg_desc';
  note?: ReactElement;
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
    note,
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
    <div className="hint oc-card" data-component={dataAttr}>
      <div className="oc-card-head">
        <strong className="oc-card-title">{t(titleKey, { mb: status.sizeEstimateMb })}</strong>
        <span className="badge">{statusText}</span>
      </div>
      <p className="oc-card-desc">{t(descKey)}</p>
      {note ? <p className="oc-card-note">{note}</p> : null}
      {status.busy ? (
        <div className="oc-card-progress">
          <progress value={status.percent} max={100} />
        </div>
      ) : null}
      {errorKey ? (
        <p role="alert" className="oc-card-error">
          {t(errorKey)}
        </p>
      ) : null}
      <div className="oc-card-actions">
        {status.busy ? (
          <button type="button" id={`${domPrefix}-cancel`} className="btn" onClick={onCancel}>
            <Icon name="close" size={14} />
            <span>{t('comp_btn_cancel')}</span>
          </button>
        ) : status.installed ? (
          <button type="button" id={`${domPrefix}-remove`} className="btn" onClick={onRemove}>
            <Icon name="trash" size={14} />
            <span>{t('comp_btn_remove')}</span>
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
              <Icon name="download" size={14} />
              <span>{t('comp_btn_download', { mb: status.sizeEstimateMb })}</span>
            </button>
            <button
              type="button"
              id={`${domPrefix}-install-file`}
              className="btn"
              disabled={!status.supported}
              onClick={onInstallFromFile}
            >
              <Icon name="folder" size={14} />
              <span>{t('comp_btn_install_file')}</span>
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
          <span className="oc-spacer" />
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
        note={
          <>
            {t('comp_oidn_win_vcredist')}{' '}
            <a href={VC_REDIST_URL} target="_blank" rel="noopener noreferrer">
              {t('comp_oidn_win_vcredist_link')}
            </a>
          </>
        }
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
