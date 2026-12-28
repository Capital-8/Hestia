import { useState, type ReactElement } from 'react';
import type { PenTable } from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { useT } from '../../../editor/i18n.ts';
import { applyPenPreset, applyPenTable, savePenTableSet, setPenMode } from '../../../editor/penTableActions.ts';
import { deleteUserPenSet } from '../../../editor/penSetActions.ts';
import { Botao, CampoTexto, Dica, Lista, Secao, Segmentado } from '../../kit/index.ts';
import { conjuntosDoUsuario } from '../penSetsLogic.ts';
import { conjuntoEmUso } from './penasModel.ts';

/** Modo de escala e conjuntos de penas (prontos e do usuário), no alto da aba Avançado. */
export function PenasConjuntos({ tabela, ativa, onError }: { tabela: PenTable; ativa: boolean; onError: (e: string | null) => void }): ReactElement {
  const { t } = useT();
  const doUsuario = conjuntosDoUsuario(useProject());
  const [nome, setNome] = useState('');
  const emUso = ativa ? conjuntoEmUso(tabela, doUsuario) : null;
  const usuarioAtual = doUsuario.find((s) => s.id === emUso);
  const run = (r: { error: string | null }): void => onError(r.error);
  const aplicar = (id: string): void => {
    if (id === 'standard' || id === 'light' || id === 'heavy') return run(applyPenPreset(editor.store, id));
    const s = doUsuario.find((x) => x.id === id);
    if (s?.penTable) run(applyPenTable(editor.store, s.penTable));
  };
  return (
    <Secao titulo={t('pen_adv_scale_sets')}>
      <div className="km-row">
        <Segmentado
          ariaLabel={t('pen_mode_label')}
          value={tabela.mode}
          disabled={!ativa}
          onChange={(v) => run(setPenMode(editor.store, v))}
          opcoes={[{ valor: 'fixed', rotulo: t('pen_mode_fixed') }, { valor: 'byScale', rotulo: t('pen_mode_scale') }]}
        />
        {tabela.mode === 'byScale' ? <Dica>{t('pen_mode_hint')}</Dica> : null}
      </div>
      <div className="km-row">
        <label htmlFor="pen-conjunto">{t('pen_set_label')}</label>
        <Lista
          id="pen-conjunto"
          ariaLabel={t('pen_set_label')}
          disabled={!ativa}
          value={emUso ?? 'custom'}
          onChange={aplicar}
          opcoes={[
            { valor: 'standard', rotulo: t('pen_set_standard') },
            { valor: 'light', rotulo: t('pen_set_light') },
            { valor: 'heavy', rotulo: t('pen_set_heavy') },
            ...doUsuario.map((s) => ({ valor: s.id, rotulo: s.name })),
            ...(emUso === null && ativa ? [{ valor: 'custom', rotulo: t('pen_set_custom') }] : []),
          ]}
        />
        {usuarioAtual ? <Botao variante="danger" onClick={() => run(deleteUserPenSet(editor.store, usuarioAtual.id))}>{t('pen_set_delete')}</Botao> : null}
        <div className="pen-nome-conjunto"><CampoTexto id="pen-conjunto-nome" value={nome} placeholder={t('pen_set_name')} onCommit={setNome} /></div>
        <Botao disabled={!ativa || nome.trim() === ''} onClick={() => { const r = savePenTableSet(editor.store, nome); run(r); if (r.ok) setNome(''); }}>{t('pen_set_save')}</Botao>
      </div>
    </Secao>
  );
}
