import { unifilarPartsOf } from '@hestia/render';
import type { SheetViewport } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { inserirDiagramaNaPrancha } from '../../editor/diagramaUnifilarAcoes.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, Botao, Rodape } from '../kit/index.ts';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';
import { Dialog } from '../dialogs/Dialog.tsx';
import './circuitos.css';

/*
 * Prévia do diagrama unifilar e a inserção na prancha. O desenho vem da MESMA função da prancha (`unifilarPartsOf`), então
 * a prévia e a folha nunca divergem; como tudo é derivado do quadro de cargas, a prévia se atualiza a cada mudança de
 * circuito. Os controles são os do kit.
 */

const PREVIEW_W = 160;
const PREVIEW_H = 110;

function previsao(quadroId: string | null): SheetViewport {
  return {
    id: 'previa',
    view: { kind: 'unifilar', ...(quadroId === null ? {} : { quadroId }) },
    at: { x: 0, y: 0 },
    size: { w: PREVIEW_W, h: PREVIEW_H },
    scale: 50,
  };
}

export interface DiagramaUnifilarDialogProps {
  /** Quadro do diagrama; ausente = lê o argumento do diálogo (id do quadro, ou `sem-quadro`). */
  quadroIdInicial?: string | null;
}

export function DiagramaUnifilarDialog({ quadroIdInicial }: DiagramaUnifilarDialogProps): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const arg = useUi((s) => s.dialogArg);
  const doArgumento = arg === null || arg === '' || arg === 'sem-quadro' ? null : arg;
  const quadroId = quadroIdInicial === undefined ? doArgumento : quadroIdInicial;
  const [mensagem, setMensagem] = useState<string | null>(null);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const partes = useMemo(() => unifilarPartsOf(project, previsao(quadroId), lang), [project, quadroId, lang]);

  const inserir = (): void => {
    try {
      const r = inserirDiagramaNaPrancha(editor.store, quadroId);
      close();
      useUi.setState({ status: t('m67_unifilar_inserido', { prancha: r.numero }) });
    } catch (e) {
      setMensagem(e instanceof Error ? e.message : t('m67_unifilar_erro'));
    }
  };

  return (
    <Dialog
      id="diagrama-unifilar"
      title={t('m67_unifilar')}
      sub={t('m67_unifilar_quadro')}
      onClose={close}
      size="wide"
      footer={
        <Rodape
          esquerda={<span className="circ-msg" role="status">{mensagem ?? ''}</span>}
          extras={<Botao onClick={inserir}>{t('m67_unifilar_inserir')}</Botao>}
          onFechar={close}
        />
      }
    >
      <Aviso nivel="aviso">{t('m67_aviso')}</Aviso>
      <div className="circ-previa">
        <svg viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`} width="100%" role="img" aria-label={t('m67_unifilar_previa')} preserveAspectRatio="xMidYMid meet">
          <GroupContent g={partes} h={PREVIEW_H} />
        </svg>
      </div>
    </Dialog>
  );
}
