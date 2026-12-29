import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { saveBytes } from '../../editor/saveBytes.ts';
import { openExternalForm, prepareSubmission, type PreparedSubmission } from '../../plugins/catalogSubmit.ts';
import { packageErrorDetail } from '../../plugins/supErrorText.ts';
import { SourceError, pickPackageNamed } from '../../plugins/supSources.ts';
import { Aviso, Botao, Dica } from '../kit/index.ts';

export interface CatalogSubmitState {
  busy: boolean;
  erro: string | null;
  submission: PreparedSubmission | null;
  saveMsg: string | null;
  escolher: () => Promise<void>;
  salvarCopia: () => Promise<void>;
}

/** Estado e ações do envio do pacote, separados do botão para o painel de confirmação ficar no fluxo da lista. */
export function useCatalogSubmit(): CatalogSubmitState {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [submission, setSubmission] = useState<PreparedSubmission | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const escolher = async (): Promise<void> => {
    setErro(null);
    setSaveMsg(null);
    setBusy(true);
    try {
      const picked = await pickPackageNamed();
      if (!picked) return;
      const r = await prepareSubmission(picked.bytes, picked.name);
      if (!r.ok) {
        setSubmission(null);
        setErro(t('supc_submit_invalid', { detail: packageErrorDetail(t, r.code, r.message) }));
        return;
      }
      setSubmission(r.submission);
      void openExternalForm(r.submission.formUrl);
    } catch (e) {
      setSubmission(null);
      const detail = e instanceof SourceError && e.code === 'no_support'
        ? t('sup_err_no_support')
        : e instanceof SourceError && e.code === 'too_big'
          ? t('sup_err_too_big_pkg')
          : e instanceof Error ? e.message : String(e);
      setErro(t('supc_submit_invalid', { detail }));
    } finally {
      setBusy(false);
    }
  };

  const salvarCopia = async (): Promise<void> => {
    if (!submission) return;
    try {
      const msg = await saveBytes(submission.zipName, submission.bytes);
      setSaveMsg(msg);
    } catch {
      setSaveMsg(t('supc_submit_save_fail'));
    }
  };

  return { busy, erro, submission, saveMsg, escolher, salvarCopia };
}

/** Botão do toolbar que escolhe e valida o pacote; o painel de confirmação é renderizado pelo chamador no fluxo. */
export function CatalogSubmitButton({ busy, onClick }: { busy: boolean; onClick: () => void }): ReactElement {
  const { t } = useT();
  return (
    <Botao variante="small" disabled={busy} onClick={onClick}>{t('supc_submit_btn')}</Botao>
  );
}

interface PanelProps {
  submission: PreparedSubmission;
  saveMsg: string | null;
  onSave: () => void;
}

/** Confirmação do envio: campos já preenchidos, arquivo `.zip` para arrastar e link do formulário. */
export function CatalogSubmitPanel({ submission, saveMsg, onSave }: PanelProps): ReactElement {
  const { t } = useT();
  const { info, zipName, formUrl } = submission;
  return (
    <div role="group" aria-label={t('supc_submit_title')} className="sup-submit-panel">
      <Aviso nivel="info">{t('supc_submit_ok')}</Aviso>
      <Dica>{t('supc_submit_fields', { name: info.name, version: info.version, author: info.author || '—' })}</Dica>
      <p><strong>{t('supc_submit_drag', { file: zipName })}</strong></p>
      <Dica>{t('supc_submit_zip_note')}</Dica>
      <div className="sup-actions">
        <a className="btn primary" href={formUrl} target="_blank" rel="noopener noreferrer">{t('supc_submit_open')}</a>
        <Botao onClick={onSave}>{t('supc_submit_save')}</Botao>
      </div>
      <Dica>{t('supc_submit_popup')}</Dica>
      {saveMsg ? <div role="status">{saveMsg}</div> : null}
    </div>
  );
}

/** Botão "Enviar meu plugin": escolhe o pacote, valida com o mesmo validador e prepara o formulário. */
export function CatalogSubmit(): ReactElement {
  const { t } = useT();
  const { busy, erro, submission, saveMsg, escolher, salvarCopia } = useCatalogSubmit();
  return (
    <section className="sup-submit" aria-label={t('supc_submit_title')}>
      <CatalogSubmitButton busy={busy} onClick={() => void escolher()} />
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {submission ? <CatalogSubmitPanel submission={submission} saveMsg={saveMsg} onSave={() => void salvarCopia()} /> : null}
    </section>
  );
}
