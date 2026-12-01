import { useMemo, useState, type ReactElement } from 'react';
import type { FurnitureImportedModel } from '@hestia/io';
import type { FurnitureCategory } from '@hestia/model';
import {
  FILE_UNITS,
  FURNITURE_CATEGORIES,
  initialMaterialEdits,
  scaleForTarget,
  summarizeModel,
  UNIT_FACTOR,
  UP_CHOICES,
  type FileUnit,
  type MaterialEdit,
  type UpChoice,
} from '../../editor/furniture/importModel.ts';
import { fmtNum, useT, type Dict } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, Dica, Lista, Secao } from '../kit/index.ts';

export const UNIT_KEY: Record<FileUnit, keyof Dict> = { m: 'fur_unit_m', cm: 'fur_unit_cm', mm: 'fur_unit_mm', in: 'fur_unit_in', ft: 'fur_unit_ft' };
export const UP_KEY: Record<UpChoice, keyof Dict> = { auto: 'fur_up_auto', y: 'fur_up_y', z: 'fur_up_z' };
const catKey = (c: FurnitureCategory): keyof Dict => `fur_cat_${c}` as keyof Dict;
const AXES: ReadonlyArray<{ axis: 0 | 1 | 2; key: keyof Dict }> = [
  { axis: 0, key: 'fur_size_w' },
  { axis: 1, key: 'fur_size_d' },
  { axis: 2, key: 'fur_size_h' },
];

/** Dados do formulário de revisão no momento de adicionar. */
export interface AddForm {
  name: string;
  unit: FileUnit;
  up: UpChoice;
  /** Multiplicadores extras por eixo final (tamanho digitado); 1 = nenhum. */
  axisScale: [number, number, number];
  edits: MaterialEdit[];
}

/** Seletores de unidade de origem e de eixo "para cima" (usados na revisão e no lote). */
export function UnitUpFields({ unit, up, onUnit, onUp }: { unit: FileUnit; up: UpChoice; onUnit: (u: FileUnit) => void; onUp: (u: UpChoice) => void }): ReactElement {
  const { t } = useT();
  return (
    <>
      <label htmlFor="fur-unit">{t('fur_unit')}</label>
      <span>
        <Lista
          id="fur-unit"
          value={unit}
          onChange={(v) => onUnit(v as FileUnit)}
          opcoes={FILE_UNITS.map((u) => ({ valor: u, rotulo: t(UNIT_KEY[u]) }))}
        />
        <span className="dlg-file-text">{t('fur_unit_hint')}</span>
      </span>
      <label htmlFor="fur-up">{t('fur_up')}</label>
      <span>
        <Lista
          id="fur-up"
          value={up}
          onChange={(v) => onUp(v as UpChoice)}
          opcoes={UP_CHOICES.map((u) => ({ valor: u, rotulo: t(UP_KEY[u]) }))}
        />
        <span className="dlg-file-text">{t('fur_up_hint')}</span>
      </span>
    </>
  );
}

/** Revisão do que foi lido: nome, unidade, eixo, tamanho final e materiais; "Adicionar" entrega o formulário. */
export function ReviewForm({ model, adding, onAdd }: { model: FurnitureImportedModel; adding: boolean; onAdd: (place: boolean, form: AddForm) => void }): ReactElement {
  const { t, lang } = useT();
  const [name, setName] = useState(model.name);
  const [unit, setUnit] = useState<FileUnit>('m');
  const [up, setUp] = useState<UpChoice>('auto');
  const [keep, setKeep] = useState(true);
  const [axisScale, setAxisScale] = useState<[number, number, number]>([1, 1, 1]);
  const [edits, setEdits] = useState<MaterialEdit[]>(() => initialMaterialEdits(model));
  // Dimensões com unidade e eixo, SEM o tamanho digitado: a base para recalcular a escala.
  const base = useMemo(() => summarizeModel(model, UNIT_FACTOR[unit], up), [model, unit, up]);
  const dims = base.dims.map((d, i) => d * axisScale[i]!);
  const changeUnit = (u: FileUnit): void => { setUnit(u); setAxisScale([1, 1, 1]); };
  const changeUp = (u: UpChoice): void => { setUp(u); setAxisScale([1, 1, 1]); };
  const form: AddForm = { name, unit, up, axisScale, edits };
  return (
    <div data-testid="fur-ready">
      <Secao titulo={t('fur_read_title')}>
        <p className="dlg-m0-b" role="status">
          <b>{model.sourceFileName}</b> — {t('fur_read_summary', { vertices: fmtNum(base.vertices, 0, lang), triangles: fmtNum(base.triangles, 0, lang), parts: base.parts, textures: base.textures })}
        </p>

        {model.warnings.length > 0 ? (
          <div className="dlg-mb">
            <b>{t('fur_warnings')}</b>
            <ul data-testid="fur-warnings" className="dlg-list dlg-indent">
              {model.warnings.map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          </div>
        ) : null}

        <div className="dlg-grid dlg-grid-2 dlg-mb">
          <label htmlFor="fur-name">{t('fur_name')}</label>
          <input id="fur-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          <UnitUpFields unit={unit} up={up} onUnit={changeUnit} onUp={changeUp} />
        </div>
      </Secao>

      <Secao titulo={t('fur_size_title')}>
        <div data-testid="fur-dims" className="dlg-row dlg-mb-sm">
          {AXES.map(({ axis, key }) => (
            <label key={axis} className="dlg-row-nowrap">
              {t(key)}
              <CampoNumero id={`fur-size-${axis}`} value={dims[axis]!} quantity="length" min={0.001} width={90} onCommit={(v) => setAxisScale(scaleForTarget(base.dims, axis, v, keep, axisScale))} />
            </label>
          ))}
          <Alternar checked={keep} onChange={setKeep}>{t('fur_keep_ratio')}</Alternar>
          <Botao disabled={axisScale.every((v) => v === 1)} onClick={() => setAxisScale([1, 1, 1])}>{t('fur_size_reset')}</Botao>
        </div>
        <Dica>{t('fur_size_hint')}</Dica>
      </Secao>

      {model.materials.length > 0 ? (
        <Secao titulo={t('fur_materials')}>
          <table className="dlg-table">
            <tbody>
              {model.materials.map((m, i) => {
                const e = edits[i];
                if (!e) return null;
                const patch = (p: Partial<MaterialEdit>): void => setEdits((cur) => cur.map((x, k) => (k === i ? { ...x, ...p } : x)));
                const hasTex = m.textureIndex !== undefined;
                return (
                  <tr key={i}>
                    <td className="dlg-pad">{m.name}</td>
                    <td>
                      <Lista
                        ariaLabel={`${t('fur_mat_category')}: ${m.name}`}
                        value={e.category}
                        onChange={(v) => patch({ category: v as FurnitureCategory })}
                        opcoes={FURNITURE_CATEGORIES.map((c) => ({ valor: c, rotulo: t(catKey(c)) }))}
                      />
                    </td>
                    <td>
                      <input type="color" aria-label={`${t('fur_mat_color')}: ${m.name}`} value={e.color} onChange={(ev) => patch({ color: ev.target.value })} />
                    </td>
                    <td>
                      <Alternar checked={hasTex && e.useEmbeddedTexture} disabled={!hasTex} onChange={(v) => patch({ useEmbeddedTexture: v })}>
                        <span className="dlg-sr-only">{`${t('fur_mat_texture')}: ${m.name}`}</span>
                        {t('fur_mat_texture')}
                      </Alternar>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Secao>
      ) : null}

      <div className="dlg-actions">
        <Botao data-testid="fur-add" disabled={adding || !name.trim()} onClick={() => onAdd(false, form)}>{adding ? t('fur_adding') : t('fur_add')}</Botao>
        <Botao variante="primary" data-testid="fur-add-place" disabled={adding || !name.trim()} onClick={() => onAdd(true, form)}>{t('fur_add_place')}</Botao>
      </div>
    </div>
  );
}
