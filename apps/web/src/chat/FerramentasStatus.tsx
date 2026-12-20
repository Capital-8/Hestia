/** Status discreto das ferramentas em execução, no rodapé da lista do chat. Só as últimas: a conversa não é log. */

import type { CSSProperties, ReactElement } from 'react';
import { rotuloFerramenta, type FerramentaChat } from './ferramentas.ts';

/** Quantas ferramentas cabem no painel (as mais recentes). */
const VISIVEIS = 4;

const lista: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 10, opacity: 0.85 };
const linha: CSSProperties = { overflowWrap: 'anywhere' };
const erro: CSSProperties = { ...linha, color: '#b53a2a', opacity: 1 };
const feito: CSSProperties = { ...linha, opacity: 0.65 };

export function FerramentasStatus({ ferramentas }: { readonly ferramentas: readonly FerramentaChat[] }): ReactElement | null {
  if (ferramentas.length === 0) return null;
  return (
    <div role="status" aria-live="polite" aria-label="Ferramentas do Arquiteto" style={lista}>
      {ferramentas.slice(-VISIVEIS).map((f) => (
        <div key={f.callId} style={f.status === 'error' ? erro : f.status === 'done' ? feito : linha}>
          {rotuloFerramenta(f)}
        </div>
      ))}
    </div>
  );
}
