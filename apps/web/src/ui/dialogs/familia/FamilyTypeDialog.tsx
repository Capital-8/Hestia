import type { ReactElement, ReactNode } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { TextField } from '../../fields.tsx';
import { Botao, Rodape } from '../../kit/index.ts';
import { Dialog } from '../Dialog.tsx';
import { TypeDialogHeader } from '../TypeDialogHeader.tsx';
import { FamilyRow } from './FamilyRow.tsx';

interface NameField {
  id: string;
  value: string;
  onCommit: (v: string) => void;
  /** Mensagem de erro do nome (mostrada logo abaixo do campo). */
  error?: string;
  autofocus?: boolean;
}

interface FooterConfig {
  /** Ausente = tipo do catálogo, que não se exclui. */
  onDelete?: () => void;
  deleteDisabled?: boolean;
  deleteTitle?: string;
  onApply: () => void;
  onOk: () => void;
  /** Desliga Aplicar e OK (rascunho com erro). */
  saveDisabled?: boolean;
  /** Dica dos botões Aplicar e OK quando desligados. */
  saveTitle?: string;
  /** Itens extras logo depois do Excluir (ex.: motivo do bloqueio). */
  afterDelete?: ReactNode;
  /** Itens extras antes de Cancelar (ex.: contagem de erros). */
  beforeCancel?: ReactNode;
  /** Itens extras no fim do rodapé (ex.: dica de atalhos). */
  end?: ReactNode;
}

interface FamilyTypeDialogProps {
  title: string;
  sub?: string;
  onClose: () => void;
  /** Ctrl+Enter. */
  onSubmit?: () => void;
  size?: '' | 'narrow' | 'mid' | 'wide' | 'fam';
  /** Cabeçalho Família/Tipo: igual em todos os diálogos de tipo. */
  family: string;
  types: ReadonlyArray<{ id: string; name: string }>;
  currentId: string;
  /** Ausente = tipo do catálogo: sem Duplicar e Renomear. */
  onDuplicate?: () => void;
  onSelectType?: (id: string) => void;
  /** Ausente = nome fixo do catálogo. */
  name?: NameField;
  footer?: FooterConfig;
  /** Alias de `footer` para arquivos migrados ao kit (a regra não aceita `footer={` fora do `<Rodape>`). */
  rodapeConfig?: FooterConfig;
  children: ReactNode;
}

/**
 * Esqueleto comum de todo diálogo "Editar tipo" de família (o da parede é a referência): cabeçalho Família/Tipo
 * (Duplicar e Renomear), campo Nome do tipo na mesma linha do rótulo e rodapé Excluir | Cancelar, Aplicar, OK.
 * O conteúdo (abas, seções, linhas) vem de `children`, montado com FamilyTabs, FamilySection e FamilyRow.
 */
export function FamilyTypeDialog({ title, sub, onClose, onSubmit, size, family, types, currentId, onDuplicate, onSelectType, name, footer, rodapeConfig, children }: FamilyTypeDialogProps): ReactElement {
  const { t } = useT();
  const errId = `${name?.id}-err`;
  const cfg = rodapeConfig ?? footer!;
  return (
    <Dialog
      title={title}
      sub={sub}
      onClose={onClose}
      onSubmit={onSubmit}
      size={size}
      footer={
        <Rodape
          esquerda={
            <>
              {cfg.onDelete ? <Botao variante="danger" disabled={cfg.deleteDisabled} title={cfg.deleteTitle ?? t('dlt_tt_delete_type')} onClick={cfg.onDelete}>{t('kit_excluir')}</Botao> : null}
              {cfg.afterDelete}
            </>
          }
          extras={<>{cfg.beforeCancel}{cfg.end}</>}
          onCancelar={onClose}
          onAplicar={cfg.onApply}
          onOk={cfg.onOk}
          aplicarDesabilitado={cfg.saveDisabled}
          okDesabilitado={cfg.saveDisabled}
        />
      }
    >
      <div className="fam-form">
        <TypeDialogHeader family={family} types={types} currentId={currentId} nameFieldId={name?.id} onDuplicate={onDuplicate} onSelect={onSelectType} />
        {name ? (
          <FamilyRow label={t('stt_f_name')} htmlFor={name.id} message={name.error} messageId={errId}>
            <TextField id={name.id} value={name.value} onCommit={name.onCommit} invalid={Boolean(name.error)} describedBy={name.error ? errId : undefined} dataAutofocus={name.autofocus} />
          </FamilyRow>
        ) : null}
        {children}
      </div>
    </Dialog>
  );
}
