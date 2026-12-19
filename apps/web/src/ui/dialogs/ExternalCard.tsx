import { useState, type ReactElement } from 'react';
import type { Capability, PluginHost, PluginView } from '@hestia/plugin-api';
import { useT, type Dict } from '../../editor/i18n.ts';
import { stateHelp, stateLabel } from '../../plugins/pluginLabels.ts';
import type { ManagerState } from '../../plugins/supManage.ts';
import { Aviso, Botao, Dica, Secao } from '../kit/index.ts';
import { Icon } from '../Icon.tsx';
import { SupplementGrants } from './SupplementGrants.tsx';
import { SupplementLog } from './SupplementLog.tsx';
import { capIcon, useCapLabel } from './SupplementReview.tsx';
import type { PluginLog } from '../../plugins/pluginLog.ts';

interface RowProps {
  p: PluginView;
  state: ManagerState;
  host: PluginHost;
  selected?: boolean;
  onSelect: () => void;
}

/** Linha densa de um suplemento de processo externo no gerenciador unificado. */
export function ExternalRow({ p, state, host, selected = false, onSelect }: RowProps): ReactElement {
  const { t, lang } = useT();
  const name = p.manifest?.name ?? p.label;
  return (
    <div className={`sup-row${selected ? ' is-selected' : ''}`}>
      <button type="button" className="sup-row-open" onClick={onSelect} aria-expanded={selected} aria-label={`${name} — ${t('sup_details_open')}`}>
        <span className="sup-row-icon"><Icon name="connection" size={28} /></span>
        <span className="sup-row-text">
          <span className="sup-row-title">
            <span className="sup-row-name">{name}</span>
            {p.manifest ? <span className="sup-row-ver">{p.manifest.version}</span> : null}
            <span className="sup-badge">{t('sup_runtime_external')}</span>
          </span>
          <span className="sup-row-meta">{t('supj_ext_conn', { state: stateLabel(p.state, lang) })}</span>
          <span className="sup-row-desc">{p.manifest?.description ?? t('supj_ext_local', { addr: `${p.endpoint.host}:${p.endpoint.port}` })}</span>
        </span>
      </button>
      <span className="sup-row-end">
        <span role="status" data-state={state} className="sup-state">● {t(`sup_state_${state}` as keyof Dict)}</span>
        {p.enabled
          ? <Botao onClick={() => host.disable(p.key)}>{t('sup_btn_disable')}</Botao>
          : <Botao variante="primary" onClick={() => host.enable(p.key, p.grants.length ? p.grants : p.suggested)}>{t('sup_btn_enable')}</Botao>}
      </span>
    </div>
  );
}

interface DetailProps {
  p: PluginView;
  state: ManagerState;
  host: PluginHost;
  log: PluginLog;
  onBack?: () => void;
}

/**
 * Detalhes de um suplemento de PROCESSO EXTERNO ("Ferramentas externas") no gerenciador unificado: o mesmo estado,
 * versão, permissões e ações do painel de pacote. A conexão continua sendo feita pelo `PluginHost`; o Hestia só se
 * conecta a programas que o usuário já abriu neste computador (endereço local).
 */
export function ExternalDetail({ p, state, host, log, onBack }: DetailProps): ReactElement {
  const { t, lang } = useT();
  const capLabel = useCapLabel();
  const [panel, setPanel] = useState<'perms' | 'log' | null>(null);
  const name = p.manifest?.name ?? p.label;
  const requested: Capability[] = p.manifest ? p.manifest.capabilities : p.suggested;
  const live = p.state === 'connected';
  return (
    <section className="sup-detail sup-external-detail" aria-label={name}>
      <div className="sup-detail-head">
        {onBack ? (
          <Botao variante="icon" icone="chevron" aria-label={t('sup_details_back')} title={t('sup_details_back')} onClick={onBack} />
        ) : null}
        <div className="sup-detail-title">
          <h3>{name}</h3>
          <div className="sup-detail-sub">
            <span role="status" data-state={state} className="sup-state">● {t(`sup_state_${state}` as keyof Dict)}</span>
            {p.manifest ? <span>{t('sup_detail_version', { version: p.manifest.version })}</span> : null}
          </div>
        </div>
      </div>
      <div className="sup-detail-art"><Icon name="connection" size={64} /></div>
      <div className="sup-meta-row">
        <span>{t('sup_runtime_external')}</span>
        <span>{t('supj_ext_conn', { state: stateLabel(p.state, lang) })}</span>
        <span>{t('supj_ext_local', { addr: `${p.endpoint.host}:${p.endpoint.port}` })}</span>
      </div>
      {p.manifest?.description ? <p className="sup-detail-desc">{p.manifest.description}</p> : null}
      <p className="sup-detail-desc">{stateHelp(p.state, lang, !!p.error)}</p>
      {p.error ? <Aviso nivel="erro">{t('supj_fail_reason', { detail: p.error.message })}</Aviso> : null}
      <Secao titulo={t('supj_perm_title')}>
        {requested.length === 0 ? <Dica>{t('supj_perm_none')}</Dica> : (
          <ul className="sup-detail-perms">
            {requested.map((cap) => (
              <li key={cap}>
                <Icon name={capIcon(cap)} size={14} />
                <span>{capLabel(cap)}</span>
                {p.grants.includes(cap)
                  ? <span className="sup-perm-granted">{t('sup_review_granted')}</span>
                  : <span className="sup-perm-not-granted">{t('sup_review_not_granted')}</span>}
              </li>
            ))}
          </ul>
        )}
      </Secao>
      <div className="sup-detail-actions">
        {p.enabled
          ? <Botao variante="primary" onClick={() => host.disable(p.key)}>{t('sup_btn_disable')}</Botao>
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

/** Compatibilidade com o nome anterior. */
export const ExternalCard = ExternalDetail;
