import type { Id } from '@hestia/model';
import { useUi, type DialogKind } from './state.ts';

const SEPARADOR = '|';

export interface DialogoDeTipo { typeId: string; elementoId: Id | null }

/** Codifica o tipo e, quando o diálogo foi aberto a partir de um elemento selecionado, o id desse elemento. */
export function codificarDialogoDeTipo(typeId: string, elementoId?: Id | null): string {
  return elementoId ? `${typeId}${SEPARADOR}${elementoId}` : typeId;
}

/** Decodifica o argumento dos diálogos de tipo: sem elemento, devolve o próprio texto como `typeId`. */
export function decodificarDialogoDeTipo(arg: string | null | undefined): DialogoDeTipo {
  if (!arg) return { typeId: '', elementoId: null };
  const i = arg.indexOf(SEPARADOR);
  if (i < 0) return { typeId: arg, elementoId: null };
  const typeId = arg.slice(0, i);
  const elementoId = arg.slice(i + 1);
  return { typeId, elementoId: elementoId || null };
}

/** Abre o diálogo "Editar tipo" (com o elemento selecionado, quando houver). */
export function abrirDialogoDeTipo(dialog: DialogKind, typeId: string, elementoId?: Id | null): void {
  useUi.setState({ dialog, dialogArg: codificarDialogoDeTipo(typeId, elementoId) });
}
