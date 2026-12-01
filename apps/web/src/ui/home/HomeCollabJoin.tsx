import { useState, type ReactElement } from 'react';
import { collabManager, useCollab } from '../../collab/session.ts';
import { parseInviteInput } from '../../collab/tokens.ts';
import { isRtcOfferCode } from '../../collab/webrtc.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import { Aviso, LinhaCampo, Rodape } from '../kit/index.ts';
import '../dialogs/kitDialogos.css';
import { P2pErrorText } from '../dialogs/CollabP2pPanel.tsx';

interface HomeCollabJoinProps {
  onClose: () => void;
}

/**
 * Diálogo de entrada rápida em projeto colaborativo diretamente na tela inicial.
 */
export function HomeCollabJoin({ onClose }: HomeCollabJoinProps): ReactElement {
  const { t } = useT();
  const myName = useCollab((s) => s.myName);
  const [nameInput, setNameInput] = useState(myName);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const commitName = (next: string): void => {
    setNameInput(next);
    collabManager.setMyName(next);
  };

  const handleConnect = (): void => {
    if (isRtcOfferCode(joinInput)) {
      // O código de resposta aparece na aba "Entrar" do diálogo de colaboração, já dentro do editor.
      void collabManager.joinSessionP2p(joinInput, nameInput.trim() || undefined).then((answer) => {
        if (answer) useUi.setState({ tela: 'editor', dialog: 'collab', dialogArg: 'join' });
      });
      return;
    }
    const parsed = parseInviteInput(joinInput);
    if (!parsed) {
      setJoinError(t('collab_join_invalid'));
      return;
    }
    setJoinError(null);
    const name = nameInput.trim() || undefined;
    useUi.setState({ tela: 'editor' });
    void collabManager
      .joinSession({
        roomId: parsed.roomId,
        token: parsed.token,
        name,
        wsEndpoint: parsed.wsUrl,
      })
      .then((ok) => {
        if (!ok) useUi.setState({ dialog: 'collab', dialogArg: 'join' });
      });
  };

  return (
    <Dialog
      title={t('collab_join_title')}
      size="narrow"
      onClose={onClose}
      onSubmit={handleConnect}
      footer={
        <Rodape
          esquerda={<span className="badge kit-selo-exp">Experimental</span>}
          onCancelar={onClose}
          onOk={handleConnect}
          rotuloOk={t('collab_join_btn')}
        />
      }
    >
      <LinhaCampo rotulo={t('collab_your_name')}>{(id) => <input id={id} className="input wide" value={nameInput} onChange={(e) => commitName(e.target.value)} />}</LinhaCampo>
      <LinhaCampo rotulo={t('collab_join_input_label')}>
        {(id) => (
          <input
            id={id}
            className="input wide"
            data-autofocus
            placeholder={t('collab_join_input_placeholder')}
            value={joinInput}
            onChange={(e) => {
              setJoinInput(e.target.value);
              setJoinError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleConnect();
              }
            }}
          />
        )}
      </LinhaCampo>
      {joinError ? <Aviso nivel="erro">{joinError}</Aviso> : null}
      <P2pErrorText t={t} />
    </Dialog>
  );
}
