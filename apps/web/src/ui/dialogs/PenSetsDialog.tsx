import { useState, type ReactElement } from 'react';
import { PEN_SETS } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { applyPenSet } from '../../editor/penSetActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Dialog } from './Dialog.tsx';
import { emUso, paredeCortada } from './penSetsLogic.ts';

/**
 * Conjuntos de penas prontos (estilo de prancha, regra 5): lista os pacotes embutidos com amostra da espessura de corte
 * da parede em 1:100. Aplicar copia os valores para o projeto num passo de desfazer; a janela continua aberta e a
 * etiqueta "Em uso" acompanha o projeto.
 */
export function PenSetsDialog(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const atual = emUso(p);
  const [error, setError] = useState<string | null>(null);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const aplicar = (id: string): void => setError(applyPenSet(editor.store, id).error);
  return (
    <Dialog
      title={t('pens_dlg_title')}
      onClose={close}
      size="mid"
      footer={
        <>
          <button className="btn" onClick={() => useUi.setState({ dialog: 'lineWeights', dialogArg: null })}>{t('pens_dlg_edit_weights')}</button>
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={close}>{t('pens_dlg_close')}</button>
        </>
      }
    >
      {atual === null ? <div style={{ margin: '0 0 8px' }}><span className="badge">{t('pens_dlg_custom')}</span></div> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {PEN_SETS.map((set) => (
          <div
            key={set.id}
            style={{
              border: `1px solid ${atual === set.id ? 'var(--accent)' : 'var(--line-strong)'}`,
              borderRadius: 4,
              padding: '8px 10px',
              background: atual === set.id ? 'var(--accent-soft)' : undefined,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <strong>{t(set.nameKey as keyof Dict)}</strong>
              {atual === set.id ? <span className="badge">{t('pens_dlg_in_use')}</span> : null}
              <span style={{ flex: 1 }} />
              <button className="btn primary" onClick={() => aplicar(set.id)}>{t('pens_dlg_apply')}</button>
            </div>
            <p className="hint" style={{ margin: '4px 0' }}>{t(set.descKey as keyof Dict)}</p>
            <p style={{ margin: '4px 0 0', fontSize: 12 }}>{t('pens_dlg_wall_cut', { value: paredeCortada(set, 100, lang) })}</p>
          </div>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  );
}
