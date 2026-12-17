/**
 * Seção Ambiente 360 (HDRI) do painel Render (0.3.0).
 *
 * Grava em `Project.render.atmosphere.sky.skybox`: arquivo `.hdr`/`.exr` (`.png`/`.jpg` são convertidos
 * para `.hdr` RGBE linear no navegador), alternância "Usar como iluminação", alinhamento solar ao
 * ponto mais brilhante, rotação 0–360° e brilho 0–2.
 */

import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_SKYBOX,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderSkybox,
} from '@hestia/model';
import { t, useI18n, useT } from '../../../editor/i18n.ts';
import {
  aplicarItemDaGaleria,
  arquivoNoProjeto,
  dependenciasTauriGaleria,
  HDRI_GALERIA_GRUPOS,
  HDRI_GALERIA_ITENS,
  situacaoDaGaleria,
  type GrupoHdriGaleria,
  type ItemHdriGaleria,
  type SituacaoItemGaleria,
} from '../../../render/hdriGaleria/galeria.ts';
import { salvarHdriNoDesktop } from '../../../render/integracao/armazemTexturas.ts';
import { Icon } from '../../Icon.tsx';
import { Botao } from '../../kit/index.ts';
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

const GALERIA_DEPENDENCIAS = dependenciasTauriGaleria();

const CHAVE_GRUPO = {
  ceus: 'render.hdri.gallery.group.ceus',
  estudio: 'render.hdri.gallery.group.estudio',
} as const satisfies Record<GrupoHdriGaleria, string>;

const CHAVE_ITEM = {
  'ceu-limpo': 'render.hdri.gallery.item.ceu-limpo',
  'parcialmente-nublado': 'render.hdri.gallery.item.parcialmente-nublado',
  nublado: 'render.hdri.gallery.item.nublado',
  'por-do-sol': 'render.hdri.gallery.item.por-do-sol',
  crepusculo: 'render.hdri.gallery.item.crepusculo',
  estudio: 'render.hdri.gallery.item.estudio',
} as const;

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
  const [listagem, setListagem] = useState<{ desktop: boolean; presentes: readonly string[] } | null>(null);

  useEffect(() => {
    let vivo = true;
    GALERIA_DEPENDENCIAS.listarPresentes()
      .then((resultado) => {
        if (vivo) setListagem(resultado);
      })
      .catch(() => {
        if (vivo) setListagem({ desktop: true, presentes: [] });
      });
    return () => {
      vivo = false;
    };
  }, []);

  const situacao = situacaoDaGaleria(HDRI_GALERIA_ITENS, listagem);

  const aplicarDaGaleria = async (item: ItemHdriGaleria): Promise<void> => {
    setFileError(null);
    setBusy(true);
    try {
      const aplicado = await aplicarItemDaGaleria(item, GALERIA_DEPENDENCIAS);
      onCommit(
        skyboxPatch({ file: aplicado.file, hash: aplicado.hash, showBackground: aplicado.showBackground }),
        'render.undo.hdriGallery',
      );
    } catch {
      setFileError(tr('render.hdri.gallery.error'));
    } finally {
      setBusy(false);
    }
  };

  const hasFile = typeof skybox.file === 'string' && skybox.file.length > 0;
  const lightingEnabled = skybox.useAsLighting ?? true;
  const showBackground = skybox.showBackground ?? true;
  const fieldDisabled = disabled || busy;
  const motivoItem = (situacaoItem: SituacaoItemGaleria): string | undefined => {
    if (situacaoItem.disponivel || situacaoItem.motivo === 'carregando') return undefined;
    return situacaoItem.motivo === 'desktop' ? tr('render.hdri.gallery.unavailable.desktop') : tr('render.hdri.gallery.unavailable.missing');
  };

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
        id="rp-hdri-gallery"
        label={tr('render.hdri.gallery.title')}
        scope="project"
        hint={tr('render.hdri.gallery.hint')}
        error={fileError}
        disabled={fieldDisabled}
        disabledReason={disabledReason}
      >
        {HDRI_GALERIA_GRUPOS.map((grupo: GrupoHdriGaleria) => (
          <div key={grupo} className="rp-field">
            <div className="rp-field-head" data-group={`hdri-${grupo}`}>
              <span className="rp-label">{tr(CHAVE_GRUPO[grupo])}</span>
            </div>
            <div className="rp-mat-grid" role="group" aria-label={tr(CHAVE_GRUPO[grupo])}>
              {HDRI_GALERIA_ITENS.filter((item) => item.grupo === grupo).map((item) => {
                const situacaoItem = situacao[item.id] ?? { disponivel: false as const, motivo: 'carregando' as const };
                const motivo = motivoItem(situacaoItem);
                const aplicado = skybox.file === arquivoNoProjeto(item);
                const desabilitado = fieldDisabled || !situacaoItem.disponivel;
                const nome = tr(CHAVE_ITEM[item.id as keyof typeof CHAVE_ITEM]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="rp-mat-card"
                    aria-pressed={aplicado}
                    aria-label={motivo ? `${nome} (${motivo})` : nome}
                    disabled={desabilitado}
                    title={motivo ?? nome}
                    data-hdri-gallery={item.id}
                    style={{
                      ...(aplicado ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' } : {}),
                      ...(desabilitado ? { opacity: 0.5, cursor: 'default' } : {}),
                    }}
                    onClick={() => void aplicarDaGaleria(item)}
                  >
                    <img
                      src={`${import.meta.env.BASE_URL ?? '/'}${item.miniatura}`}
                      alt=""
                      loading="lazy"
                      style={{ width: '100%', aspectRatio: '2 / 1', objectFit: 'cover', borderRadius: 'var(--r)' }}
                    />
                    <span className="rp-mat-card-name">{nome}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="rp-field">
          <Botao variante="small" disabled={fieldDisabled} data-hdri-gallery="proprio" onClick={() => fileRef.current?.click()}>
            {tr('render.hdri.gallery.own')}
          </Botao>
        </div>
      </Frame>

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
        id="rp-hdri-show-background"
        label={tr('render.hdri.showBackground')}
        scope="project"
        checked={showBackground}
        hint={tr('render.hdri.showBackground.hint')}
        disabled={fieldDisabled || !hasFile}
        disabledReason={disabled ? disabledReason : !hasFile ? tr('render.hdri.file.empty') : undefined}
        onCommit={(mostrar) => onCommit(skyboxPatch({ showBackground: mostrar }), 'render.undo.hdriShowBackground')}
        onReset={() => onCommit(skyboxPatch({ showBackground: true }), 'render.undo.resetHdriShowBackground')}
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
