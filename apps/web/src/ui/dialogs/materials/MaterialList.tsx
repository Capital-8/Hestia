import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Botao, Vazio } from '../../kit/index.ts';
import { SeletorMateriais } from '../../materiais/SeletorMateriais.tsx';
import type { GrupoMateriais } from './materialsLogic.ts';

interface Props {
  grupos: GrupoMateriais[];
  total: number;
  sel: string;
  q: string;
  onQ: (v: string) => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onDuplicate: () => void;
  canDuplicate: boolean;
  /** Ids de materiais em uso no projeto (filtros "Em uso" e "Não usados"). */
  usados: ReadonlySet<string>;
}

/** Lista à esquerda do navegador: busca, grupos por classe e miniatura esférica de cada material. */
export function MaterialList({ grupos, total, sel, q, onQ, onSelect, onAdd, onDuplicate, canDuplicate, usados }: Props): ReactElement {
  const { t } = useT();
  return (
    <div className="mat-lista">
      {total === 0 ? (
        <Vazio>{t('dlt_mat_empty_project')}</Vazio>
      ) : (
        <SeletorMateriais materiais={grupos.flatMap((g) => g.itens)} usados={usados} atual={sel} altura={420} onEscolher={(m) => onSelect(m.id)} />
      )}
      <div className="mat-lista-botoes">
        <Botao variante="small" onClick={onAdd}>{t('dlt_mat_new_button')}</Botao>
        <Botao variante="small" disabled={!canDuplicate} onClick={onDuplicate}>{t('dlt_btn_duplicate_plain')}</Botao>
      </div>
    </div>
  );
}
