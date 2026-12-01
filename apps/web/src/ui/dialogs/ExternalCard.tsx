import { useState, type ReactElement } from 'react';
import type { Capability, PluginHost, PluginView } from '@hestia/plugin-api';
import { useT, type Dict } from '../../editor/i18n.ts';
import { stateHelp, stateLabel } from '../../plugins/pluginLabels.ts';
import type { ManagerState } from '../../plugins/supManage.ts';
import { Aviso, Botao } from '../kit/index.ts';
import { SupplementGrants } from './SupplementGrants.tsx';
import { SupplementLog } from './SupplementLog.tsx';
import type { PluginLog } from '../../plugins/pluginLog.ts';

interface Props {
  p: PluginView;
  state: ManagerState;
  host: PluginHost;
  log: PluginLog;
}

/**
 * Cartão de um suplemento de PROCESSO EXTERNO ("Ferramentas externas") no gerenciador unificado: o mesmo estado,
 * versão, permissões e ações do cartão de pacote. A conexão continua sendo feita pelo `PluginHost`; o Hestia só se
 * conecta a programas que o usuário já abriu neste computador (endereço local).
 */
export function ExternalCard({ p, state, host, log }: Props): ReactElement {
  const { t, lang } = useT();
  const [panel, setPanel] = useState<'perms' | 'log' | null>(null);
  const name = p.manifest?.name ?? p.label;
  const requested: Capability[] = p.manifest ? p.manifest.capabilities : p.suggested;
  const live = p.state === 'connected';
  return (
    <section className="prow-card dlg-card" aria-label={name}>
      <div className="dlg-row">
        <strong>{name}</strong>
        <span className="dlg-small dlg-muted">{p.manifest ? `${p.manifest.version} · ` : ''}{t('sup_runtime_external')}</span>
        <span role="status" data-state={state} className="dlg-status dlg-state">● {t(`sup_state_${state}` as keyof Dict)}</span>
      </div>
      {p.manifest?.description ? <div>{p.manifest.description}</div> : null}
      <div className="dlg-small dlg-muted">{t('supj_ext_conn', { state: stateLabel(p.state, lang) })} · {t('supj_ext_local', { addr: `${p.endpoint.host}:${p.endpoint.port}` })}</div>
      <div className="dlg-small dlg-muted">{stateHelp(p.state, lang, !!p.error)}</div>
      {p.error ? <Aviso nivel="erro">{t('supj_fail_reason', { detail: p.error.message })}</Aviso> : null}
      <div className="dlg-row dlg-mt">
        {p.enabled
          ? <Botao onClick={() => host.disable(p.key)}>{t('sup_btn_disable')}</Botao>
          : <Botao variante="primary" onClick={() => host.enable(p.key, p.grants.length ? p.grants : p.suggested)}>{t('sup_btn_enable')}</Botao>}
        {p.enabled && !live && p.state !== 'connecting' ? <Botao onClick={() => void host.connect(p.key)}>{t(p.state === 'incompatible' ? 'supj_btn_reactivate' : 'supj_ext_connect')}</Botao> : null}
        {p.enabled && (live || p.state === 'connecting' || p.state === 'reconnecting') ? <Botao onClick={() => host.disconnect(p.key)}>{t('supj_ext_disconnect')}</Botao> : null}
        <Botao aria-expanded={panel === 'perms'} onClick={() => setPanel((c) => (c === 'perms' ? null : 'perms'))}>{t('supj_btn_perms')}</Botao>
        <Botao aria-expanded={panel === 'log'} onClick={() => setPanel((c) => (c === 'log' ? null : 'log'))}>{t('sup_btn_log')}</Botao>
        {!p.builtin ? <Botao onClick={() => host.remove(p.key)}>{t('supj_ext_remove')}</Botao> : null}
      </div>
      {panel === 'perms' ? <SupplementGrants requested={requested} granted={p.grants} onApply={async (g) => { host.setGrants(p.key, g as Capability[]); return null; }} /> : null}
      {panel === 'log' ? <SupplementLog log={log} pluginId={p.key} /> : null}
    </section>
  );
}
