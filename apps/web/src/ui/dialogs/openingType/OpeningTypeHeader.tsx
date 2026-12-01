import type { ReactElement } from 'react';
import type { OpeningFamily } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { Botao, Lista } from '../../kit/index.ts';

interface OpeningTypeHeaderProps {
  families: readonly OpeningFamily[];
  familyId: string | null;
  types: ReadonlyArray<{ id: string; name: string }>;
  currentId: string;
  nameFieldId: string;
  favorite: boolean;
  onFamily: (id: string) => void;
  onType: (id: string) => void;
  onDuplicate: () => void;
  onFavorite: () => void;
  /** Chamado antes de focar o nome (o diálogo abre o componente que tem o campo). */
  onBeforeRename?: () => void;
}

/** Cabeçalho do diálogo: família (seletor), tipo, duplicar, renomear e favorito. */
export function OpeningTypeHeader({
  families,
  familyId,
  types,
  currentId,
  nameFieldId,
  favorite,
  onFamily,
  onType,
  onDuplicate,
  onFavorite,
  onBeforeRename,
}: OpeningTypeHeaderProps): ReactElement {
  const { t } = useT();
  const focusName = (): void => {
    const el = document.getElementById(nameFieldId);
    if (el instanceof HTMLInputElement) {
      el.focus();
      el.select();
    }
  };
  const rename = (): void => {
    if (!onBeforeRename) return focusName();
    onBeforeRename();
    // O campo só existe depois de o painel trocar.
    window.setTimeout(focusName, 0);
  };
  return (
    <div className="tdlg-bar op-head">
      <label htmlFor="op-family">{t('dlo_f_family')}</label>
      <Lista
        id="op-family"
        value={familyId ?? ''}
        onChange={onFamily}
        opcoes={[
          ...(familyId === null ? [{ valor: '', rotulo: t('dlo_family_other') }] : []),
          ...families.map((f) => ({ valor: f.id, rotulo: f.name })),
        ]}
      />
      <span />
      <label htmlFor="op-type">{t('dlo_f_type')}</label>
      <Lista id="op-type" value={currentId} onChange={onType} opcoes={types.map((type) => ({ valor: type.id, rotulo: type.name }))} />
      <div className="btns">
        <Botao variante="small" onClick={onDuplicate}>{t('dlo_btn_duplicate')}</Botao>
        <Botao variante="small" onClick={rename}>{t('dlo_btn_rename')}</Botao>
        <Botao
          variante="small"
          aria-label={favorite ? t('dlo_cmd_unfavorite') : t('dlo_aria_favorite')}
          title={favorite ? t('dlo_tip_unfavorite') : t('dlo_tip_favorite')}
          onClick={onFavorite}
        >
          {favorite ? '★' : '☆'}
        </Botao>
      </div>
    </div>
  );
}
