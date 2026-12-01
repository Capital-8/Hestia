import { useState, type ReactElement } from 'react';
import { formatQuantity, type LevelKeep } from '@hestia/model';
import { useT } from '../editor/i18n.ts';
import { editor, useProject } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { useUnits } from './useUnits.ts';
import { LEVEL_KEEP_LABEL, levelBearingIds, moveToLevel, readLevelKeep, writeLevelKeep } from '../editor/levelActions.ts';
import { Dialog } from './dialogs/Dialog.tsx';
import { Dica, LinhaCampo, Lista, Rodape } from './kit/index.ts';

/** Diálogo "Mover para o nível" (aba Modificar ▸ Seleção e nível). */
export function MoveLevelDialog({ onClose }: { onClose: () => void }): ReactElement {
  const { t } = useT();
  const units = useUnits();
  const p = useProject();
  const sel = useUi((s) => s.selection);
  const movable = levelBearingIds(p, sel);
  const [levelId, setLevelId] = useState(() => p.levels.find((l) => l.id === useUi.getState().levelId)?.id ?? p.levels[0]?.id ?? '');
  const [keep, setKeep] = useState<LevelKeep>(readLevelKeep);
  const apply = (): void => {
    if (!levelId || movable.length === 0) return;
    writeLevelKeep(keep);
    const st = useUi.getState();
    useUi.setState({ status: moveToLevel(editor.store, st.selection, levelId, keep, st.levelId).message });
    onClose();
  };
  const niveis = p.levels.map((l) => ({ valor: l.id, rotulo: `${l.name} · ${formatQuantity(units, 'length', l.elevation)}` }));
  const modos = (Object.keys(LEVEL_KEEP_LABEL) as LevelKeep[]).map((k) => ({ valor: k, rotulo: LEVEL_KEEP_LABEL[k] }));
  return (
    <Dialog
      title={t('dlm_move_level')}
      sub={movable.length === 1 ? t('dlm_elements_one', { n: movable.length }) : t('dlm_elements_many', { n: movable.length })}
      onClose={onClose}
      onSubmit={apply}
      size="narrow"
      footer={<Rodape onCancelar={onClose} onOk={apply} rotuloOk={t('dlm_btn_move')} okDesabilitado={movable.length === 0 || !levelId} />}
    >
      <LinhaCampo rotulo={t('col_level')}>{(id) => <Lista id={id} value={levelId} opcoes={niveis} onChange={setLevelId} />}</LinhaCampo>
      <LinhaCampo rotulo={t('dlm_move_level_keep')}>
        {(id) => <Lista id={id} value={keep} opcoes={modos} onChange={(v) => setKeep(v === 'offset' ? 'offset' : 'elevation')} />}
      </LinhaCampo>
      <Dica>{t('dlm_move_level_hint')}</Dica>
    </Dialog>
  );
}
