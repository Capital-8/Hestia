import { useState, type ReactElement } from 'react';
import { STAMP_FIELD_NAME_MAX } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { addStampFieldAction, removeStampFieldAction, stampFieldUsage, updateStampFieldAction } from '../../editor/stampActions.ts';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoTexto, Dica } from '../kit/index.ts';

/** Linha "Novo campo": nome e botão; devolve o id criado. */
export function NewStampField({ idPrefix, onCreated }: { idPrefix: string; onCreated?: (id: string) => void }): ReactElement {
  const { t } = useT();
  const [name, setName] = useState('');
  const [nonce, setNonce] = useState(0);
  const [err, setErr] = useState('');
  const add = (typed: string): void => {
    if (!typed.trim()) return;
    const r = addStampFieldAction(editor.store, typed.trim().slice(0, STAMP_FIELD_NAME_MAX));
    if ('error' in r) return setErr(r.error);
    setErr('');
    setName('');
    setNonce((n) => n + 1);
    onCreated?.(r.id);
  };
  return (
    <>
      <div className="km-row pr29-newfield">
        <CampoTexto key={nonce} id={`${idPrefix}-new`} ariaLabel={t('carimbo_new_field')} placeholder={t('carimbo_new_field')} value={name} onChange={setName} onCommit={setName} />
        <Botao variante="small" disabled={!name.trim()} onClick={() => add(name)}>{t('carimbo_field_add')}</Botao>
      </div>
      {err ? <Aviso nivel="erro">{err}</Aviso> : null}
    </>
  );
}

type Pending = { kind: 'rename'; id: string; from: string; to: string } | { kind: 'delete'; id: string; from: string };

/**
 * Campos criados pelo usuário: nome, valor (nos dados da obra), criar, renomear e excluir. Renomear e excluir pedem
 * confirmação aqui mesmo (abrir outra janela descartaria o rascunho do editor de carimbo).
 */
export function StampFieldList({ idPrefix, withValues, onRemoved }: { idPrefix: string; withValues?: boolean; onRemoved?: (id: string) => void }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const fields = p.stampFields ?? [];
  const [pending, setPending] = useState<Pending | null>(null);
  const [nonce, setNonce] = useState(0);
  const [err, setErr] = useState('');
  const done = (error: string | null): void => {
    setErr(error ?? '');
    setPending(null);
    setNonce((n) => n + 1);
  };
  const confirm = (): void => {
    if (!pending) return;
    if (pending.kind === 'rename') return done(updateStampFieldAction(editor.store, pending.id, { name: pending.to }));
    const error = removeStampFieldAction(editor.store, pending.id);
    done(error);
    if (!error) onRemoved?.(pending.id);
  };
  return (
    <div className="pr29-fields">
      <Dica>{t('carimbo_fields_hint')}</Dica>
      {fields.map((f) => (
        <div className="pr29-field-row" key={f.id}>
          <CampoTexto key={`n${nonce}`} id={`${idPrefix}-name-${f.id}`} ariaLabel={t('carimbo_field_name')} value={f.name} onCommit={(v) => { if (v.trim() && v.trim() !== f.name) setPending({ kind: 'rename', id: f.id, from: f.name, to: v.trim() }); else setNonce((n) => n + 1); }} />
          {withValues ? <CampoTexto id={`${idPrefix}-value-${f.id}`} ariaLabel={`${t('carimbo_field_value')}: ${f.name}`} placeholder={t('carimbo_field_value')} value={f.value ?? ''} onCommit={(v) => done(updateStampFieldAction(editor.store, f.id, { value: v }))} /> : null}
          <Botao variante="small" aria-label={`${t('kit_excluir')}: ${f.name}`} onClick={() => setPending({ kind: 'delete', id: f.id, from: f.name })}>{t('kit_excluir')}</Botao>
        </div>
      ))}
      {pending ? (
        <div role="alertdialog" className="pr29-confirm">
          <Aviso nivel="aviso">
            {pending.kind === 'rename'
              ? t('carimbo_field_rename_ask', { from: pending.from, to: pending.to, n: stampFieldUsage(p, pending.id) })
              : t('carimbo_field_delete_ask', { name: pending.from, n: stampFieldUsage(p, pending.id) })}
          </Aviso>
          <div className="km-row">
            <Botao variante={pending.kind === 'delete' ? 'danger' : 'primary'} onClick={confirm}>{pending.kind === 'delete' ? t('kit_excluir') : t('carimbo_field_rename')}</Botao>
            <Botao onClick={() => done(null)}>{t('kit_cancelar')}</Botao>
          </div>
        </div>
      ) : null}
      <NewStampField idPrefix={idPrefix} />
      {err ? <Aviso nivel="erro">{err}</Aviso> : null}
    </div>
  );
}
