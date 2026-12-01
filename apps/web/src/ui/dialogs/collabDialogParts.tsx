import type { CSSProperties, ReactElement } from 'react';
import type { CollabLinkRole, CollabRole, ShareLinkConfig } from '@hestia/model';
import { collabManager } from '../../collab/session.ts';
import { buildEmailShareUrl, buildWhatsAppShareUrl } from '../../collab/tokens.ts';
import type { useT } from '../../editor/i18n.ts';
import { CollabQrCode } from '../collab/CollabQrCode.tsx';
import { Botao, Lista } from '../kit/index.ts';
import './kitMigrados.css';

export type TFunc = ReturnType<typeof useT>['t'];

export const CARD: CSSProperties = { border: '1px solid var(--line)', borderRadius: 3, padding: 8, background: 'var(--sheet)' };
export const ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
export const COL: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 };
export const FIELD: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 };
export const LBL: CSSProperties = { fontSize: 11.5, color: 'var(--fg-soft)' };
export const ALERT: CSSProperties = { color: 'var(--danger)', border: '1px solid var(--danger)', borderRadius: 3, padding: '6px 10px', fontSize: 12 };
export const HIGHLIGHT: CSSProperties = { ...CARD, borderColor: 'var(--accent)', background: 'var(--accent-soft)' };

export const roleLabel = (role: CollabRole, t: TFunc): string =>
  role === 'host' ? t('collab_role_host') : role === 'editor' ? t('collab_role_editor') : t('collab_role_viewer');

export function PendingRequestsCard({ requests, t }: {
  requests: ReadonlyArray<{ peerId: string; name: string; requestedRole: CollabLinkRole }>;
  t: TFunc;
}): ReactElement {
  return (
    <div className="collab-pending">
      <strong className="collab-pending-title">{t('collab_pending_title', { n: requests.length })}</strong>
      {requests.map((req) => (
        <div key={req.peerId} className="collab-pending-row">
          <strong className="collab-link-name">{req.name}</strong>
          <span className="hint collab-hint">
            {t('collab_pending_asked', { role: roleLabel(req.requestedRole, t) })}
          </span>
          <span className="kit-grow" />
          <Botao variante="small" onClick={() => collabManager.approveJoin(req.peerId, 'viewer')}>
            {t('collab_accept_viewer')}
          </Botao>
          <Botao variante="primary" onClick={() => collabManager.approveJoin(req.peerId, 'editor')}>
            {t('collab_accept_editor')}
          </Botao>
          <Botao variante="danger" onClick={() => collabManager.denyJoin(req.peerId)}>
            {t('collab_deny')}
          </Botao>
        </div>
      ))}
    </div>
  );
}

export function ShareLinkCard({ link, projectName, copiedId, qrLinkId, onCopy, onToggleQr, t }: {
  link: ShareLinkConfig;
  projectName: string;
  copiedId: string | null;
  qrLinkId: string | null;
  onCopy: (id: string, url: string) => void;
  onToggleQr: (id: string) => void;
  t: TFunc;
}): ReactElement {
  const url = collabManager.getShareUrl(link);
  const qrOpen = qrLinkId === link.id;
  return (
    <div className={link.revoked ? 'collab-share recusado' : 'collab-share'}>
      <div className={link.revoked ? 'collab-share-head recuado' : 'collab-share-head ativo'}>
        <strong className="collab-link-name">{link.label || roleLabel(link.role, t)}</strong>
        <Lista
          disabled={link.revoked}
          ariaLabel={roleLabel(link.role, t)}
          value={link.role}
          opcoes={[
            { valor: 'viewer', rotulo: t('collab_role_viewer') },
            { valor: 'editor', rotulo: t('collab_role_editor') },
          ]}
          onChange={(v) => collabManager.updateLinkRole(link.id, v as CollabLinkRole)}
        />
        {link.revoked ? <span className="badge collab-badge-danger">{t('collab_revoked_badge')}</span> : null}
        <span className="kit-grow" />
        {!link.revoked ? (
          <Botao variante="danger" onClick={() => collabManager.revokeLink(link.id)}>
            {t('collab_revoke')}
          </Botao>
        ) : null}
      </div>
      {!link.revoked ? (
        <>
          <div className="collab-share-row">
            <input
              className="input collab-share-url"
              readOnly
              value={url}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Botao variante="small" onClick={() => onCopy(link.id, url)}>
              {copiedId === link.id ? t('collab_copied') : t('collab_copy_link')}
            </Botao>
            <a className="btn small" href={buildWhatsAppShareUrl(url, projectName, link.role)} target="_blank" rel="noreferrer">{t('collab_whatsapp')}</a>
            <a className="btn small" href={buildEmailShareUrl(url, projectName, link.role)}>{t('collab_email')}</a>
            <Botao variante={qrOpen ? 'primary' : 'small'} onClick={() => onToggleQr(link.id)}>{t('collab_qr_toggle')}</Botao>
          </div>
          {qrOpen ? <div className="collab-qr"><CollabQrCode value={url} /></div> : null}
        </>
      ) : null}
    </div>
  );
}
