import { useState, type ReactElement } from 'react';
import { defaultPenTable, graphicsOf, planGraphicsOf, type PenTable } from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { useUi } from '../../../editor/state.ts';
import { useT, type Dict } from '../../../editor/i18n.ts';
import { applyNewPenTable, restoreAllPens } from '../../../editor/penTableActions.ts';
import { Abas, Aviso, Botao, Rodape } from '../../kit/index.ts';
import { Dialog } from '../Dialog.tsx';
import { PenasAvancado } from './PenasAvancado.tsx';
import { PenasCamadas } from './PenasCamadas.tsx';
import { PenasConjuntos } from './PenasConjuntos.tsx';
import { PenasPreviaView } from './PenasPreviaView.tsx';
import { PenasTabela } from './PenasTabela.tsx';
import { PEN_DETAIL_ROWS, PEN_NOTE_ROWS, PEN_OUTLINE_GROUPS } from './penasModel.ts';
import './penas.css';

export type AbaDePenas = 'camadas' | 'contornos' | 'anotacao' | 'detalhamento' | 'conferir' | 'avancado';
const ABAS: ReadonlyArray<{ id: AbaDePenas; rotulo: keyof Dict }> = [
  { id: 'camadas', rotulo: 'pen_tab_layers' },
  { id: 'contornos', rotulo: 'pen_tab_outlines' },
  { id: 'anotacao', rotulo: 'pen_tab_notes' },
  { id: 'detalhamento', rotulo: 'pen_tab_detail' },
  { id: 'conferir', rotulo: 'pen_tab_check' },
  { id: 'avancado', rotulo: 'pen_tab_advanced' },
];

/**
 * Janela de penas: espessuras em mm de papel, separadas por assunto. "Camadas por função" preenche parede, piso, laje, telhado e
 * forro de uma vez; "Contornos", o que se vê cortado, em planta e em elevação; depois anotação, detalhamento, a conferência na
 * folha e o avançado (escala, conjuntos, estilos de linha e a tabela de 16 pesos). Cada edição é um passo de desfazer.
 */
export function PenasDialog({ abaInicial = 'camadas' }: { abaInicial?: AbaDePenas }): ReactElement {
  const { t } = useT();
  const [aba, setAba] = useState<AbaDePenas>(abaInicial);
  const [error, setError] = useState<string | null>(null);
  const p = useProject();
  const levelId = useUi((s) => s.levelId);
  const planViewId = useUi((s) => s.planViewId);
  const escala = planGraphicsOf(p, levelId, planViewId ?? undefined).scale;
  const doProjeto = graphicsOf(p).penTable;
  const ativa = doProjeto !== undefined;
  const comum = { tabela: doProjeto ?? PADRAO_VISUAL, ativa, escala, onError: setError };
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  return (
    <Dialog
      id="penas"
      title={t('pen_title')}
      sub={t('pen_sub')}
      onClose={close}
      size="XG"
      footer={<Rodape
          esquerda={ativa ? (
            <>
              <Botao disabled={!editor.store.canUndo} onClick={() => editor.undo()}>{t('pen_undo_last')}</Botao>
              <Botao onClick={() => setError(restoreAllPens(editor.store).error)}>{t('pen_restore_all')}</Botao>
            </>
          ) : undefined}
          onFechar={close}
        />}
    >
      {!ativa ? (
        <Aviso nivel="aviso">
          <strong>{t('pen_legacy_title')}</strong> {t('pen_legacy_body')}{' '}
          <Botao variante="primary" onClick={() => setError(applyNewPenTable(editor.store).error)}>{t('pen_legacy_apply')}</Botao>
        </Aviso>
      ) : null}
      <Abas ariaLabel={t('pen_title')} ativa={aba} onChange={(id) => setAba(id as AbaDePenas)} abas={ABAS.map((a) => ({ id: a.id, rotulo: t(a.rotulo) }))}>
        <div className="pen-painel">
        {aba === 'camadas' ? <PenasCamadas {...comum} />
          : aba === 'contornos' ? <PenasTabela key={aba} {...comum} titulo={t('pen_tab_outlines')} cols={['cut', 'view', 'elev', 'inner']} grupos={PEN_OUTLINE_GROUPS} />
          : aba === 'anotacao' ? <PenasTabela key={aba} {...comum} titulo={t('pen_tab_notes')} cols={['value']} grupos={[{ id: 'notes', linhas: PEN_NOTE_ROWS }]} />
          : aba === 'detalhamento' ? <PenasTabela key={aba} {...comum} titulo={t('pen_tab_detail')} cols={['value']} grupos={[{ id: 'detail', linhas: PEN_DETAIL_ROWS }]} />
          : aba === 'conferir' ? <PenasPreviaView table={comum.tabela} escalaInicial={escala} />
          : <><PenasConjuntos {...comum} /><PenasAvancado /></>}
        </div>
      </Abas>
      {error ? <Aviso nivel="erro">{error}</Aviso> : null}
    </Dialog>
  );
}

/** Valores mostrados (desligados) enquanto o projeto antigo ainda não aplicou a tabela nova. */
const PADRAO_VISUAL: PenTable = defaultPenTable();
