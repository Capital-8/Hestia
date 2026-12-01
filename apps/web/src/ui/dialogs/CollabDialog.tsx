import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import type { CollabLinkRole, CollabPeer, CollabPresence } from '@hestia/model';
import { collabManager, useCollab } from '../../collab/session.ts';
import { parseInviteInput } from '../../collab/tokens.ts';
import { isRtcOfferCode } from '../../collab/webrtc.ts';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Abas, Aviso, Botao, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { PendingRequestsCard, ShareLinkCard, roleLabel, type TFunc } from './collabDialogParts.tsx';
import { P2pErrorText, P2pGuestAnswer, P2pHostPanel, P2pModeSelect, P2pRestrictedWarning, type P2pHostMode } from './CollabP2pPanel.tsx';

type CollabTab = 'session' | 'join' | 'peers' | 'activity' | 'worksets';

const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
const resolveTab = (arg: string | null): CollabTab =>
  arg === 'join' || arg === 'peers' || arg === 'activity' || arg === 'worksets' ? arg : 'session';

/** Cor vinda dos dados (presença do par), não uma cor fixa do tema. */
const corDeFundo = (cor: string): CSSProperties => ({ background: cor });
const corDoAutor = (cor: string): CSSProperties => ({ borderColor: cor, color: cor, fontWeight: 600 });

const viewLabel = (view: CollabPresence['view'], t: TFunc): string =>
  t(view === 'plan' ? 'collab_view_plan' : view === '3d' ? 'collab_view_3d' : view === 'section' ? 'collab_view_section' : view === 'sheet' ? 'collab_view_sheet' : 'collab_view_face');

const withArg = (text: string, value: string): string => (value && !text.includes(value) ? `${text}: ${value}` : text);

function formatError(err: string | null, approvalStatus: string, t: TFunc): string | null {
  if (approvalStatus === 'denied' || err === 'denied_by_host') return t('collab_denied_msg');
  if (!err) return null;
  if (err === 'locked_element') return t('collab_locked_error', { author: '—' });
  if (err === 'read_only') return t('collab_readonly_error');
  return err;
}

/**
 * Diálogo de colaboração em tempo real: sessão, fila de aprovação, links, entrada, participantes, atividade e bloqueios.
 */
export function CollabDialog(): ReactElement {
  const { t } = useT();
  const dialogArg = useUi((s) => s.dialogArg);
  const [tab, setTab] = useState<CollabTab>(() => resolveTab(dialogArg));

  const {
    mode, roomId, myPeerId, myName, myRole, hostName, links, peers, pendingRequests,
    approvalStatus, activity, followingPeerId, wsEndpoint, transportKind, syncStatus, lastError, lastConflict,
  } = useCollab();

  const [hostMode, setHostMode] = useState<P2pHostMode>('lan');
  const p2pActive = mode === 'off' ? hostMode === 'p2p' : transportKind === 'p2p';
  const [nameInput, setNameInput] = useState(myName);
  const [wsInput, setWsInput] = useState(wsEndpoint);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrLinkId, setQrLinkId] = useState<string | null>(null);

  useEffect(() => { if (dialogArg) setTab(resolveTab(dialogArg)); }, [dialogArg]);
  useEffect(() => { setNameInput(myName); }, [myName]);
  useEffect(() => { setWsInput(wsEndpoint); }, [wsEndpoint]);

  const projectName = editor.project.name;
  const errText = formatError(lastError, approvalStatus, t);
  const locks = collabManager.getAllLockedElements();
  const syncLabel = syncStatus === 'syncing' || syncStatus === 'reconnecting' ? t('collab_status_syncing') : syncStatus === 'error' ? t('collab_status_error') : t('collab_status_synced');
  const statusBadge = mode === 'host' ? t('collab_hosting_badge', { n: peers.length }) : myRole === 'viewer' ? t('collab_guest_viewer_badge') : t('collab_guest_editor_badge');

  const commitName = (next: string): void => { setNameInput(next); collabManager.setMyName(next); };
  const commitWs = (next: string): void => { setWsInput(next); collabManager.setWsEndpoint(next); };

  const handleCopy = (id: string, url: string): void => {
    void navigator.clipboard?.writeText(url);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
  };

  const handleJoin = async (): Promise<void> => {
    if (isRtcOfferCode(joinInput)) { await collabManager.joinSessionP2p(joinInput, nameInput.trim() || undefined); return; }
    const parsed = parseInviteInput(joinInput);
    if (!parsed) { setJoinError(t('collab_join_invalid')); return; }
    setJoinError(null);
    setJoining(true);
    try {
      const ok = await collabManager.joinSession({
        roomId: parsed.roomId,
        token: parsed.token,
        name: nameInput.trim() || undefined,
        wsEndpoint: parsed.wsUrl ?? (wsInput.trim() || undefined),
      });
      if (ok) setTab('session');
    } finally {
      setJoining(false);
    }
  };

  const peersCountLabel = pendingRequests.length > 0 ? `${peers.length} + ${pendingRequests.length}` : String(peers.length);
  const tabs: Array<{ id: CollabTab; rotulo: string }> = [
    { id: 'session', rotulo: t('collab_tab_session') },
    { id: 'join', rotulo: t('collab_tab_join') },
    { id: 'peers', rotulo: mode === 'off' ? t('collab_tab_peers') : `${t('collab_tab_peers')} (${peersCountLabel})` },
    { id: 'activity', rotulo: t('collab_tab_activity') },
    { id: 'worksets', rotulo: t('collab_tab_worksets') },
  ];

  const showPending = mode === 'host' && pendingRequests.length > 0;

  return (
    <Dialog
      title={t('collab_title')}
      sub={t('collab_sub')}
      size="wide"
      onClose={close}
      footer={
        <Rodape
          extras={mode !== 'off' ? <span className="badge">{syncLabel}</span> : undefined}
          onFechar={close}
        />
      }
    >
      {errText ? <Aviso nivel="erro">{errText}</Aviso> : null}

      {mode === 'guest' && approvalStatus === 'waiting' ? (
        <div className="dlg-card dlg-col" role="status">
          <strong className="dlg-small">{t('collab_waiting_title')}</strong>
          <span className="dlg-small dlg-muted">{t('collab_waiting_desc')}</span>
          <div>
            <Botao variante="danger" onClick={() => collabManager.stopSession()}>{t('collab_waiting_cancel')}</Botao>
          </div>
        </div>
      ) : null}

      <div className="dlg-row-nowrap dlg-mb">
        <div className="dlg-grow">
          <Abas
            ariaLabel={t('collab_title')}
            abas={tabs}
            ativa={tab}
            onChange={(id) => setTab(id as CollabTab)}
          >
            {tab === 'session' ? (
              <div className="dlg-col">
                {showPending ? <PendingRequestsCard requests={pendingRequests} t={t} /> : null}
                <Secao titulo={t('collab_tab_session')}>
                  <div className="dlg-mb"><P2pModeSelect value={p2pActive ? 'p2p' : 'lan'} disabled={mode !== 'off'} onChange={setHostMode} t={t} /></div>
                  <div className="dlg-cols-2">
                    <label className="dlg-col-4">
                      <span className="dlg-small dlg-muted">{t('collab_your_name')}</span>
                      <input className="input wide" value={nameInput} onChange={(e) => commitName(e.target.value)} />
                    </label>
                    <label className="dlg-col-4">
                      <span className="dlg-small dlg-muted">{t('collab_ws_url')}</span>
                      <input className="input wide" placeholder={t('collab_ws_placeholder')} value={wsInput} onChange={(e) => commitWs(e.target.value)} />
                      <span className="dlg-small dlg-muted">{t('collab_relay_hint')}</span>
                    </label>
                  </div>
                  <div className="dlg-row dlg-mt">
                    {mode === 'off' ? (
                      <Botao variante="primary" onClick={() => (hostMode === 'p2p' ? collabManager.startHostingP2p(nameInput.trim() || undefined) : collabManager.startHosting({ hostName: nameInput.trim() || undefined, wsEndpoint: wsInput.trim() || undefined }))}>
                        {t('collab_start_host')}
                      </Botao>
                    ) : (
                      <>
                        <span className="badge">{statusBadge}</span>
                        {roomId ? <span className="badge">{t('collab_room_id', { id: roomId })}</span> : null}
                        {hostName ? <span className="badge">{t('collab_host_label', { name: hostName })}</span> : null}
                        {myRole === 'viewer' ? <span className="badge dlg-badge-warn">{t('collab_readonly_banner')}</span> : null}
                        <span className="dlg-spacer" />
                        <Botao onClick={() => collabManager.requestSync()}>{t('collab_sync_now')}</Botao>
                        <Botao variante="danger" onClick={() => collabManager.stopSession()}>
                          {mode === 'host' ? t('collab_stop_session') : t('collab_leave_session')}
                        </Botao>
                      </>
                    )}
                  </div>
                </Secao>

                {p2pActive ? <P2pRestrictedWarning t={t} /> : null}
                {mode === 'host' && transportKind === 'p2p' ? <P2pHostPanel t={t} /> : null}
                {!p2pActive && (mode === 'host' || links.length > 0) ? (
                  <Secao titulo={t('collab_links_title')}>
                    {mode === 'host' ? (
                      <div className="dlg-row dlg-mb-sm">
                        <Botao variante="small" onClick={() => collabManager.createLink('viewer')}>{t('collab_new_link_viewer')}</Botao>
                        <Botao variante="primary" onClick={() => collabManager.createLink('editor')}>{t('collab_new_link_editor')}</Botao>
                      </div>
                    ) : null}
                    <div className="dlg-col">
                      {links.map((link) => (
                        <ShareLinkCard
                          key={link.id}
                          link={link}
                          projectName={projectName}
                          copiedId={copiedId}
                          qrLinkId={qrLinkId}
                          onCopy={handleCopy}
                          onToggleQr={(id) => setQrLinkId((cur) => (cur === id ? null : id))}
                          t={t}
                        />
                      ))}
                    </div>
                  </Secao>
                ) : null}
              </div>
            ) : null}

            {tab === 'join' ? (
              <Secao titulo={t('collab_join_title')}>
                <div className="dlg-col">
                  <label className="dlg-col-4">
                    <span className="dlg-small dlg-muted">{t('collab_your_name')}</span>
                    <input className="input wide" value={nameInput} onChange={(e) => commitName(e.target.value)} />
                  </label>
                  <label className="dlg-col-4">
                    <span className="dlg-small dlg-muted">{t('collab_join_input_label')}</span>
                    <input className="input wide" placeholder={t('collab_join_input_placeholder')} value={joinInput} onChange={(e) => { setJoinInput(e.target.value); setJoinError(null); }} />
                  </label>
                  <label className="dlg-col-4">
                    <span className="dlg-small dlg-muted">{t('collab_ws_url')}</span>
                    <input className="input wide" placeholder={t('collab_ws_placeholder')} value={wsInput} onChange={(e) => commitWs(e.target.value)} />
                  </label>
                  {joinError ? <Aviso nivel="erro">{joinError}</Aviso> : null}
                  <P2pErrorText t={t} />
                  <P2pGuestAnswer t={t} />
                  <div>
                    <Botao variante="primary" disabled={joining || !joinInput.trim()} onClick={() => void handleJoin()}>{t('collab_join_btn')}</Botao>
                  </div>
                </div>
              </Secao>
            ) : null}

            {tab === 'peers' ? (
              <div className="dlg-col">
                {showPending ? <PendingRequestsCard requests={pendingRequests} t={t} /> : null}
                {peers.length === 0 ? <Vazio>{t('collab_peers_empty')}</Vazio> : (
                  <div className="dlg-col">
                    {peers.map((peer: CollabPeer) => {
                      const isSelf = peer.id === myPeerId;
                      const isFollowing = followingPeerId === peer.id;
                      const selCount = peer.presence?.selection.length ?? 0;
                      return (
                        <div key={peer.id} className="dlg-card dlg-row">
                          <span className="dlg-dot" style={corDeFundo(peer.color)} />
                          <strong>{peer.name}</strong>
                          {isSelf ? <span className="badge">{t('collab_you_tag')}</span> : null}
                          <span className="badge">{roleLabel(peer.role, t)}</span>
                          <span className="dlg-small dlg-muted">
                            {peer.presence ? `${viewLabel(peer.presence.view, t)} · ${withArg(t('collab_selected_count', { count: selCount, n: selCount }), String(selCount))}` : '—'}
                          </span>
                          <span className="dlg-spacer" />
                          {!isSelf ? (
                            <Botao variante={isFollowing ? 'primary' : 'small'} onClick={() => collabManager.followPeer(isFollowing ? null : peer.id)}>
                              {isFollowing ? t('collab_unfollow') : t('collab_follow')}
                            </Botao>
                          ) : null}
                          {mode === 'host' && peer.role !== 'host' ? (
                            <>
                              <Lista
                                ariaLabel={roleLabel(peer.role, t)}
                                value={peer.role}
                                onChange={(v) => collabManager.setPeerRole(peer.id, v as CollabLinkRole)}
                                opcoes={[
                                  { valor: 'viewer', rotulo: t('collab_role_viewer') },
                                  { valor: 'editor', rotulo: t('collab_role_editor') },
                                ]}
                              />
                              <Botao variante="small" onClick={() => collabManager.handOverHost(peer.id)}>{t('collab_make_host')}</Botao>
                              <Botao variante="danger" onClick={() => collabManager.kickPeer(peer.id)}>{t('collab_kick')}</Botao>
                            </>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {tab === 'activity' ? (
              <div className="dlg-col">
                <div className="dlg-row">
                  <Botao variante="small" disabled={mode === 'off' || myRole === 'viewer'} onClick={() => collabManager.undo()}>
                    {t('collab_undo_mine')}
                  </Botao>
                </div>
                {lastConflict ? <Aviso nivel="erro">{t('collab_conflict_undo', { author: lastConflict.author || '—' })}</Aviso> : null}
                {activity.length === 0 ? <Vazio>{t('collab_activity_empty')}</Vazio> : (
                  <div className="dlg-col-4">
                    {[...activity].reverse().map((item) => (
                      <div key={item.id} className="dlg-card dlg-row">
                        <span className="badge" style={corDoAutor(item.authorColor)}>{item.authorName}</span>
                        <span className="dlg-grow dlg-ellipsis">{item.label}</span>
                        <span className="dlg-mono dlg-small dlg-muted">{new Date(item.timestamp).toLocaleTimeString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {tab === 'worksets' ? (
              <Secao titulo={t('collab_locks_title')}>
                {locks.length === 0 ? <Vazio>{t('collab_locks_empty')}</Vazio> : (
                  <div className="dlg-col">
                    {locks.map(({ elementId, peer }) => (
                      <div key={elementId} className="dlg-card dlg-row">
                        <span className="dlg-dot" style={corDeFundo(peer.color)} />
                        <span className="dlg-mono dlg-small">{elementId}</span>
                        <span className="dlg-spacer" />
                        <span className="dlg-small dlg-muted">
                          {withArg(t('collab_locked_by', { name: peer.name, author: peer.name }), peer.name)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Secao>
            ) : null}
          </Abas>
        </div>
        <span className="badge dlg-chip-warn">Experimental</span>
      </div>
    </Dialog>
  );
}
