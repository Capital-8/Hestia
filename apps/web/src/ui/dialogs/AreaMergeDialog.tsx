import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { pedidoAreaMerge, responderAreaMerge } from '../../editor/areaMergePrompt.ts';
import { Aviso, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/** Confirmação da regra de áreas: a maior fica, as menores são apagadas e a parede/separador é removido. */
export function AreaMergeDialog(): ReactElement | null {
  const { t } = useT();
  const pedido = pedidoAreaMerge();
  if (!pedido) return null;
  return (
    <Dialog
      title={t('dlm_area_merge')}
      size="narrow"
      onClose={() => responderAreaMerge(false)}
      footer={<Rodape onCancelar={() => responderAreaMerge(false)} onOk={() => responderAreaMerge(true)} rotuloOk={t('dlm_area_merge_ok')} />}
    >
      <Aviso nivel="erro"><span className="dlg-pre">{pedido.message}</span></Aviso>
    </Dialog>
  );
}
