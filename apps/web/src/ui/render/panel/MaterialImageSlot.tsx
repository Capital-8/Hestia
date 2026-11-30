import { memo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { TEXTURAS_BASICAS_MAPAS } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';

const BASIC_TEXTURES = Object.keys(TEXTURAS_BASICAS_MAPAS).sort();

export interface MaterialImageSlotProps {
  id: string;
  label: string;
  mapId?: string;
  previewColor?: string;
  disabled?: boolean;
  onSelectCatalogMap: (imagemId: string) => void;
  onClearMap: () => void;
  onSelectUserFile?: (file: File) => void;
}

/** Slot visual de textura com miniatura, troca pela biblioteca CC0, arquivo local e limpeza. */
export const MaterialImageSlot = memo(function MaterialImageSlot({
  id,
  label,
  mapId,
  previewColor = '#6b7280',
  disabled = false,
  onSelectCatalogMap,
  onClearMap,
  onSelectUserFile,
}: MaterialImageSlotProps): ReactElement {
  const { t } = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const activeName = mapId ? mapId.replace(/^basica:/, '') : null;

  return (
    <div className="rp-img-slot" data-slot-id={id}>
      <div className="rp-img-slot-head">
        <span className="rp-label">{label}</span>
        <div className="rp-img-actions">
          <button
            type="button"
            className="rp-icon-btn"
            disabled={disabled}
            title={t('render.materials.mapLibrary')}
            aria-label={t('render.materials.mapLibrary')}
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((prev) => !prev)}
          >
            <Icon name="image" size={14} />
          </button>
          {onSelectUserFile ? (
            <>
              <button
                type="button"
                className="rp-icon-btn"
                disabled={disabled}
                title={t('render.materials.mapFile')}
                aria-label={t('render.materials.mapFile')}
                onClick={() => fileRef.current?.click()}
              >
                <Icon name="folder" size={14} />
              </button>
              <input
                ref={fileRef}
                id={`rp-file-${id}`}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="rp-sr-only"
                disabled={disabled}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onSelectUserFile(file);
                  e.target.value = '';
                }}
              />
            </>
          ) : null}
          {activeName ? (
            <button
              type="button"
              className="rp-icon-btn"
              disabled={disabled}
              title={t('render.materials.mapRemove')}
              aria-label={t('render.materials.mapRemove')}
              onClick={() => {
                setPickerOpen(false);
                onClearMap();
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="rp-img-slot-card">
        <span
          className={`rp-img-thumb${activeName ? ' has-map' : ''}`}
          style={activeName ? { '--rp-map-tint': previewColor } as CSSProperties : undefined}
          aria-hidden="true"
        >
          <Icon name={activeName ? 'layers' : 'image'} size={15} />
        </span>
        <span className="rp-img-name" title={activeName ?? t('render.materials.mapEmpty')}>
          {activeName ?? t('render.materials.mapEmpty')}
        </span>
      </div>

      {pickerOpen ? (
        <select
          id={`rp-select-${id}`}
          className="rp-select rp-img-catalog-select"
          aria-label={t('render.materials.mapLibrary')}
          value={mapId ?? ''}
          disabled={disabled}
          onChange={(e) => {
            const val = e.target.value;
            if (!val) onClearMap();
            else onSelectCatalogMap(val);
            setPickerOpen(false);
          }}
        >
          <option value="">{t('render.materials.noTexture')}</option>
          {BASIC_TEXTURES.map((texId) => (
            <option key={texId} value={`basica:${texId}`}>
              {texId}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
});
