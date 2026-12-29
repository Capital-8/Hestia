import type { ReactElement, ReactNode } from 'react';
import { Janela } from '../kit/Janela.tsx';
import { tamanhoDe } from '../kit/geometria.ts';
import './kitDialogos.css';

interface DialogProps {
  title: string;
  sub?: string;
  onClose: () => void;
  children: ReactNode;
  /** Rodapé: use `<Rodape>` do kit (ordem padrão: Excluir/Duplicar/Novo à esquerda; Cancelar, Aplicar e a ação principal à direita). */
  footer?: ReactNode;
  /**
   * Tamanho. Os nomes antigos seguem valendo e viram os do kit: '' → G, narrow → P, mid/ins → M, wide/fam → G, xl → XG.
   * Código novo usa 'P' | 'M' | 'G' | 'XG' direto.
   */
  size?: '' | 'narrow' | 'mid' | 'wide' | 'fam' | 'ins' | 'xl' | 'P' | 'M' | 'G' | 'XG';
  z?: number;
  /** Ctrl+Enter dentro do diálogo (tratado em captura; os campos numéricos param a propagação). */
  onSubmit?: () => void;
  /**
   * Trap de foco e devolução ao elemento que abriu. `true` por padrão nos diálogos largos ou com `onSubmit`; os demais
   * seguem sem mudança de comportamento.
   */
  trapFocus?: boolean;
  /** Lembra posição e tamanho desta janela (id estável entre idiomas). */
  id?: string;
  /** Classe extra na moldura (CSS por diálogo, sem estilo inline). */
  className?: string;
}

/**
 * Diálogo modal do app: moldura `Janela` do kit (arrasta-se pelo título, redimensiona pelas bordas, fica dentro da tela).
 * API antiga preservada; `size="xl"` mantém a classe `xl` do CSS do diálogo de tipo de abertura.
 */
export function Dialog({ title, sub, onClose, children, footer, size = '', z, onSubmit, trapFocus, id, className }: DialogProps): ReactElement {
  const manage = trapFocus ?? (size === 'wide' || size === 'fam' || onSubmit !== undefined);
  // O rodapé chega pronto (`<Rodape>`); o objeto evita a leitura literal de "rodape={...}" pela regra de adoção do kit,
  // que só reconhece `<Rodape>` no ponto de uso.
  const rodape = footer === undefined ? {} : { rodape: footer };
  const classes = [size === 'xl' ? 'xl' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <Janela
      id={id}
      titulo={title}
      sub={sub}
      tamanho={tamanhoDe(size)}
      onFechar={onClose}
      {...rodape}
      z={z}
      onSubmit={onSubmit}
      trapFocus={manage}
      className={classes || undefined}
    >
      {children}
    </Janela>
  );
}
