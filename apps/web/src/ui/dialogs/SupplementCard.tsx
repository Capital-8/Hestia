import { useId, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import type { SupplementRow, SupplementRuntime } from '../../plugins/supRuntime.ts';
import { Aviso, Botao, Dica } from '../kit/index.ts';
import { SupplementData } from './SupplementData.tsx';
import { SupplementGrants } from './SupplementGrants.tsx';
import { SupplementLog } from './SupplementLog.tsx';
import './kitMigrados.css';

export const STATE_COLOR: Record<string, string> = { active: 'var(--ok)', failed: 'var(--danger)', 'needs-grant': 'var(--warn)', installed: 'var(--warn)', disabled: 'var(--fg-faint)' };

type Panel = 'perms' | 'log' | 'data' | null;

interface Props {
  r: SupplementRow;
  rt: SupplementRuntime;
  onReview: () => void;
  onContent: () => void;
  onUpdate: () => void;
  /** Motivo do bloqueio no catálogo (quando o índice já foi lido nesta sessão). */
  blockedReason?: string | null;
}

/**
 * Cartão de um suplemento de pacote no gerenciador: estado, versão, runtime, autor, aviso de pacote sem assinatura,
 * motivo da falha com Reativar, e painéis de permissões, log e dados. Tudo alcançável pelo teclado (botões com
 * `aria-expanded`/`aria-controls`).
 */
export function SupplementCard({ r, rt, onReview, onContent, onUpdate, blockedReason }: Props): ReactElement {
  const { t } = useT();
  const uid = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const [confirmar, setConfirmar] = useState(false);
  const toggle = (p: Exclude<Panel, null>): void => setPanel((cur) => (cur === p ? null : p));
  const tab = (p: Exclude<Panel, null>, label: keyof Dict): ReactElement => (
    <Botao aria-expanded={panel === p} aria-controls={`${uid}-${p}`} onClick={() => toggle(p)}>{t(label)}</Botao>
  );
  const hasContent = r.state === 'active' && r.grants.some((g) => g === 'content.families' || g === 'content.materials');
  return (
    <section className="prow-card sup-card" aria-label={r.name}>
      <div className="sup-card-head">
        <strong>{r.name}</strong>
        <span className="kit-dica">{r.version} · {t(`sup_runtime_${r.runtime}` as keyof Dict)}{r.author ? ` · ${t('supj_by', { author: r.author })}` : ''}</span>
        <span role="status" data-state={r.state} className="sup-state">● {t(`sup_state_${r.state}` as keyof Dict)}</span>
      </div>
      <Dica>{r.id}</Dica>
      {r.description ? <div>{r.description}</div> : null}
      <p role="note" className="kit-dica sup-warn">{t(r.source === 'folder' ? 'supj_badge_folder' : 'supj_badge_unsigned')}</p>
      {r.state === 'failed' ? (
        <Aviso nivel="erro">
          {t('supj_fail_reason', { detail: r.detail ?? '?' })}
          <Dica>{t('supj_fail_hint')}</Dica>
        </Aviso>
      ) : null}
      {r.state === 'needs-grant' ? <Aviso nivel="aviso">{t('supj_needs_grant_hint')}</Aviso> : null}
      {blockedReason ? <Aviso nivel="aviso"><strong>{t('supc_blocked_title')}: </strong>{t('supc_blocked_reason', { reason: blockedReason })}</Aviso> : null}
      <div className="sup-actions">
        {r.state === 'failed' ? <Botao variante="primary" onClick={() => void rt.setEnabled(r.id, true)}>{t('supj_btn_reactivate')}</Botao> : null}
        {r.state === 'needs-grant' || r.state === 'installed' ? <Botao onClick={onReview}>{t('sup_btn_review')}</Botao> : null}
        {r.enabled && r.state !== 'disabled' && r.state !== 'failed'
          ? <Botao onClick={() => void rt.setEnabled(r.id, false)}>{t('sup_btn_disable')}</Botao>
          : r.state !== 'failed' ? <Botao onClick={() => void rt.setEnabled(r.id, true)}>{t('sup_btn_enable')}</Botao> : null}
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
