import type { ReactElement } from 'react';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao, Lista } from '../kit/index.ts';

interface TypeDialogHeaderProps {
  /** Família do tipo editado (só leitura). */
  family: string;
  /** Tipos do mesmo elemento: a troca de tipo no topo muda o tipo editado, como no Revit. */
  types: ReadonlyArray<{ id: string; name: string }>;
  currentId: string;
  /** Campo de nome do diálogo: "Renomear…" leva o foco a ele e seleciona o texto. */
  nameFieldId?: string;
  /** Duplica o tipo editado (a mesma ação que estava no rodapé). Ausente = tipo do catálogo, sem duplicar nem renomear. */
  onDuplicate?: () => void;
  /** Troca de tipo; ausente = troca direta (o diálogo pode pedir confirmação se há alterações não salvas). */
  onSelect?: (id: string) => void;
}

/**
 * Cabeçalho do diálogo "Propriedades do tipo" (padrão Revit): família em caixa somente leitura e a escolha do tipo
 * com "Duplicar…" e "Renomear…". Fica no topo de todos os diálogos de tipo.
 */
export function TypeDialogHeader({ family, types, currentId, nameFieldId, onDuplicate, onSelect }: TypeDialogHeaderProps): ReactElement {
  const { t } = useT();
  const rename = (): void => {
    const el = document.getElementById(nameFieldId ?? '');
    if (el instanceof HTMLInputElement) {
      el.focus();
      el.select();
    }
  };
  return (
    <div className="tdlg-bar type-head">
      <label>{t('dlt_fld_family')}</label>
      <div className="in" title={family}>{family}</div>
      <span />
      <label htmlFor="tdlg-type-pick">{t('dlt_fld_type')}</label>
      <Lista
        id="tdlg-type-pick"
        value={currentId}
        opcoes={types.map((tp) => ({ valor: tp.id, rotulo: tp.name }))}
        onChange={(v) => (onSelect ? onSelect(v) : useUi.setState({ dialogArg: v }))}
      />
      {onDuplicate ? (
        <div className="btns">
          <Botao variante="small" onClick={onDuplicate}>{t('dlt_btn_duplicate')}</Botao>
          <Botao variante="small" onClick={rename}>{t('dlt_btn_rename')}</Botao>
        </div>
      ) : <span />}
    </div>
  );
}
