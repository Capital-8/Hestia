import { useSyncExternalStore, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

export interface RemocaoPedido {
  id: string;
  name: string;
}

interface PedidoAtual extends RemocaoPedido {
  resolver: (ok: boolean) => void;
}

let atual: PedidoAtual | null = null;
let snapshot: RemocaoPedido | null = null;
const ouvintes = new Set<() => void>();

function notificar(): void {
  snapshot = atual ? { id: atual.id, name: atual.name } : null;
  for (const cb of [...ouvintes]) {
    try { cb(); } catch { /* um assinante com defeito não derruba os demais */ }
  }
}

/** Abre o diálogo do kit para confirmar a remoção (nome do suplemento, Remover / Cancelar). */
export function pedirRemocaoSuplemento(id: string, name: string): Promise<boolean> {
  if (atual) responderRemocao(false);
  return new Promise<boolean>((resolve) => {
    atual = { id, name, resolver: resolve };
    notificar();
  });
}

export function remocaoPendente(): RemocaoPedido | null {
  return snapshot;
}

export function responderRemocao(ok: boolean): void {
  const pedido = atual;
  if (!pedido) return;
  atual = null;
  notificar();
  pedido.resolver(ok);
}

/** Só chama `uninstall` depois do "Remover" no diálogo; cancelar não toca no suplemento. */
export async function removerSuplementoConfirmado(id: string, name: string, uninstall: () => Promise<void>): Promise<boolean> {
  if (!(await pedirRemocaoSuplemento(id, name))) return false;
  await uninstall();
  return true;
}

const assinar = (cb: () => void): (() => void) => {
  ouvintes.add(cb);
  return () => { ouvintes.delete(cb); };
};

/** Diálogo único de confirmação de remoção de suplemento (renderizado no App, acima do gerenciador). */
export function RemoverSuplementoDialog(): ReactElement | null {
  const { t } = useT();
  const pedido = useSyncExternalStore(assinar, () => snapshot, () => snapshot);
  if (!pedido) return null;
  return (
    <Dialog
      title={t('sup_remove_title', { name: pedido.name })}
      size="narrow"
      z={60}
      onClose={() => responderRemocao(false)}
      footer={<Rodape onCancelar={() => responderRemocao(false)} onOk={() => responderRemocao(true)} rotuloOk={t('supc_btn_remove')} perigo />}
    >
      <Aviso nivel="aviso">{t('sup_remove_message', { name: pedido.name })}</Aviso>
    </Dialog>
  );
}
