/**
 * Teclado dos campos de texto/número do painel Render (F1.15; `UI §7.2`/`§7.12`).
 *
 * `Enter` confirma **uma** vez; `Esc` cancela sem gravar; sair do campo (`blur`) confirma só quando
 * nenhuma dessas teclas já resolveu o gesto. Sem DOM: o controlador é puro e é o único lugar que
 * decide “este blur ainda pode confirmar?”, o que mantém “um gesto = um comando = um undo”.
 */

export type FieldKeyIntent = 'commit' | 'cancel' | 'bump-up' | 'bump-down' | 'ignore';

/** Traduz a tecla em intenção do campo (qualquer outra tecla = `ignore`). */
export function fieldKeyIntent(key: string): FieldKeyIntent {
  switch (key) {
    case 'Enter':
      return 'commit';
    case 'Escape':
      return 'cancel';
    case 'ArrowUp':
      return 'bump-up';
    case 'ArrowDown':
      return 'bump-down';
    default:
      return 'ignore';
  }
}

export interface FieldKeyController {
  /** Intenção da tecla; arma o `skipBlur` quando a tecla já resolve o gesto. */
  keyDown: (key: string) => FieldKeyIntent;
  /** `true` quando o `blur` deve confirmar; devolve `false` **uma vez** após `Enter`/`Esc`. */
  blur: () => boolean;
  /** Digitação/colagem: o próximo `blur` volta a confirmar. */
  typed: () => void;
}

export function createFieldKeyController(): FieldKeyController {
  let resolved = false;
  return {
    keyDown(key) {
      const intent = fieldKeyIntent(key);
      if (intent === 'commit' || intent === 'cancel') resolved = true;
      else if (intent === 'ignore') resolved = false;
      return intent;
    },
    blur() {
      if (!resolved) return true;
      resolved = false;
      return false;
    },
    typed() {
      resolved = false;
    },
  };
}
