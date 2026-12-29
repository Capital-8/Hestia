/** Isola falhas do chat: um erro no painel não pode derrubar o editor nem a criação de projeto. */

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Estado {
  readonly falhou: boolean;
}

export class ChatBoundary extends Component<{ readonly children: ReactNode }, Estado> {
  override state: Estado = { falhou: false };

  static getDerivedStateFromError(): Estado {
    return { falhou: true };
  }

  override componentDidCatch(_erro: Error, _info: ErrorInfo): void {
    // O chat é opcional: falha silenciosa no log do app, com aviso discreto na tela.
  }

  override render(): ReactNode {
    if (this.state.falhou) {
      return (
        <div
          role="alert"
          style={{
            position: 'fixed',
            right: 12,
            bottom: 12,
            zIndex: 40,
            maxWidth: 320,
            padding: '8px 10px',
            border: '1px solid var(--line, #c9c9c9)',
            borderRadius: 6,
            background: 'var(--sheet, #fff)',
            fontSize: 11,
          }}
        >
          O Arquiteto encontrou um erro e foi desativado nesta sessão. O editor continua normal; recarregue para tentar
          de novo.
        </div>
      );
    }
    return this.props.children;
  }
}
