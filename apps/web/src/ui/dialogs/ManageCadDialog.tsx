import type { ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { cadBoxOf, cadDrawingsOf, cadLevelName, frameCad, removeCad, renameCad, selectCad, setCadVisible } from '../../editor/cadActions.ts';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, Dica, Rodape, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { TextField } from '../fields.tsx';

/**
 * Diálogo "CAD importado": lista os desenhos DXF do projeto com nível, visibilidade, conteúdo e ações (selecionar,
 * enquadrar, renomear e excluir). É o gerenciador das importações: a aba Inserir abre por aqui, e o Navegador de projeto
 * repete as mesmas ações no nó "CAD importado".
 */
export function ManageCadDialog(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const cads = cadDrawingsOf(p);
  const close = (): void => useUi.setState({ dialog: null });
  return (
    <Dialog
      title={t('dlc_cad_manager')}
      sub={t('dlc_cad_manager_sub')}
      onClose={close}
      size="wide"
      footer={
        <Rodape
          extras={<Botao onClick={close}>{t('kit_fechar')}</Botao>}
          onOk={() => useUi.setState({ dialog: 'importCad', dialogArg: null })}
          rotuloOk={t('dlc_import_dxf')}
        />
      }
    >
      {cads.length === 0 ? (
        <Vazio>{t('dlc_cad_empty_pre')}{t('dlc_import_dxf')}{t('dlc_cad_empty_post')}</Vazio>
      ) : (
        <div className="table-scroll">
        <table className="kbtable">
          <thead>
            <tr>
              <th className="dlg-left">{t('col_name')}</th>
              <th className="dlg-left">{t('col_level')}</th>
              <th>{t('dlc_col_visible')}</th>
              <th className="dlg-left">{t('dlc_col_content')}</th>
              <th className="dlg-right">{t('dlc_col_actions')}</th>
            </tr>
          </thead>
          <tbody>
            {cads.map((c) => {
              const box = cadBoxOf(c);
              return (
                <tr key={c.id}>
                  <td className="dlg-min180">
                    <TextField
                      id={`cad-manage-name-${c.id}`}
                      value={c.name}
                      onCommit={(v) => renameCad(c, v)}
                    />
                  </td>
                  <td className="dlg-nowrap">{cadLevelName(p, c)}</td>
                  <td className="dlg-center">
                    <Alternar
                      checked={c.visible !== false}
                      onChange={(v) => setCadVisible(c, v)}
                    >
                      <span className="dlg-sr-only">{t('dlc_aria_cad_visible', { name: c.name })}</span>
                    </Alternar>
                  </td>
                  <td className="dlg-nowrap dlg-muted">
                    {t('dlc_cad_content', { layers: c.layers.length, paths: c.paths.length, texts: c.texts.length })}
                  </td>
                  <td className="dlg-right dlg-nowrap">
                    <Botao variante="small" onClick={() => selectCad(c)} title={t('dlc_tip_cad_select')}>{t('dlc_btn_select')}</Botao>{' '}
                    <Botao
                      variante="small"
                      onClick={() => {
                        selectCad(c);
                        frameCad(c);
                      }}
                      disabled={!box}
                      title={t('dlc_tip_cad_frame')}
                    >
                      {t('dlc_btn_zoom_fit')}
                    </Botao>{' '}
                    <Botao variante="small" onClick={() => removeCad(c)} title={t('dlc_tip_cad_delete')}>{t('dlc_btn_delete')}</Botao>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      {cads.length > 0 ? (
        <Dica>{t('dlc_cad_snap_hint')}</Dica>
      ) : null}
    </Dialog>
  );
}
