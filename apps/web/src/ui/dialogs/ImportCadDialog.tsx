import { useState, type ReactElement } from 'react';
import { parseDxfText, type DxfImportResult } from '@hestia/io';
import type { CadUnit } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { importCadFile } from '../../editor/cadImport.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Aviso, LinhaCampo, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/** Unidades do DXF, com a chave do rótulo do seletor. */
const UNITS: ReadonlyArray<{ value: CadUnit; labelKey: keyof Dict }> = [
  { value: 'mm', labelKey: 'dlc_unit_mm' },
  { value: 'cm', labelKey: 'dlc_unit_cm' },
  { value: 'm', labelKey: 'dlc_unit_m' },
  { value: 'ft', labelKey: 'dlc_unit_ft' },
  { value: 'in', labelKey: 'dlc_unit_in' },
];

/** Número digitado; vírgula vira ponto; vazio/inválido cai no padrão. */
const num = (text: string, fallback: number): number => {
  const v = Number(text.replace(',', '.'));
  return Number.isFinite(v) ? v : fallback;
};

const semExtensao = (name: string): string => name.replace(/\.dxf$/i, '');

/**
 * Diálogo "Importar CAD (DXF)": escolhe o arquivo, mostra o resumo (camadas, traços, textos, unidade detectada e avisos) e
 * insere no nível com ponto, rotação e escala. O desenho entra como um objeto só (`CadDrawing`), com as camadas do arquivo;
 * a unidade padrão é a detectada no `$INSUNITS`, e o usuário pode trocar.
 */
export function ImportCadDialog(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<DxfImportResult | null>(null);
  const [levelId, setLevelId] = useState(() => useUi.getState().levelId);
  const [unit, setUnit] = useState<CadUnit>('m');
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [rotation, setRotation] = useState('0');
  const [scale, setScale] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = (): void => useUi.setState({ dialog: null });

  const choose = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    setFile(f);
    setError(null);
    setPreview(null);
    try {
      const r = parseDxfText(await f.text(), semExtensao(f.name), lang);
      setPreview(r);
      setUnit(r.unit);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('dlc_err_cad_read'));
    }
  };

  const doImport = async (): Promise<void> => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const cad = await importCadFile(file, {
        levelId,
        unit,
        at: { x: num(x, 0), y: num(y, 0) },
        rotation: num(rotation, 0),
        scale: num(scale, 1),
        name: semExtensao(file.name),
      }, lang);
      editor.store.exec({ type: 'addCadDrawing', cad }, t('dlc_undo_insert_cad'));
      useUi.setState({ dialog: null, status: { key: 'dlc_status_cad_imported', args: { name: cad.name } } });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('dlc_err_cad_import'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={t('dlc_import_cad')}
      sub={t('dlc_import_cad_sub')}
      onClose={close}
      size="mid"
      footer={
        <Rodape
          onCancelar={close}
          onOk={() => void doImport()}
          okDesabilitado={!file || busy}
          rotuloOk={busy ? t('dlc_importing') : t('dlc_btn_import')}
        />
      }
    >
      <LinhaCampo rotulo={t('dlc_cad_file')}>
        {(id) => (
          <input
            id={id}
            type="file"
            accept=".dxf"
            aria-label={t('dlc_cad_file')}
            onChange={(e) => void choose(e.target.files?.[0])}
          />
        )}
      </LinhaCampo>

      {preview ? (
        <p className="dlg-muted dlg-mb-sm" role="status">
          <b>{preview.name}</b> — {t('dlc_cad_preview', { layers: preview.layers.length, paths: preview.paths.length, texts: preview.texts.length })}
          {' '}{t('dlc_cad_detected_unit')} <b>{preview.unit}</b>.
          {preview.warnings.length > 0 && (
            <>
              <br />
              {t('dlc_cad_warnings')} {preview.warnings.slice(0, 4).join(' · ')}
              {preview.warnings.length > 4 ? ` · +${preview.warnings.length - 4}` : ''}
            </>
          )}
        </p>
      ) : null}

      <LinhaCampo rotulo={t('col_level')} id="cad-level">
        {(id) => (
          <Lista
            id={id}
            value={levelId}
            onChange={setLevelId}
            opcoes={p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))}
          />
        )}
      </LinhaCampo>

      <LinhaCampo rotulo={t('dlc_unit')} id="cad-unit">
        {(id) => (
          <Lista
            id={id}
            value={unit}
            onChange={(v) => setUnit(v as CadUnit)}
            opcoes={UNITS.map((u) => ({ valor: u.value, rotulo: t(u.labelKey) }))}
          />
        )}
      </LinhaCampo>

      <LinhaCampo rotulo={t('dlc_cad_insert_xy')} id="cad-x">
        <span className="dlg-row">
          <input id="cad-x" className="input dlg-w90" value={x} onChange={(e) => setX(e.target.value)} aria-label={t('dlc_cad_insert_xy')} />
          <input aria-label={t('dlc_aria_cad_insert_y')} className="input dlg-w90" value={y} onChange={(e) => setY(e.target.value)} />
        </span>
      </LinhaCampo>

      <LinhaCampo rotulo={t('dlc_rotation')} id="cad-rot">
        {(id) => <input id={id} className="input dlg-w90" value={rotation} onChange={(e) => setRotation(e.target.value)} />}
      </LinhaCampo>

      <LinhaCampo rotulo={t('scale')} id="cad-scale">
        {(id) => <input id={id} className="input dlg-w90" value={scale} onChange={(e) => setScale(e.target.value)} />}
      </LinhaCampo>

      {error ? <Aviso nivel="erro">{error}</Aviso> : null}
    </Dialog>
  );
}
