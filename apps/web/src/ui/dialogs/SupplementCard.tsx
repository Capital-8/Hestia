import { useId, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import type { SupplementRow, SupplementRuntime } from '../../plugins/supRuntime.ts';
import { Icon } from '../Icon.tsx';
import { Aviso, Botao, Dica, Secao } from '../kit/index.ts';
import { SupplementData } from './SupplementData.tsx';
import { SupplementGrants } from './SupplementGrants.tsx';
import { SupplementLog } from './SupplementLog.tsx';
import { capIcon, useCapLabel } from './SupplementReview.tsx';

export const STATE_COLOR: Record<string, string> = { active: 'var(--ok)', failed: 'var(--danger)', 'needs-grant': 'var(--warn)', installed: 'var(--warn)', disabled: 'var(--fg-faint)' };

type Panel = 'perms' | 'log' | 'data' | null;

interface Props {
  r: SupplementRow;
  rt: SupplementRuntime;
  selected?: boolean;
  onSelect: () => void;
  onReview: () => void;
  onContent: () => void;
  onUpdate: () => void;
  /** Motivo do bloqueio no catálogo (quando o índice já foi lido nesta sessão). */
  blockedReason?: string | null;
}

function RowBadge({ r }: { r: SupplementRow }): ReactElement {
  const { t } = useT();
  return (
    <span className="sup-badge warn">
      <span className="sup-dot" aria-hidden="true" />
      {t(r.source === 'folder' ? 'sup_badge_folder_short' : 'sup_badge_unsigned_short')}
    </span>
  );
}

function stateText(state: SupplementRow['state']): keyof Dict {
  return `sup_state_${state}` as keyof Dict;
}

/** Linha densa de um suplemento instalado (64 px): ícone, nome/versão, selo, autor, descrição em uma linha e ação. */
export function SupplementCard({ r, rt, selected = false, onSelect, onReview }: Props): ReactElement {
  const { t } = useT();
  const acao = r.state === 'failed'
    ? <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, true)}>{t('supj_btn_reactivate')}</Botao>
    : r.state === 'needs-grant' || r.state === 'installed'
      ? <Botao variante="primary" onClick={onReview}>{t('sup_btn_enable')}</Botao>
      : r.enabled && r.state !== 'disabled'
        ? <Botao onClick={() => void rt.setEnabled(r.id, false)}>{t('sup_btn_disable')}</Botao>
        : <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, true)}>{t('sup_btn_enable')}</Botao>;
  return (
    <div className={`sup-row${selected ? ' is-selected' : ''}`}>
      <button type="button" className="sup-row-open" onClick={onSelect} aria-expanded={selected} aria-label={`${r.name} — ${t('sup_details_open')}`}>
        <span className="sup-row-icon"><Icon name={r.runtime === 'declarative' ? 'component' : 'file'} size={28} /></span>
        <span className="sup-row-text">
          <span className="sup-row-title">
            <span className="sup-row-name">{r.name}</span>
            <span className="sup-row-ver">{r.version}</span>
            <RowBadge r={r} />
          </span>
          <span className="sup-row-meta">{r.author ? t('supj_by', { author: r.author }) : t(`sup_runtime_${r.runtime}` as keyof Dict)}</span>
          <span className="sup-row-desc">{r.description ?? r.id}</span>
        </span>
      </button>
      <span className="sup-row-end">
        <span role="status" data-state={r.state} className="sup-state">● {t(stateText(r.state))}</span>
        {acao}
      </span>
    </div>
  );
}

interface DetailProps {
  r: SupplementRow;
  rt: SupplementRuntime;
  onReview: () => void;
  onContent: () => void;
  onUpdate: () => void;
  onBack?: () => void;
  blockedReason?: string | null;
}

/** Painel de detalhes de um suplemento instalado: dados completos, permissões e todas as ações existentes. */
export function SupplementDetail({ r, rt, onReview, onContent, onUpdate, onBack, blockedReason }: DetailProps): ReactElement {
  const { t } = useT();
  const capLabel = useCapLabel();
  const uid = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const [confirmar, setConfirmar] = useState(false);
  const toggle = (p: Exclude<Panel, null>): void => setPanel((cur) => (cur === p ? null : p));
  const tab = (p: Exclude<Panel, null>, label: keyof Dict): ReactElement => (
    <Botao aria-expanded={panel === p} aria-controls={`${uid}-${p}`} onClick={() => toggle(p)}>{t(label)}</Botao>
  );
  const hasContent = r.state === 'active' && r.grants.some((g) => g === 'content.families' || g === 'content.materials');
  const revisar = r.state === 'needs-grant' || r.state === 'installed';
  const principal = r.state === 'failed'
    ? <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, true)}>{t('supj_btn_reactivate')}</Botao>
    : revisar
      ? <Botao variante="primary" onClick={onReview}>{t('sup_btn_review')}</Botao>
      : r.enabled && r.state !== 'disabled'
        ? <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, false)}>{t('sup_btn_disable')}</Botao>
        : <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, true)}>{t('sup_btn_enable')}</Botao>;
  return (
    <section className="sup-detail sup-installed-detail" aria-label={r.name}>
      <div className="sup-detail-head">
        {onBack ? (
          <Botao variante="icon" icone="chevron" aria-label={t('sup_details_back')} title={t('sup_details_back')} onClick={onBack} />
        ) : null}
        <div className="sup-detail-title">
          <h3>{r.name}</h3>
          <div className="sup-detail-sub">
            <span role="status" data-state={r.state} className="sup-state">● {t(`sup_state_${r.state}` as keyof Dict)}</span>
            <span>{t('sup_detail_version', { version: r.version })}</span>
          </div>
        </div>
      </div>
      <div className="sup-detail-art"><Icon name={r.runtime === 'declarative' ? 'component' : 'file'} size={64} /></div>
      <div className="sup-meta-row">
        {r.author ? <span>{t('supj_by', { author: r.author })}</span> : null}
        <span>{t(`sup_runtime_${r.runtime}` as keyof Dict)}</span>
        <code className="sup-detail-code">{r.id}</code>
      </div>
      <p role="note" className="sup-warn-line">{t(r.source === 'folder' ? 'sup_warn_folder' : 'sup_warn_unsigned')}</p>
      {r.description ? <p className="sup-detail-desc">{r.description}</p> : null}
      {r.state === 'failed' ? (
        <Aviso nivel="erro">
          {t('supj_fail_reason', { detail: r.detail ?? '?' })}
          <Dica>{t('supj_fail_hint')}</Dica>
        </Aviso>
      ) : null}
      {r.state === 'needs-grant' ? <Aviso nivel="aviso">{t('supj_needs_grant_hint')}</Aviso> : null}
      {blockedReason ? <Aviso nivel="aviso"><strong>{t('supc_blocked_title')}: </strong>{t('supc_blocked_reason', { reason: blockedReason })}</Aviso> : null}
      <Secao titulo={t('supj_perm_title')}>
        {r.requested.length === 0 ? <Dica>{t('supj_perm_none')}</Dica> : (
          <ul className="sup-detail-perms">
            {r.requested.map((cap) => (
              <li key={cap}>
                <Icon name={capIcon(cap)} size={14} />
                <span>{capLabel(cap)}</span>
                {r.grants.includes(cap) ? <span className="sup-perm-granted">{t('sup_review_granted')}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Secao>
      <div className="sup-detail-actions">
        {principal}
        {revisar ? <Botao onClick={() => void rt.setEnabled(r.id, true)}>{t('sup_btn_enable')}</Botao> : null}
        {tab('perms', 'supj_btn_perms')}
        {tab('log', 'sup_btn_log')}
        {tab('data', 'supj_data_btn')}
        <Botao onClick={onUpdate}>{t('supj_btn_update')}</Botao>
        {hasContent ? <Botao onClick={onContent}>{t('sup_content_btn')}</Botao> : null}
        <Botao aria-expanded={confirmar} onClick={() => setConfirmar((c) => !c)}>{t('sup_btn_uninstall')}</Botao>
      </div>
      {confirmar ? (
        <div role="group" aria-label={t('supj_uninstall_title', { name: r.name })} className="sup-uninstall">
          <strong>{t('supj_uninstall_title', { name: r.name })}</strong>
          <p>{t('supj_uninstall_explain')}</p>
          <div className="sup-uninstall-actions">
            <Botao onClick={() => void rt.uninstall(r.id)}>{t('sup_btn_confirm_uninstall')}</Botao>
            <Botao variante="primary" onClick={() => setConfirmar(false)}>{t('supj_btn_cancel')}</Botao>
          </div>
        </div>
      ) : null}
      <div id={`${uid}-perms`} hidden={panel !== 'perms'}>
        {panel === 'perms' ? <SupplementGrants requested={r.requested} granted={r.grants} onApply={async (g) => {
          const res = await rt.setGrants(r.id, g);
          return res.ok ? null : t('sup_err_activate', { detail: res.detail ?? res.code });
        }} /> : null}
      </div>
      <div id={`${uid}-log`} hidden={panel !== 'log'}>{panel === 'log' ? <SupplementLog log={rt.log} pluginId={r.id} /> : null}</div>
      <div id={`${uid}-data`} hidden={panel !== 'data'}>{panel === 'data' ? <SupplementData read={() => rt.dataSpace(r.id)} schema={r.dataSchema} /> : null}</div>
    </section>
  );
}
