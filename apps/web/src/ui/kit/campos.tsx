import type { ReactElement, ReactNode } from 'react';
import { SeletorEstavel, type OpcaoSeletor } from '../SeletorEstavel.tsx';
import { Check } from '../fields.tsx';

/**
 * Campo numérico com grandeza/unidade do projeto: `<CampoNumero quantity="length" value={m} onCommit={...} />` lê e mostra na unidade
 * configurada (SI por dentro); número puro usa `decimals` e `unit`/`suffix`. Aceita expressões (`3,50+0,15`), Enter/saída confirma,
 * Esc desfaz, setas/rodinha ajustam. NUNCA use `<input type="number">`.
 */
export { NumField as CampoNumero, TextField as CampoTexto } from '../fields.tsx';
export type { OpcaoSeletor } from '../SeletorEstavel.tsx';

export interface ListaProps {
  id?: string;
  value: string;
  opcoes: readonly OpcaoSeletor[];
  onChange: (valor: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
  /** Largura mínima pelo maior rótulo: use em listas pequenas (Função, Retorno) que não podem cortar o texto. */
  ajustar?: boolean;
}

/** Lista suspensa (select nativo estável: a lista aberta não fecha quando o painel re-renderiza). Uma classe só (`select`). */
export function Lista(props: ListaProps): ReactElement {
  return <SeletorEstavel {...props} className="select kit-lista" />;
}

export interface AlternarProps {
  id?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Texto ao lado da caixa. */
  children?: ReactNode;
  disabled?: boolean;
  /** Estado misto (seleção com valores diferentes). */
  mixed?: boolean;
  /** Nome acessível quando não há texto ao lado. */
  ariaLabel?: string;
}

/** Caixa de marcação com rótulo (sobre `Check`). NUNCA use `<input type="checkbox">` direto. */
export function Alternar(props: AlternarProps): ReactElement {
  return <Check {...props} />;
}
