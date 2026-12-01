import { useState, type ReactElement } from 'react';
import { createZip } from '@hestia/io';
import type { DxfLayerStyle } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { buildDxfBatch, dxfBatchTargetsOf } from '../../editor/dxfBatch.ts';
import type { DxfBatchGroup, DxfBatchSkip } from '../../editor/dxfBatch.types.ts';
import { dxfBatchRenderers } from '../../editor/dxfBatchRenderers.ts';
import { dxfLayerTableOf } from '../../editor/dxfExport.ts';
import {
  activeDxfTargetKey,
  defaultDxfSelection,
  defaultDxfUnitOf,
  DXF_UNIT_OPTIONS,
  dxfGroupRows,
  dxfGroupState,
  layerTargetOf,
} from '../../editor/dxfExportDialogModel.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { saveBytes } from '../../editor/saveBytes.ts';
import { Abas, Alternar, Aviso, Botao, Dica, LinhaCampo, Lista, Rodape, Secao } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { DxfLayerTable } from './DxfLayerTable.tsx';

/** Alvo da tabela de camadas vem do modelo puro (`layerTargetOf`), que preserva o `planId` da planta. */

const GROUP_HINT_KEYS: Record<DxfBatchGroup, keyof Dict> = {
  plantas: 'dlc_dxf_hint_plans',
  areas: 'dlc_dxf_hint_areas',
  cortes: 'dlc_dxf_hint_sections',
  pranchas: 'dlc_dxf_hint_sheets',
};

/**
 * Diálogo de exportação DXF em lote (fase 4), no fluxo do Revit: a lista vem do projeto (não das abas abertas), o usuário
 * marca desenhos e pranchas, escolhe unidade e nome, e o pacote sai num ZIP com pastas, manifest e LEIA-ME. A aba Camadas
 * mantém a tabela editável da fase 3 (vale para todos os arquivos do lote).
 */
export function DxfExportDialog(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const ui = useUi();
  const targets = dxfBatchTargetsOf(p);
  const groups = dxfGroupRows(targets);
  const [selected, setSelected] = useState<string[]>(() => defaultDxfSelection(targets, activeDxfTargetKey(ui)));
  const [units, setUnits] = useState(() => defaultDxfUnitOf(p));
  const [prefix, setPrefix] = useState(() => p.name.trim() || t('dlc_fallback_project_name'));
  const [pattern, setPattern] = useState('{tipo}-{nome}');
  const [roof, setRoof] = useState(ui.showRoofProjection);
  const [tab, setTab] = useState<'documentos' | 'camadas'>('documentos');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: string; count: number; zipName: string; skipped: DxfBatchSkip[] } | null>(null);
  const close = (): void => useUi.setState({ dialog: null });

  const toggle = (key: string): void => setSelected((atual) => (atual.includes(key) ? atual.filter((k) => k !== key) : [...atual, key]));
  const toggleGroup = (group: DxfBatchGroup): void => {
    const keys = targets.filter((t) => t.group === group).map((t) => t.key);
    const all = keys.every((k) => selected.includes(k));
    setSelected((atual) => (all ? atual.filter((k) => !keys.includes(k)) : [...new Set([...atual, ...keys])]));
  };

  const firstSelected = targets.find((t) => selected.includes(t.key)) ?? null;
  const layerTarget = tab === 'camadas' ? layerTargetOf(firstSelected, roof) : null;
  const rows = layerTarget ? dxfLayerTableOf(p, layerTarget) : [];
  const setStyle = (layer: string, patch: Partial<DxfLayerStyle>): void => {
    const row = rows.find((r) => r.name === layer);
    if (!row) return;
    editor.store.exec({ type: 'setDxfLayerStyle', layer, style: { ...row.style, ...patch } }, t('dlc_dxf_undo_layer_style'));
  };

  const doExport = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const built = buildDxfBatch(p, selected, { units, showRoofProjection: roof, prefix, pattern }, dxfBatchRenderers);
      const zip = createZip(built.files);
      const status = await saveBytes(built.zipName, zip);
      setDone({ status, count: built.files.filter((f) => f.path.endsWith('.dxf')).length, zipName: built.zipName, skipped: built.skipped });
      useUi.setState({ status: `DXF: ${status}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('dlc_err_unknown'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={t('btn_export_dxf')}
      sub={t('dlc_dxf_sub')}
      onClose={close}
      size="wide"
      footer={
        <Rodape
          esquerda={
            <Botao onClick={() => editor.store.exec({ type: 'resetDxfLayers' }, t('dlc_dxf_undo_reset_layers'))} disabled={!p.dxfLayers}>
              {t('dlc_dxf_reset_layers')}
            </Botao>
          }
          extras={<Botao onClick={close}>{done ? t('kit_fechar') : t('kit_cancelar')}</Botao>}
          onOk={() => void doExport()}
          okDesabilitado={busy || selected.length === 0}
          rotuloOk={
            busy
              ? t('dlc_dxf_generating')
              : selected.length === 0
                ? t('dlc_dxf_export_none')
                : t(selected.length === 1 ? 'dlc_dxf_export_one' : 'dlc_dxf_export_many', { n: selected.length })
          }
        />
      }
    >
      <Abas
        ariaLabel={t('btn_export_dxf')}
        abas={[
          { id: 'documentos', rotulo: t('dlc_dxf_tab_docs', { n: selected.length }) },
          { id: 'camadas', rotulo: t('dlc_dxf_tab_layers') },
        ]}
        ativa={tab}
        onChange={(id) => setTab(id as 'documentos' | 'camadas')}
      >
        {tab === 'documentos' ? (
          <div className="dxf-cols">
            <div className="dxf-list">
              {groups.map((row) => (
                <div key={row.group} className="dlg-mb">
                  <div className="dlg-row dlg-mb-sm">
                    <Alternar
                      checked={dxfGroupState(targets, selected, row.group) === 'all'}
                      mixed={dxfGroupState(targets, selected, row.group) === 'some'}
                      onChange={() => toggleGroup(row.group)}
                    >
                      {row.label}
                    </Alternar>
                    <span className="dlg-small dlg-muted">— {t(GROUP_HINT_KEYS[row.group])}</span>
                  </div>
                  <ul className="dlg-list dlg-indent">
                    {row.targets.map((alvo) => (
                      <li key={alvo.key}>
                        <Alternar checked={selected.includes(alvo.key)} onChange={() => toggle(alvo.key)}>
                          <span>{alvo.label}</span>
                          {alvo.kind === 'section' && <span className="dlg-small dlg-muted">({t(alvo.elevation ? 'dlc_kind_elevation' : 'dlc_kind_section')})</span>}
                          {alvo.kind === 'sheet' && <span className="dlg-small dlg-muted">({t('dlc_kind_sheet')})</span>}
                        </Alternar>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="dxf-options">
              <Secao titulo={t('dlc_options')}>
                <LinhaCampo rotulo={t('dlc_unit')}>
                  {(id) => (
                    <Lista
                      id={id}
                      ariaLabel={t('dlc_aria_dxf_unit')}
                      value={units}
                      onChange={(v) => setUnits(v as typeof units)}
                      opcoes={DXF_UNIT_OPTIONS.map((o) => ({ valor: o.value, rotulo: o.label }))}
                    />
                  )}
                </LinhaCampo>
                <div className="dlg-mb-sm">
                  <Alternar checked={roof} onChange={setRoof}>{t('dlc_dxf_roof_projection')}</Alternar>
                </div>
                <LinhaCampo rotulo={t('dlc_prefix')}>
                  {(id) => <input id={id} className="input wide" value={prefix} onChange={(e) => setPrefix(e.target.value)} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('dlc_dxf_file_pattern')}>
                  {(id) => <input id={id} className="input wide" value={pattern} onChange={(e) => setPattern(e.target.value)} />}
                </LinhaCampo>
                <Dica>{t('dlc_dxf_tokens_hint')}</Dica>
                {done ? (
                  <div className="dlg-done" role="status">
                    <p>
                      {t(done.count === 1 ? 'dlc_dxf_done_one' : 'dlc_dxf_done_many', { n: done.count, zip: done.zipName })} {done.status}
                    </p>
                    {done.skipped.length > 0 && (
                      <ul>
                        {done.skipped.map((s) => <li key={s.key}>{s.label}: {s.reason}</li>)}
                      </ul>
                    )}
                  </div>
                ) : null}
                {error ? <Aviso nivel="erro">{error}</Aviso> : null}
              </Secao>
            </div>
          </div>
        ) : (
          <>
            <Dica>{layerTarget ? t('dlc_dxf_layers_hint') : t('dlc_dxf_layers_hint_sheets')}</Dica>
            {rows.length > 0 ? <DxfLayerTable rows={rows} onStyle={setStyle} /> : null}
          </>
        )}
      </Abas>
    </Dialog>
  );
}
