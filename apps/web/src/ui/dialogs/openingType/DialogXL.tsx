import type { ReactElement, ReactNode } from 'react';
import { Rodape } from '../../kit/index.ts';
import { Dialog } from '../Dialog.tsx';

interface DialogXLProps {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  /** Botões da esquerda (ações próprias, antes do cancelar). */
  esquerda?: ReactNode;
  onCancelar?: () => void;
  onAplicar?: () => void;
  onOk?: () => void;
  okDesabilitado?: boolean;
  aplicarDesabilitado?: boolean;
}

/**
 * Diálogo largo (tamanho XG do kit, `.dialog.xl`) do "Propriedades do tipo" das aberturas. Fino envoltório do `Dialog`
 * (Esc, clique fora, ✕, arrastar e redimensionar), com a largura e a altura do padrão ArchiCAD de três colunas.
 */
export function DialogXL({ title, sub, onClose, children, esquerda, onCancelar, onAplicar, onOk, okDesabilitado, aplicarDesabilitado }: DialogXLProps): ReactElement {
  return (
    <Dialog
      id="tipo-abertura"
      title={title}
      sub={sub}
      onClose={onClose}
      size="xl"
      footer={
        <Rodape
          esquerda={esquerda}
          onCancelar={onCancelar}
          onAplicar={onAplicar}
          onOk={onOk}
          okDesabilitado={okDesabilitado}
          aplicarDesabilitado={aplicarDesabilitado}
        />
      }
    >
      {children}
    </Dialog>
  );
}
