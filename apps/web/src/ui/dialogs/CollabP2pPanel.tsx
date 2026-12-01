import { useState, type ReactElement } from 'react';
import type { CollabLinkRole } from '@hestia/model';
import { collabManager, useCollab } from '../../collab/session.ts';
import { Aviso, Botao, Dica, Lista, Secao, Segmentado } from '../kit/index.ts';
import type { TFunc } from './collabDialogParts.tsx';

export type P2pHostMode = 'lan' | 'p2p';

/** Copia texto para a área de transferência (sem falhar quando a API não existe). */
function copyText(text: string): void { void navigator.clipboard?.writeText(text); }

/** Botão "Copiar" com confirmação temporária. */
function CopyButton({ text, t }: { text: string; t: TFunc }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <Botao variante="small" onClick={() => { copyText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }}>
      {copied ? t('collab_p2p_copied') : t('collab_p2p_copy')}
    </Botao>
  );
}

/** Seletor "Rede local / IP" x "P2P". */
export function P2pModeSelect({ value, disabled, onChange, t }: { value: P2pHostMode; disabled: boolean; onChange: (m: P2pHostMode) => void; t: TFunc }): ReactElement {
  return (
    <Segmentado
      ariaLabel={t('collab_p2p_title')}
      value={value}
      disabled={disabled}
      onChange={onChange}
      opcoes={[
        { valor: 'lan', rotulo: t('collab_mode_lan') },
        { valor: 'p2p', rotulo: t('collab_mode_p2p') },
      ]}
    />
  );
}

/** Mensagem de erro P2P (código inválido ou falha de conexão). */
export function P2pErrorText({ t }: { t: TFunc }): ReactElement | null {
  const err = useCollab((s) => s.p2pError);
  return err ? <Aviso nivel="erro">{t(err)}</Aviso> : null;
}

/** Aviso permanente sobre redes restritas (CGNAT / firewall). */
export function P2pRestrictedWarning({ t }: { t: TFunc }): ReactElement {
  return <Dica>{t('collab_p2p_restricted_warning')}</Dica>;
}

function InviteCard({ inviteId, code, label, status, t }: { inviteId: string; code: string; label: string; status: 'waiting' | 'connected'; t: TFunc }): ReactElement {
  const [answer, setAnswer] = useState('');
  return (
    <div className="dlg-card dlg-col">
      <div className="dlg-row">
        <strong className="dlg-small">{label}</strong>
        <span className="badge">{status === 'connected' ? t('collab_p2p_connected') : t('collab_p2p_waiting_answer')}</span>
      </div>
      <label className="dlg-col-4">
        <span className="dlg-small dlg-muted">{t('collab_p2p_offer_label')}</span>
        <div className="dlg-row">
          <textarea className="input wide dlg-grow dlg-mono dlg-small" readOnly rows={3} value={code} onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={code} t={t} />
        </div>
      </label>
      {status === 'waiting' ? (
        <label className="dlg-col-4">
          <span className="dlg-small dlg-muted">{t('collab_p2p_answer_label')}</span>
          <div className="dlg-row">
            <input className="input wide dlg-grow" value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <Botao variante="primary" disabled={!answer.trim()} onClick={() => void collabManager.acceptP2pAnswer(inviteId, answer.trim())}>{t('collab_p2p_connect')}</Botao>
          </div>
        </label>
      ) : null}
    </div>
  );
}

/** Painel do anfitrião P2P: escolher papel, gerar convite, copiar o código e colar a resposta do convidado. */
export function P2pHostPanel({ t }: { t: TFunc }): ReactElement {
  const invites = useCollab((s) => s.p2pInvites);
  const [role, setRole] = useState<CollabLinkRole>('editor');
  return (
    <Secao titulo={t('collab_p2p_title')}>
      <div className="dlg-col">
        <Dica>{t('collab_p2p_intro')}</Dica>
        <div className="dlg-row">
          <Lista
            ariaLabel={t('collab_role_editor')}
            value={role}
            onChange={(v) => setRole(v as CollabLinkRole)}
            opcoes={[
              { valor: 'viewer', rotulo: t('collab_role_viewer') },
              { valor: 'editor', rotulo: t('collab_role_editor') },
            ]}
          />
          <Botao variante="primary" onClick={() => void collabManager.createP2pInvite(role)}>{t('collab_p2p_generate')}</Botao>
        </div>
        <P2pErrorText t={t} />
        {invites.map((inv) => <InviteCard key={inv.inviteId} inviteId={inv.inviteId} code={inv.code} label={inv.label} status={inv.status} t={t} />)}
      </div>
    </Secao>
  );
}

/** Código de resposta do convidado P2P, com botão Copiar e mensagem de espera. */
export function P2pGuestAnswer({ t }: { t: TFunc }): ReactElement | null {
  const code = useCollab((s) => s.p2pAnswerCode);
  const approval = useCollab((s) => s.approvalStatus);
  if (!code || approval === 'approved') return null;
  return (
    <div className="dlg-card dlg-col">
      <label className="dlg-col-4">
        <span className="dlg-small dlg-muted">{t('collab_p2p_guest_answer_label')}</span>
        <div className="dlg-row">
          <textarea className="input wide dlg-grow dlg-mono dlg-small" readOnly rows={3} value={code} onFocus={(e) => e.currentTarget.select()} />
          <CopyButton text={code} t={t} />
        </div>
      </label>
      <span className="dlg-small dlg-muted">{t('collab_p2p_guest_waiting')}</span>
    </div>
  );
}
