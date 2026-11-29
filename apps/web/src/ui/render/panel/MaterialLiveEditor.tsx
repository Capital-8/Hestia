import { memo, useEffect, useState, type ReactElement } from 'react';
import {
  TEXTURAS_BASICAS_MAPAS,
  normalizarMaterial,
  type AlvoMaterialElemento,
  type Material,
} from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { MaterialSphereThumb } from './MaterialSphereThumb.tsx';

export interface MaterialLiveEditorProps {
  material: Material;
  sphereUrl?: string | null;
  usageCount: number;
  pickedTarget?: AlvoMaterialElemento | null;
  readOnly?: boolean;
  advanced?: boolean;
  onBack?: () => void;
  onLiveChange: (material: Material) => void;
  onCommit: (material: Material) => void;
  onMakeUnique?: () => void;
  onUserImageFile?: (file: File) => void;
}

const BASIC_TEXTURES = Object.keys(TEXTURAS_BASICAS_MAPAS).sort();

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function patchMaterial(base: Material, updater: (cur: Material) => Material): Material {
  return normalizarMaterial(updater(structuredClone(base)));
}

/**
 * Editor ao vivo de um material com prévia de esfera PBR (~256 px), edição imediata
 * na cena durante arraste e 1 passo de desfazer ao soltar.
 */
export const MaterialLiveEditor = memo(function MaterialLiveEditor({
  material,
  sphereUrl,
  usageCount,
  pickedTarget,
  readOnly = false,
  advanced = false,
  onBack,
  onLiveChange,
  onCommit,
  onMakeUnique,
  onUserImageFile,
}: MaterialLiveEditorProps): ReactElement {
  const { t } = useT();
  const [draft, setDraft] = useState<Material>(material);
  const [userFileName, setUserFileName] = useState<string | null>(null);

  useEffect(() => {
    setDraft(material);
  }, [material]);

  const ap = draft.aparencia ?? {};
  const roughness = ap.rugosidade ?? Number(Math.max(0.02, 1 - draft.gloss * 0.75).toFixed(2));
  const metalness = ap.metal ?? 0;
  const normalEscala = ap.normalEscala ?? 1;
  const ior = ap.ior ?? 1.5;
  const emissivoCor = ap.emissivo?.cor ?? '#ffffff';
  const emissivoForca = ap.emissivo?.forca ?? 0;
  const tex = ap.textura;
  const scaleMeters = tex?.escalaMetros ?? 1;
  const rotationDeg = tex?.rotacao ?? 0;
  const variation = tex?.variacao === true;

  const isForeignTarget = pickedTarget !== null && pickedTarget !== undefined && pickedTarget.origem !== 'projeto';
  const canMakeUnique = Boolean(onMakeUnique && pickedTarget && (usageCount > 1 || isForeignTarget));

  const preview = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onLiveChange(next);
  };

  const commit = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onCommit(next);
  };

  return (
    <div className="rp-mat-editor" data-testid="material-live-editor">
      <div className="rp-mat-editor-top">
        {onBack ? (
          <button type="button" className="rp-btn" onClick={onBack}>
            ← {t('render.materials.back')}
          </button>
        ) : null}
        <span className="rp-mat-usage">{t('render.materials.usedIn', { n: usageCount })}</span>
      </div>

      <div className="rp-mat-stage-card">
        <MaterialSphereThumb material={draft} size={256} url={sphereUrl} />
        <div className="rp-mat-title-row">
          <strong className="rp-mat-name">{draft.name}</strong>
          {canMakeUnique ? (
            <button
              type="button"
              className="rp-btn rp-btn-primary"
              disabled={readOnly}
              onClick={onMakeUnique}
            >
              {t('render.materials.makeUnique')}
            </button>
          ) : null}
        </div>
        {isForeignTarget ? (
          <p className="rp-note">{t('render.materials.instanceScopeNote')}</p>
        ) : null}
      </div>

      {/* Cor */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-color">{t('render.materials.color')}</label>
        <div className="rp-mat-color-wrap">
          <input
            id="rp-mat-color"
            type="color"
            value={draft.color}
            disabled={readOnly}
            onChange={(e) => preview(patchMaterial(draft, (m) => ({ ...m, color: e.target.value })))}
            onBlur={() => commit(draft)}
          />
          <code className="rp-mat-hex">{draft.color.toUpperCase()}</code>
        </div>
      </div>

      {/* Textura CC0 / Imagem do usuário */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-tex">{t('render.materials.texture')}</label>
        <select
          id="rp-mat-tex"
          className="rp-select"
          value={tex?.imagemId ?? ''}
          disabled={readOnly}
          onChange={(e) => {
            const val = e.target.value;
            const next = patchMaterial(draft, (m) => {
              const nextAp = { ...(m.aparencia ?? {}) };
              if (!val) {
                delete nextAp.textura;
              } else {
                nextAp.textura = {
                  imagemId: val,
                  escalaMetros: m.aparencia?.textura?.escalaMetros ?? 1,
                  rotacao: m.aparencia?.textura?.rotacao ?? 0,
                  deslocamento: m.aparencia?.textura?.deslocamento ?? [0, 0],
                  repetir: true,
                  ...(m.aparencia?.textura?.variacao ? { variacao: true } : {}),
                };
              }
              return { ...m, aparencia: nextAp };
            });
            commit(next);
          }}
        >
          <option value="">{t('render.materials.noTexture')}</option>
          {BASIC_TEXTURES.map((id) => (
            <option key={id} value={`basica:${id}`}>{id}</option>
          ))}
        </select>
      </div>

      {onUserImageFile ? (
        <div className="rp-row">
          <label className="rp-label" htmlFor="rp-mat-user-img">{t('render.materials.userImage')}</label>
          <input
            id="rp-mat-user-img"
            className="rp-file-input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={readOnly}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setUserFileName(file.name);
              onUserImageFile(file);
            }}
          />
          {userFileName ? <span className="rp-hint">{userFileName}</span> : null}
        </div>
      ) : null}

      {tex ? (
        <>
          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-scale">
              {t('render.materials.scale')} ({scaleMeters.toFixed(2)} m)
            </label>
            <input
              id="rp-mat-scale"
              className="rp-slider"
              type="range"
              min={0.1}
              max={10}
              step={0.05}
              value={scaleMeters}
              disabled={readOnly}
              onChange={(e) => {
                const v = clamp(Number(e.target.value), 0.05, 50);
                preview(patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    textura: { ...(m.aparencia!.textura!), escalaMetros: v },
                  },
                })));
              }}
              onPointerUp={() => commit(draft)}
              onKeyUp={() => commit(draft)}
            />
          </div>

          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-rot">
              {t('render.materials.rotation')} ({Math.round(rotationDeg)}°)
            </label>
            <input
              id="rp-mat-rot"
              className="rp-slider"
              type="range"
              min={0}
              max={360}
              step={1}
              value={rotationDeg}
              disabled={readOnly}
              onChange={(e) => {
                const v = clamp(Number(e.target.value), 0, 360);
                preview(patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    textura: { ...(m.aparencia!.textura!), rotacao: v },
                  },
                })));
              }}
              onPointerUp={() => commit(draft)}
              onKeyUp={() => commit(draft)}
            />
          </div>

          <label className="rp-check">
            <input
              type="checkbox"
              checked={variation}
              disabled={readOnly}
              onChange={(e) => {
                const checked = e.target.checked;
                commit(patchMaterial(draft, (m) => {
                  const nextTex = { ...(m.aparencia!.textura!) };
                  if (checked) nextTex.variacao = true;
                  else delete nextTex.variacao;
                  return { ...m, aparencia: { ...(m.aparencia ?? {}), textura: nextTex } };
                }));
              }}
            />
            <span>{t('render.materials.variation')}</span>
          </label>
        </>
      ) : null}

      {/* Rugosidade e Metalicidade */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-rough">
          {t('render.materials.roughness')} ({roughness.toFixed(2)})
        </label>
        <input
          id="rp-mat-rough"
          className="rp-slider"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={roughness}
          disabled={readOnly}
          onChange={(e) => {
            const v = clamp(Number(e.target.value), 0, 1);
            preview(patchMaterial(draft, (m) => ({
              ...m,
              gloss: Number((1 - v).toFixed(4)),
              aparencia: { ...(m.aparencia ?? {}), rugosidade: v },
            })));
          }}
          onPointerUp={() => commit(draft)}
          onKeyUp={() => commit(draft)}
        />
      </div>

      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-metal">
          {t('render.materials.metalness')} ({metalness.toFixed(2)})
        </label>
        <input
          id="rp-mat-metal"
          className="rp-slider"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={metalness}
          disabled={readOnly}
          onChange={(e) => {
            const v = clamp(Number(e.target.value), 0, 1);
            preview(patchMaterial(draft, (m) => ({
              ...m,
              aparencia: { ...(m.aparencia ?? {}), metal: v },
            })));
          }}
          onPointerUp={() => commit(draft)}
          onKeyUp={() => commit(draft)}
        />
      </div>

      {/* Relevo (Normal) */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-bump">
          {t('render.materials.relief')} ({normalEscala.toFixed(2)})
        </label>
        <input
          id="rp-mat-bump"
          className="rp-slider"
          type="range"
          min={0}
          max={3}
          step={0.05}
          value={normalEscala}
          disabled={readOnly}
          onChange={(e) => {
            const v = clamp(Number(e.target.value), 0, 4);
            preview(patchMaterial(draft, (m) => ({
              ...m,
              aparencia: { ...(m.aparencia ?? {}), normalEscala: v },
            })));
          }}
          onPointerUp={() => commit(draft)}
          onKeyUp={() => commit(draft)}
        />
      </div>

      {/* Opacidade & IOR */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-opacity">
          {t('render.materials.opacity')} ({draft.opacity.toFixed(2)})
        </label>
        <input
          id="rp-mat-opacity"
          className="rp-slider"
          type="range"
          min={0.05}
          max={1}
          step={0.01}
          value={draft.opacity}
          disabled={readOnly}
          onChange={(e) => {
            const v = clamp(Number(e.target.value), 0.05, 1);
            preview(patchMaterial(draft, (m) => ({ ...m, opacity: v })));
          }}
          onPointerUp={() => commit(draft)}
          onKeyUp={() => commit(draft)}
        />
      </div>

      {draft.opacity < 1 || advanced ? (
        <div className="rp-row">
          <label className="rp-label" htmlFor="rp-mat-ior">
            {t('render.materials.ior')} ({ior.toFixed(2)})
          </label>
          <input
            id="rp-mat-ior"
            className="rp-slider"
            type="range"
            min={1}
            max={2.5}
            step={0.01}
            value={ior}
            disabled={readOnly}
            onChange={(e) => {
              const v = clamp(Number(e.target.value), 1, 3);
              preview(patchMaterial(draft, (m) => ({
                ...m,
                aparencia: { ...(m.aparencia ?? {}), ior: v },
              })));
            }}
            onPointerUp={() => commit(draft)}
            onKeyUp={() => commit(draft)}
          />
        </div>
      ) : null}

      {/* Emissão */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-emissive">
          {t('render.materials.emissive')} ({emissivoForca.toFixed(1)})
        </label>
        <div className="rp-mat-emissive-row">
          <input
            type="color"
            aria-label={t('render.materials.emissiveColor')}
            value={emissivoCor}
            disabled={readOnly}
            onChange={(e) => {
              const cor = e.target.value;
              preview(patchMaterial(draft, (m) => ({
                ...m,
                aparencia: {
                  ...(m.aparencia ?? {}),
                  emissivo: { cor, forca: m.aparencia?.emissivo?.forca ?? 0 },
                },
              })));
            }}
            onBlur={() => commit(draft)}
          />
          <input
            id="rp-mat-emissive"
            className="rp-slider"
            type="range"
            min={0}
            max={50}
            step={0.5}
            value={emissivoForca}
            disabled={readOnly}
            onChange={(e) => {
              const forca = clamp(Number(e.target.value), 0, 1000);
              preview(patchMaterial(draft, (m) => ({
                ...m,
                aparencia: {
                  ...(m.aparencia ?? {}),
                  emissivo: { cor: m.aparencia?.emissivo?.cor ?? '#ffffff', forca },
                },
              })));
            }}
            onPointerUp={() => commit(draft)}
            onKeyUp={() => commit(draft)}
          />
        </div>
      </div>
    </div>
  );
});
