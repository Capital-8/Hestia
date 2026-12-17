/**
 * Seção Ambiente 360 (HDRI) do painel Render (0.3.0).
 *
 * Grava em `Project.render.atmosphere.sky.skybox`: arquivo `.hdr`/`.exr` (`.png`/`.jpg` são convertidos
 * para `.hdr` RGBE linear no navegador), alternância "Usar como iluminação", alinhamento solar ao
 * ponto mais brilhante, rotação 0–360° e brilho 0–2.
 */

import { memo, useRef, useState, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_SKYBOX,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderSkybox,
} from '@hestia/model';
import { t, useI18n, useT } from '../../../editor/i18n.ts';
import { salvarHdriNoDesktop } from '../../../render/integracao/armazemTexturas.ts';
import { Icon } from '../../Icon.tsx';
import { DecimalField } from './DecimalField.tsx';
import { Frame, ToggleField } from './fields.tsx';
import { skyboxPatch } from './projectSettings.ts';

/** Resumo de uma linha exibido no cabeçalho retrátil da seção HDRI. */
export function hdriSummary(skybox: RenderSkybox): string {
  const lang = useI18n.getState().lang;
  if (!skybox.file) return t(lang, 'render.hdri.summary.none');
  const lighting = t(lang, skybox.useAsLighting ?? true ? 'render.toggle.on' : 'render.toggle.off');
  return t(lang, 'render.hdri.summary.active', {
    file: skybox.file,
    lighting,
    rot: Math.round(skybox.rotation),
  });
}

export interface HdriSectionProps {
  skybox: RenderSkybox;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const HdriSection = memo(function HdriSection({
  skybox,
  disabled,
  disabledReason,
  onCommit,
  onPreview,
}: HdriSectionProps): ReactElement {
  const { t: tr } = useT();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const hasFile = typeof skybox.file === 'string' && skybox.file.length > 0;
  const lightingEnabled = skybox.useAsLighting ?? true;
  const fieldDisabled = disabled || busy;

  const handleFileChange = async (file: File): Promise<void> => {
    setFileError(null);
    setBusy(true);
    try {
      const stored = await salvarHdriNoDesktop(file);
      onCommit(skyboxPatch({ file: stored.file, hash: stored.hash }), 'render.undo.hdriFile');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-fields">
      <Frame
        id="rp-hdri-file"
        label={tr('render.hdri.file')}
        scope="project"
        hint={tr('render.hdri.file.hint')}
        error={fileError}
        disabled={fieldDisabled}
        disabledReason={disabledReason}
        onReset={
          hasFile
            ? () => {
                setFileError(null);
                onCommit(skyboxPatch({ file: null, hash: undefined }), 'render.undo.clearHdriFile');
              }
            : undefined
        }
      >
        <div className="rp-img-slot" data-slot-id="hdri-360">
          <div className="rp-img-slot-head">
            <span className="rp-img-name" title={skybox.file ?? tr('render.hdri.file.empty')}>
              {busy ? tr('render.hdri.saving') : (skybox.file ?? tr('render.hdri.file.empty'))}
            </span>
            <div className="rp-img-actions">
              <button
                type="button"
                className="rp-icon-btn"
                disabled={fieldDisabled}
                title={tr('render.hdri.file.pick')}
                aria-label={tr('render.hdri.file.pick')}
                onClick={() => fileRef.current?.click()}
              >
                <Icon name="folder" size={14} />
              </button>
              <input
                ref={fileRef}
                id="rp-hdri-file"
                type="file"
                accept=".hdr,.exr,.png,.jpg,.jpeg,image/png,image/jpeg,image/webp"
                className="rp-sr-only"
                disabled={fieldDisabled}
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen) void handleFileChange(chosen);
                }}
              />
              {hasFile ? (
                <button
                  type="button"
                  className="rp-icon-btn"
                  disabled={fieldDisabled}
                  title={tr('render.hdri.file.clear')}
                  aria-label={tr('render.hdri.file.clear')}
                  onClick={() => {
                    setFileError(null);
                    onCommit(skyboxPatch({ file: null, hash: undefined }), 'render.undo.clearHdriFile');
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </Frame>

      <ToggleField
        id="rp-hdri-use-as-lighting"
        label={tr('render.hdri.useAsLighting')}
        scope="project"
        checked={lightingEnabled}
        hint={tr('render.hdri.useAsLighting.hint')}
        disabled={fieldDisabled || !hasFile}
        disabledReason={disabled ? disabledReason : !hasFile ? tr('render.hdri.file.empty') : undefined}
        onCommit={(useAsLighting) => onCommit(skyboxPatch({ useAsLighting }), 'render.undo.hdriLighting')}
        onReset={() => onCommit(skyboxPatch({ useAsLighting: true }), 'render.undo.resetHdriLighting')}
      />

      <ToggleField
        id="rp-hdri-sun-from-brightest"
        label={tr('render.hdri.sunFromBrightest')}
        scope="project"
        checked={skybox.sunFromBrightest}
        hint={tr('render.hdri.sunFromBrightest.hint')}
        disabled={fieldDisabled || !hasFile || !lightingEnabled}
        disabledReason={disabledReason}
        onCommit={(sunFromBrightest) => onCommit(skyboxPatch({ sunFromBrightest }), 'render.undo.hdriSunAlign')}
        onReset={() =>
          onCommit(skyboxPatch({ sunFromBrightest: DEFAULT_RENDER_SKYBOX.sunFromBrightest }), 'render.undo.resetHdriSunAlign')
        }
      />

      {/* units-ok: rotação angular em graus no horizonte */}
      <DecimalField
        id="rp-hdri-rotation"
        unit="°"
        label={tr('render.hdri.rotation')}
        scope="project"
        value={skybox.rotation}
        min={0}
        max={360}
        step={1}
        hint={tr('render.hdri.rotation.hint')}
        disabled={fieldDisabled || !hasFile}
        disabledReason={disabled ? disabledReason : !hasFile ? tr('render.hdri.file.empty') : undefined}
        onCommit={(rotation) => onCommit(skyboxPatch({ rotation }), 'render.undo.hdriRotation')}
        onPreview={(rotation) => onPreview?.(skyboxPatch({ rotation }))}
        onReset={() => onCommit(skyboxPatch({ rotation: DEFAULT_RENDER_SKYBOX.rotation }), 'render.undo.resetHdriRotation')}
      />

      <DecimalField
        id="rp-hdri-brightness"
        label={tr('render.hdri.brightness')}
        scope="project"
        value={skybox.brightness}
        min={0}
        max={2}
        step={0.05}
        hint={tr('render.hdri.brightness.hint')}
        disabled={fieldDisabled || !hasFile}
        disabledReason={disabled ? disabledReason : !hasFile ? tr('render.hdri.file.empty') : undefined}
        onCommit={(brightness) => onCommit(skyboxPatch({ brightness }), 'render.undo.hdriBrightness')}
        onPreview={(brightness) => onPreview?.(skyboxPatch({ brightness }))}
        onReset={() => onCommit(skyboxPatch({ brightness: DEFAULT_RENDER_SKYBOX.brightness }), 'render.undo.resetHdriBrightness')}
      />
    </div>
  );
});
