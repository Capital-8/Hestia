import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import { Icon } from '../Icon.tsx';

export type VarianteBotao = 'primary' | 'secondary' | 'danger' | 'small' | 'icon';

export interface BotaoProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  /** primary = ação principal (azul); secondary = padrão; danger = destrutiva; small = compacto; icon = só ícone. */
  variante?: VarianteBotao;
  /** Ícone (nome do `Icon`). Com `variante="icon"` é obrigatório, e `aria-label` também. */
  icone?: string;
  /** Marca o botão como ligado (`aria-pressed` + estilo `on`), para botões de alternância. */
  ligado?: boolean;
  children?: ReactNode;
}

const CLASSE: Record<VarianteBotao, string> = {
  primary: 'btn primary',
  secondary: 'btn',
  danger: 'btn danger',
  small: 'btn small',
  icon: 'ibtn',
};

/** Botão do app. `type="button"` por padrão (nunca envia formulário sem querer). */
export function Botao({ variante = 'secondary', icone, ligado, children, type = 'button', ...resto }: BotaoProps): ReactElement {
  return (
    <button {...resto} type={type} className={`${CLASSE[variante]}${ligado ? ' on' : ''}`} aria-pressed={ligado === undefined ? resto['aria-pressed'] : ligado}>
      {icone ? <Icon name={icone} size={variante === 'icon' ? 16 : 14} /> : null}
      {children}
    </button>
  );
}
