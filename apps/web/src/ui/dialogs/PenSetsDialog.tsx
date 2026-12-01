import { useState, type ReactElement } from 'react';
import { PEN_SETS, type UserPenSet } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { applyPenSet, deleteUserPenSet, renameUserPenSet, saveCurrentAsPenSet } from '../../editor/penSetActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Aviso, Botao, Dica, Rodape, Secao } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { conjuntosDoUsuario, emUso, nomeValido, paredeCortada } from './penSetsLogic.ts';
import './kitMigrados.css';

/**
 * Conjuntos de penas prontos (estilo de prancha, regra 5): lista os pacotes embutidos com amostra da espessura de corte
 * da parede em 1:100 e, abaixo, os conjuntos do usuário (salvar o ajuste atual, aplicar, renomear e excluir). Aplicar
 * copia os valores para o projeto num passo de desfazer; a janela continua aberta e "Em uso" acompanha o projeto.
 */
export function PenSetsDialog(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const atual = emUso(p);
  const doUsuario = conjuntosDoUsuario(p);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');
  const [newName, setNewName] = useState('');
  const fecharAgora = (): void => useUi.setState({ dialog: null, dialogArg: null });
  // Esc e o ✕ cancelam a renomeação em curso antes de fechar a janela.
  const close = (): void => {
    if (renaming !== null) {
      setRenaming(null);
      return;
    }
    fecharAgora();
  };
  const aplicar = (id: string): void => setError(applyPenSet(editor.store, id).error);
  const iniciarRenomear = (set: UserPenSet): void => {
    setRenaming(set.id);
    setRenameName(set.name);
  };
  const confirmarRenomear = (id: string): void => {
    const r = renameUserPenSet(editor.store, id, renameName);
    setError(r.error);
    if (r.ok) setRenaming(null);
  };
  const excluir = (set: UserPenSet): void => {
    if (!window.confirm(t('pens_dlg_delete_confirm', { name: set.name }))) return;
    setError(deleteUserPenSet(editor.store, set.id).error);
  };
  const salvar = (): void => {
    const r = saveCurrentAsPenSet(editor.store, newName);
    setError(r.error);
    if (r.ok) setNewName('');
  };
  const cartaoDoUsuario = (set: UserPenSet): ReactElement => (
    <div key={set.id} className={atual === set.id ? 'pens-card atual' : 'pens-card'}>
      <div className="pens-card-head">
        {renaming === set.id ? (
          <>
            <input
              className="input pens-input"
              aria-label={t('pens_dlg_rename')}
              value={renameName}
              autoFocus
              onChange={(e) => setRenameName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (nomeValido(renameName)) confirmarRenomear(set.id);
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setRenaming(null);
                }
              }}
            />
            <Botao variante="primary" disabled={!nomeValido(renameName)} onClick={() => confirmarRenomear(set.id)}>{t('pens_dlg_rename_ok')}</Botao>
            <Botao onClick={() => setRenaming(null)}>{t('pens_dlg_cancel')}</Botao>
          </>
        ) : (
          <>
            <strong>{set.name}</strong>
            {atual === set.id ? <span className="badge">{t('pens_dlg_in_use')}</span> : null}
            <span className="kit-grow" />
            <Botao variante="primary" onClick={() => aplicar(set.id)}>{t('pens_dlg_apply')}</Botao>
            <Botao onClick={() => iniciarRenomear(set)}>{t('pens_dlg_rename')}</Botao>
            <Botao onClick={() => excluir(set)}>{t('pens_dlg_delete')}</Botao>
          </>
        )}
      </div>
      <p className="pens-card-note">{t('pens_dlg_wall_cut', { value: paredeCortada(set, 100, lang) })}</p>
    </div>
  );
  return (
    <Dialog
      title={t('pens_dlg_title')}
      onClose={close}
      size="mid"
      footer={<Rodape
        esquerda={<Botao onClick={() => useUi.setState({ dialog: 'lineWeights', dialogArg: null })}>{t('pens_dlg_edit_weights')}</Botao>}
        onFechar={fecharAgora}
      />}
    >
      {atual === null ? <div className="pens-custom"><span className="badge">{t('pens_dlg_custom')}</span></div> : null}
      <div className="km-col">
        {PEN_SETS.map((set) => (
          <div key={set.id} className={atual === set.id ? 'pens-card atual' : 'pens-card'}>
            <div className="pens-card-head-baseline">
              <strong>{t(set.nameKey as keyof Dict)}</strong>
              {atual === set.id ? <span className="badge">{t('pens_dlg_in_use')}</span> : null}
              <span className="kit-grow" />
              <Botao variante="primary" onClick={() => aplicar(set.id)}>{t('pens_dlg_apply')}</Botao>
            </div>
            <Dica>{t(set.descKey as keyof Dict)}</Dica>
            <p className="pens-card-note">{t('pens_dlg_wall_cut', { value: paredeCortada(set, 100, lang) })}</p>
          </div>
        ))}
      </div>

      <Secao titulo={t('pens_dlg_mine')}>
        {doUsuario.length === 0 ? <Dica>{t('pens_dlg_mine_empty')}</Dica> : null}
        <div className="km-col">
          {doUsuario.map(cartaoDoUsuario)}
        </div>
        <div className="pens-new-row">
          <input
            className="input pens-input"
            aria-label={t('pens_dlg_name_placeholder')}
            placeholder={t('pens_dlg_name_placeholder')}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && nomeValido(newName)) {
                e.preventDefault();
                salvar();
              }
            }}
          />
          <Botao disabled={!nomeValido(newName)} onClick={salvar}>{t('pens_dlg_save_current')}</Botao>
        </div>
      </Secao>
      {error ? <Aviso nivel="erro">{error}</Aviso> : null}
    </Dialog>
  );
}
