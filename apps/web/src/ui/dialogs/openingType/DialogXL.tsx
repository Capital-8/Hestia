import type { ReactElement, ReactNode } from 'react';
import { Dialog } from '../Dialog.tsx';

/**
 * Diálogo largo (tamanho XG do kit, `.dialog.xl`) do "Propriedades do tipo" das aberturas. Fino envoltório do `Dialog`
 * (Esc, clique fora, ✕, arrastar e redimensionar), com a largura e a altura do padrão ArchiCAD de três colunas.
 */
export function DialogXL({ title, sub, onClose, children, footer }: { title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }): ReactElement {
  return (
    <Dialog id="tipo-abertura" title={title} sub={sub} onClose={onClose} footer={footer} size="xl">
      {children}
    </Dialog>
  );
}
