import { memo, useEffect, useState, type ReactElement } from 'react';
import {
  DEFAULT_MATERIALS,
  MATERIAL_TIPOS_RENDER,
  aplicarTipoMaterial,
  atualizarTransformacaoMapaMm,
  canaisVisiveisParaTipo,
  inferirTipoMaterial,
  normalizarMaterial,
  restaurarMaterialPadrao,
  rugosidadeEfetiva,
  transformacaoMapaEmMm,
  type AlvoMaterialElemento,
  type Material,
  type MaterialRelevoTipo,
  type MaterialTipoRender,
} from '@hestia/model';
import { useT, type Dict } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { MaterialChannelAccordion } from './MaterialChannelAccordion.tsx';
import { MaterialImageSlot } from './MaterialImageSlot.tsx';
import { MaterialSphereThumb } from './MaterialSphereThumb.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';

export type StudioPreset = 'neutral' | 'light' | 'dark';

export interface MaterialLiveEditorProps {
  material: Material;
  originalMaterial?: Material;
  sphereUrl?: string | null;
  studio?: StudioPreset;
  usageCount: number;
  pickedTarget?: AlvoMaterialElemento | null;
  readOnly?: boolean;
  advanced?: boolean;
  onBack?: () => void;
  onChangeStudio?: (studio: StudioPreset) => void;
  onLiveChange: (material: Material) => void;
  onCommit: (material: Material) => void;
  onMakeUnique?: () => void;
  onUserImageFile?: (file: File) => void;
}

const TIPO_LABEL_KEYS: Record<MaterialTipoRender, keyof Dict> = {
  generico: 'render.materials.type.generic',
  vidro: 'render.materials.type.glass',
  agua: 'render.materials.type.water',
  tecido: 'render.materials.type.fabric',
  vegetacao: 'render.materials.type.foliage',
  emissivo: 'render.materials.type.emissive',
  metal: 'render.materials.type.metal',
};

const STUDIO_MODES: ReadonlyArray<{ id: StudioPreset; icon: string; key: keyof Dict }> = [
  { id: 'light', icon: 'studioLight', key: 'render.materials.studioLight' },
  { id: 'neutral', icon: 'studioNeutral', key: 'render.materials.studioNeutral' },
  { id: 'dark', icon: 'studioDark', key: 'render.materials.studioDark' },
];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function patchMaterial(base: Material, updater: (cur: Material) => Material): Material {
  return normalizarMaterial(updater(structuredClone(base)));
}

/**
 * Editor ao vivo de materiais em estilo Enscape (`G-profissional`):
 * - Tipos de material que ajustam os canais mostrados e as predefinições PBR;
 * - Canais recolhíveis (Cor/Albedo, Rugosidade, Relevo, Metal, Transparência/Vidro, Emissão);
 * - Slots de mapa com biblioteca CC0 e arquivo local, mais escala/deslocamento/rotação em mm/graus;
 * - Prévia em esfera 256 px com estúdio alternável + cena ao vivo + 1 passo de desfazer por arraste.
 */
export const MaterialLiveEditor = memo(function MaterialLiveEditor({
  material,
  originalMaterial,
  sphereUrl,
  studio = 'neutral',
  usageCount,
  pickedTarget,
  readOnly = false,
  advanced = false,
  onBack,
  onChangeStudio,
  onLiveChange,
  onCommit,
  onMakeUnique,
  onUserImageFile,
}: MaterialLiveEditorProps): ReactElement {
  const { t } = useT();
  const [draft, setDraft] = useState<Material>(material);
  const [localStudio, setLocalStudio] = useState<StudioPreset>(studio);

  useEffect(() => {
    setDraft(material);
  }, [material]);

  useEffect(() => {
    setLocalStudio(studio);
  }, [studio]);

  const activeStudio = onChangeStudio ? studio : localStudio;
  const setStudioMode = (next: StudioPreset): void => {
    setLocalStudio(next);
    onChangeStudio?.(next);
  };

  const ap = draft.aparencia ?? {};
  const tipo = inferirTipoMaterial(draft);
  const canais = canaisVisiveisParaTipo(tipo, advanced);
  const roughnessRaw = ap.rugosidade ?? Number(Math.max(0.02, 1 - draft.gloss * 0.75).toFixed(2));
  const roughnessInverter = ap.rugosidadeInverter === true;
  const metalness = ap.metal ?? 0;
  const relevoTipo: MaterialRelevoTipo = ap.relevoTipo ?? (ap.altura?.escalaMetros ? 'altura' : 'normal');
  const normalEscala = ap.normalEscala ?? 1;
  const alturaMm = Math.round((ap.altura?.escalaMetros ?? 0.02) * 1000);
  const ior = ap.ior ?? 1.5;
  const espessuraMm = ap.espessuraMm ?? 8;
  const transparenciaCor = ap.transparenciaCor ?? draft.color;
  const emissivoCor = ap.emissivo?.cor ?? '#ffffff';
  const emissivoForca = ap.emissivo?.forca ?? 0;
  const brilhoPct = Math.round((ap.ajusteCor?.brilho ?? 0) * 100);
  const contrastePct = Math.round((ap.ajusteCor?.contraste ?? 0) * 100);
  const tonalidade = ap.ajusteCor?.tonalidade;
  const tex = ap.textura;
  const texMm = transformacaoMapaEmMm(tex);
  const variation = tex?.variacao === true;
  const sheenInt = ap.sheen?.intensidade ?? 0;
  const anisoForca = ap.anisotropia?.forca ?? 0;
  const anisoRot = ap.anisotropia?.rotacaoGraus ?? 0;

  const isForeignTarget = pickedTarget !== null && pickedTarget !== undefined && pickedTarget.origem !== 'projeto';
  const canMakeUnique = Boolean(onMakeUnique && pickedTarget && (usageCount > 1 || isForeignTarget));
  const referenciaCatalogo = originalMaterial ?? DEFAULT_MATERIALS.find((m) => m.id === draft.id);

  const preview = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onLiveChange(next);
  };

  const commit = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onCommit(next);
  };

  const ensureTextura = (m: Material, imagemId = m.aparencia?.textura?.imagemId ?? 'basica:Wood022') => ({
    imagemId,
    escalaMetros: m.aparencia?.textura?.escalaMetros ?? 1,
    ...(m.aparencia?.textura?.escalaMetrosY !== undefined ? { escalaMetrosY: m.aparencia.textura.escalaMetrosY } : {}),
    ...(m.aparencia?.textura?.travarEscala === false ? { travarEscala: false } : {}),
    rotacao: m.aparencia?.textura?.rotacao ?? 0,
    deslocamento: m.aparencia?.textura?.deslocamento ?? ([0, 0] as [number, number]),
    repetir: m.aparencia?.textura?.repetir ?? true,
    ...(m.aparencia?.textura?.variacao ? { variacao: true } : {}),
  });

  return (
    <div className="rp-mat-editor" data-testid="material-live-editor">
      <div className="rp-mat-editor-top">
        {onBack ? (
          <button
            type="button"
            className="rp-icon-btn rp-mat-back"
            title={t('render.materials.back')}
            aria-label={t('render.materials.back')}
            onClick={onBack}
          >
            ←
          </button>
        ) : null}
        <span className="rp-mat-usage">{t('render.materials.usedIn', { n: usageCount })}</span>
        <button
          type="button"
          id="rp-mat-reset"
          className="rp-icon-btn"
          disabled={readOnly}
          title={t('render.materials.reset')}
          aria-label={t('render.materials.reset')}
          onClick={() => commit(restaurarMaterialPadrao(draft, referenciaCatalogo))}
        >
          <Icon name="reset" size={14} />
        </button>
      </div>

      <div className="rp-mat-stage-card" data-studio={activeStudio}>
        <div className="rp-studio-bar" role="group" aria-label={t('render.materials.studioLabel')}>
          {STUDIO_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className="rp-icon-btn"
              aria-pressed={activeStudio === mode.id}
              data-active={activeStudio === mode.id ? 'true' : undefined}
              title={t(mode.key)}
              aria-label={t(mode.key)}
              onClick={() => setStudioMode(mode.id)}
            >
              <Icon name={mode.icon} size={13} />
            </button>
          ))}
        </div>

        <MaterialSphereThumb material={draft} size={256} url={sphereUrl} studio={activeStudio} />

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

      {/* Seletor de Tipo de Material */}
      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-type">
          {t('render.materials.type.label')}
        </label>
        <select
          id="rp-mat-type"
          className="rp-select"
          value={tipo}
          disabled={readOnly}
          onChange={(e) => commit(aplicarTipoMaterial(draft, e.target.value as MaterialTipoRender))}
        >
          {MATERIAL_TIPOS_RENDER.map((tp) => (
            <option key={tp} value={tp}>
              {t(TIPO_LABEL_KEYS[tp])}
            </option>
          ))}
        </select>
      </div>

      {/* 1. Canal Cor / Albedo */}
      {canais.albedo ? (
        <MaterialChannelAccordion
          id="albedo"
          title={t('render.materials.ch.albedo')}
          summary={draft.color.toUpperCase()}
          defaultOpen
        >
          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-color">
              {t('render.materials.color')}
            </label>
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

          <MaterialImageSlot
            id="albedo-map"
            label={t('render.materials.texture')}
            mapId={tex?.imagemId}
            previewColor={draft.color}
            disabled={readOnly}
            onSelectUserFile={onUserImageFile}
            onSelectCatalogMap={(imagemId) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    textura: ensureTextura(m, imagemId),
                  },
                })),
              )
            }
            onClearMap={() =>
              commit(
                patchMaterial(draft, (m) => {
                  const nextAp = { ...(m.aparencia ?? {}) };
                  delete nextAp.textura;
                  return { ...m, aparencia: nextAp };
                }),
              )
            }
          />

          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-tint">
              {t('render.materials.tint')}
            </label>
            <div className="rp-mat-color-wrap">
              <input
                id="rp-mat-tint"
                type="color"
                value={tonalidade ?? '#ffffff'}
                disabled={readOnly}
                onChange={(e) =>
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), tonalidade: e.target.value },
                      },
                    })),
                  )
                }
                onBlur={() => commit(draft)}
              />
              {tonalidade ? (
                <button
                  type="button"
                  className="rp-icon-btn"
                  disabled={readOnly}
                  title={t('render.materials.mapRemove')}
                  aria-label={t('render.materials.mapRemove')}
                  onClick={() =>
                    commit(
                      patchMaterial(draft, (m) => {
                        const aj = { ...(m.aparencia?.ajusteCor ?? {}) };
                        delete aj.tonalidade;
                        return { ...m, aparencia: { ...(m.aparencia ?? {}), ajusteCor: aj } };
                      }),
                    )
                  }
                >
                  <Icon name="close" size={12} />
                </button>
              ) : null}
            </div>
          </div>

          <SliderNumberField
            id="rp-mat-brightness"
            label={t('render.materials.brightness')}
            value={brilhoPct}
            min={-100}
            max={100}
            step={2}
            precision={0}
            unit="%"
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), brilho: Number((v / 100).toFixed(3)) },
                  },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), brilho: Number((v / 100).toFixed(3)) },
                  },
                })),
              )
            }
          />

          <SliderNumberField
            id="rp-mat-contrast"
            label={t('render.materials.contrast')}
            value={contrastePct}
            min={-100}
            max={100}
            step={2}
            precision={0}
            unit="%"
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), contraste: Number((v / 100).toFixed(3)) },
                  },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), contraste: Number((v / 100).toFixed(3)) },
                  },
                })),
              )
            }
          />

          {tex || advanced ? (
            <div className="rp-mat-uv-box">
              <div className="rp-mat-uv-row">
                <SliderNumberField
                  id="rp-mat-scale-x"
                  label={t('render.materials.scaleX')}
                  value={texMm.escalaXMm}
                  min={50}
                  max={10000}
                  step={50}
                  precision={0}
                  unit="mm"
                  disabled={readOnly || !tex}
                  onLiveChange={(v) =>
                    tex &&
                    preview(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { escalaXMm: v }),
                        },
                      })),
                    )
                  }
                  onCommit={(v) =>
                    tex &&
                    commit(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { escalaXMm: v }),
                        },
                      })),
                    )
                  }
                />
                <button
                  type="button"
                  className="rp-icon-btn rp-mat-lock-btn"
                  disabled={readOnly || !tex}
                  aria-pressed={texMm.travarEscala}
                  title={t('render.materials.lockScale')}
                  aria-label={t('render.materials.lockScale')}
                  onClick={() =>
                    tex &&
                    commit(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, {
                            travarEscala: !texMm.travarEscala,
                          }),
                        },
                      })),
                    )
                  }
                >
                  <Icon name={texMm.travarEscala ? 'lock' : 'unlock'} size={13} />
                </button>
              </div>

              <SliderNumberField
                id="rp-mat-scale-y"
                label={t('render.materials.scaleY')}
                value={texMm.escalaYMm}
                min={50}
                max={10000}
                step={50}
                precision={0}
                unit="mm"
                disabled={readOnly || !tex}
                onLiveChange={(v) =>
                  tex &&
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { escalaYMm: v }),
                      },
                    })),
                  )
                }
                onCommit={(v) =>
                  tex &&
                  commit(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { escalaYMm: v }),
                      },
                    })),
                  )
                }
              />

              <div className="rp-mat-offset-grid">
                <SliderNumberField
                  id="rp-mat-offset-x"
                  label={t('render.materials.offsetX')}
                  value={texMm.deslocXMm}
                  min={-5000}
                  max={5000}
                  step={10}
                  precision={0}
                  unit="mm"
                  disabled={readOnly || !tex}
                  onLiveChange={(v) =>
                    tex &&
                    preview(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { deslocXMm: v }),
                        },
                      })),
                    )
                  }
                  onCommit={(v) =>
                    tex &&
                    commit(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { deslocXMm: v }),
                        },
                      })),
                    )
                  }
                />
                <SliderNumberField
                  id="rp-mat-offset-y"
                  label={t('render.materials.offsetY')}
                  value={texMm.deslocYMm}
                  min={-5000}
                  max={5000}
                  step={10}
                  precision={0}
                  unit="mm"
                  disabled={readOnly || !tex}
                  onLiveChange={(v) =>
                    tex &&
                    preview(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { deslocYMm: v }),
                        },
                      })),
                    )
                  }
                  onCommit={(v) =>
                    tex &&
                    commit(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        aparencia: {
                          ...(m.aparencia ?? {}),
                          textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { deslocYMm: v }),
                        },
                      })),
                    )
                  }
                />
              </div>

              <SliderNumberField
                id="rp-mat-rot"
                label={t('render.materials.rotation')}
                value={texMm.rotacaoGraus}
                min={-180}
                max={180}
                step={1}
                precision={0}
                unit="°"
                disabled={readOnly || !tex}
                onLiveChange={(v) =>
                  tex &&
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { rotacaoGraus: v }),
                      },
                    })),
                  )
                }
                onCommit={(v) =>
                  tex &&
                  commit(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        textura: atualizarTransformacaoMapaMm(m.aparencia!.textura!, { rotacaoGraus: v }),
                      },
                    })),
                  )
                }
              />

              {tex ? (
                <label className="rp-check">
                  <input
                    type="checkbox"
                    checked={variation}
                    disabled={readOnly}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      commit(
                        patchMaterial(draft, (m) => {
                          const nextTex = { ...(m.aparencia!.textura!) };
                          if (checked) nextTex.variacao = true;
                          else delete nextTex.variacao;
                          return { ...m, aparencia: { ...(m.aparencia ?? {}), textura: nextTex } };
                        }),
                      );
                    }}
                  />
                  <span>{t('render.materials.variation')}</span>
                </label>
              ) : null}
            </div>
          ) : null}
        </MaterialChannelAccordion>
      ) : null}

      {/* 2. Canal Rugosidade */}
      {canais.rugosidade ? (
        <MaterialChannelAccordion
          id="roughness"
          title={t('render.materials.ch.roughness')}
          summary={rugosidadeEfetiva(draft).toFixed(2)}
          defaultOpen
        >
          <SliderNumberField
            id="rp-mat-rough"
            label={t('render.materials.roughness')}
            value={roughnessRaw}
            min={0}
            max={1}
            step={0.01}
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  gloss: Number((1 - v).toFixed(4)),
                  aparencia: { ...(m.aparencia ?? {}), rugosidade: v },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  gloss: Number((1 - v).toFixed(4)),
                  aparencia: { ...(m.aparencia ?? {}), rugosidade: v },
                })),
              )
            }
          />
          <label className="rp-check">
            <input
              type="checkbox"
              checked={roughnessInverter}
              disabled={readOnly}
              onChange={(e) => {
                const checked = e.target.checked;
                commit(
                  patchMaterial(draft, (m) => {
                    const nextAp = { ...(m.aparencia ?? {}) };
                    if (checked) nextAp.rugosidadeInverter = true;
                    else delete nextAp.rugosidadeInverter;
                    return { ...m, aparencia: nextAp };
                  }),
                );
              }}
            />
            <span>{t('render.materials.invert')}</span>
          </label>
          {advanced || ap.rugosidadeMapa ? (
            <MaterialImageSlot
              id="roughness-map"
              label={t('render.materials.roughnessMap')}
              mapId={ap.rugosidadeMapa}
              disabled={readOnly}
              onSelectCatalogMap={(imagemId) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), rugosidadeMapa: imagemId },
                  })),
                )
              }
              onClearMap={() =>
                commit(
                  patchMaterial(draft, (m) => {
                    const nextAp = { ...(m.aparencia ?? {}) };
                    delete nextAp.rugosidadeMapa;
                    return { ...m, aparencia: nextAp };
                  }),
                )
              }
            />
          ) : null}
        </MaterialChannelAccordion>
      ) : null}

      {/* 3. Canal Relevo */}
      {canais.relevo ? (
        <MaterialChannelAccordion
          id="relief"
          title={t('render.materials.ch.relief')}
          summary={relevoTipo === 'altura' ? `${alturaMm} mm` : normalEscala.toFixed(2)}
          defaultOpen={Boolean(ap.relevoMapa || ap.altura || (ap.normalEscala !== undefined && ap.normalEscala !== 1))}
        >
          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-relief-mode">
              {t('render.materials.reliefType')}
            </label>
            <select
              id="rp-mat-relief-mode"
              className="rp-select"
              value={relevoTipo}
              disabled={readOnly}
              onChange={(e) => {
                const mode = e.target.value as MaterialRelevoTipo;
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), relevoTipo: mode },
                  })),
                );
              }}
            >
              <option value="normal">{t('render.materials.reliefNormal')}</option>
              <option value="altura">{t('render.materials.reliefHeight')}</option>
            </select>
          </div>
          {relevoTipo === 'altura' ? (
            <SliderNumberField
              id="rp-mat-height"
              label={t('render.materials.relief')}
              value={alturaMm}
              min={0}
              max={200}
              step={2}
              precision={0}
              unit="mm"
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), altura: { escalaMetros: Number((v / 1000).toFixed(4)) } },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), altura: { escalaMetros: Number((v / 1000).toFixed(4)) } },
                  })),
                )
              }
            />
          ) : (
            <SliderNumberField
              id="rp-mat-bump"
              label={t('render.materials.relief')}
              value={normalEscala}
              min={0}
              max={4}
              step={0.05}
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), normalEscala: v },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), normalEscala: v },
                  })),
                )
              }
            />
          )}
          <MaterialImageSlot
            id="relief-map"
            label={t('render.materials.reliefMap')}
            mapId={ap.relevoMapa}
            disabled={readOnly}
            onSelectCatalogMap={(imagemId) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: { ...(m.aparencia ?? {}), relevoMapa: imagemId },
                })),
              )
            }
            onClearMap={() =>
              commit(
                patchMaterial(draft, (m) => {
                  const nextAp = { ...(m.aparencia ?? {}) };
                  delete nextAp.relevoMapa;
                  return { ...m, aparencia: nextAp };
                }),
              )
            }
          />
        </MaterialChannelAccordion>
      ) : null}

      {/* 4. Canal Reflexão / Metal / Tecido */}
      {canais.metal || canais.sheen ? (
        <MaterialChannelAccordion
          id="reflection"
          title={t('render.materials.ch.metal')}
          summary={`${Math.round(metalness * 100)}%`}
          defaultOpen={tipo === 'metal' || tipo === 'tecido' || metalness > 0.05}
        >
          {canais.metal ? (
            <SliderNumberField
              id="rp-mat-metal"
              label={t('render.materials.metalness')}
              value={metalness}
              min={0}
              max={1}
              step={0.01}
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), metal: v },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), metal: v },
                  })),
                )
              }
            />
          ) : null}

          {canais.anisotropia ? (
            <>
              <SliderNumberField
                id="rp-mat-aniso-str"
                label={t('render.materials.anisotropy')}
                value={anisoForca}
                min={0}
                max={1}
                step={0.02}
                disabled={readOnly}
                onLiveChange={(v) =>
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        anisotropia: { ...(m.aparencia?.anisotropia ?? {}), forca: v },
                      },
                    })),
                  )
                }
                onCommit={(v) =>
                  commit(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        anisotropia: { ...(m.aparencia?.anisotropia ?? {}), forca: v },
                      },
                    })),
                  )
                }
              />
              <SliderNumberField
                id="rp-mat-aniso-rot"
                label={t('render.materials.anisotropyAngle')}
                value={anisoRot}
                min={-180}
                max={180}
                step={1}
                precision={0}
                unit="°"
                disabled={readOnly}
                onLiveChange={(v) =>
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        anisotropia: { ...(m.aparencia?.anisotropia ?? {}), rotacaoGraus: v },
                      },
                    })),
                  )
                }
                onCommit={(v) =>
                  commit(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        anisotropia: { ...(m.aparencia?.anisotropia ?? {}), rotacaoGraus: v },
                      },
                    })),
                  )
                }
              />
            </>
          ) : null}

          {canais.sheen ? (
            <SliderNumberField
              id="rp-mat-sheen"
              label={t('render.materials.sheen')}
              value={sheenInt}
              min={0}
              max={1}
              step={0.02}
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: {
                      ...(m.aparencia ?? {}),
                      sheen: { ...(m.aparencia?.sheen ?? {}), intensidade: v },
                    },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: {
                      ...(m.aparencia ?? {}),
                      sheen: { ...(m.aparencia?.sheen ?? {}), intensidade: v },
                    },
                  })),
                )
              }
            />
          ) : null}
        </MaterialChannelAccordion>
      ) : null}

      {/* 5. Canal Transparência / Vidro */}
      {canais.transparencia ? (
        <MaterialChannelAccordion
          id="transparency"
          title={t('render.materials.ch.transparency')}
          summary={`${Math.round(draft.opacity * 100)}%`}
          defaultOpen={tipo === 'vidro' || tipo === 'agua' || draft.opacity < 0.99}
        >
          {canais.espessura ? (
            <div className="rp-row">
              <label className="rp-label" htmlFor="rp-mat-glass-tint">
                {t('render.materials.glassTint')}
              </label>
              <div className="rp-mat-color-wrap">
                <input
                  id="rp-mat-glass-tint"
                  type="color"
                  value={transparenciaCor}
                  disabled={readOnly}
                  onChange={(e) =>
                    preview(
                      patchMaterial(draft, (m) => ({
                        ...m,
                        color: e.target.value,
                        aparencia: { ...(m.aparencia ?? {}), transparenciaCor: e.target.value },
                      })),
                    )
                  }
                  onBlur={() => commit(draft)}
                />
                <code className="rp-mat-hex">{transparenciaCor.toUpperCase()}</code>
              </div>
            </div>
          ) : null}

          <SliderNumberField
            id="rp-mat-opacity"
            label={t('render.materials.opacity')}
            value={draft.opacity}
            min={0.05}
            max={1}
            step={0.01}
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  opacity: v,
                  aparencia: { ...(m.aparencia ?? {}), opacidade: v },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  opacity: v,
                  aparencia: { ...(m.aparencia ?? {}), opacidade: v },
                })),
              )
            }
          />

          <SliderNumberField
            id="rp-mat-ior"
            label={t('render.materials.ior')}
            value={clamp(ior, 1, 2.5)}
            min={1}
            max={2.5}
            step={0.01}
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: { ...(m.aparencia ?? {}), ior: v },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: { ...(m.aparencia ?? {}), ior: v },
                })),
              )
            }
          />

          {canais.espessura ? (
            <SliderNumberField
              id="rp-mat-thickness"
              label={t('render.materials.thicknessMm')}
              value={espessuraMm}
              min={1}
              max={200}
              step={1}
              precision={0}
              unit="mm"
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), espessuraMm: v },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    aparencia: { ...(m.aparencia ?? {}), espessuraMm: v },
                  })),
                )
              }
            />
          ) : null}
        </MaterialChannelAccordion>
      ) : null}

      {/* 6. Canal Emissão */}
      {canais.emissao ? (
        <MaterialChannelAccordion
          id="emissive"
          title={t('render.materials.ch.emissive')}
          summary={emissivoForca > 0 ? emissivoForca.toFixed(1) : undefined}
          defaultOpen={tipo === 'emissivo' || emissivoForca > 0}
        >
          <div className="rp-row">
            <label className="rp-label" htmlFor="rp-mat-emissive-color">
              {t('render.materials.emissiveColor')}
            </label>
            <div className="rp-mat-emissive-row">
              <input
                id="rp-mat-emissive-color"
                type="color"
                aria-label={t('render.materials.emissiveColor')}
                value={emissivoCor}
                disabled={readOnly}
                onChange={(e) => {
                  const cor = e.target.value;
                  preview(
                    patchMaterial(draft, (m) => ({
                      ...m,
                      aparencia: {
                        ...(m.aparencia ?? {}),
                        emissivo: { cor, forca: m.aparencia?.emissivo?.forca ?? 0 },
                      },
                    })),
                  );
                }}
                onBlur={() => commit(draft)}
              />
              <code className="rp-mat-hex">{emissivoCor.toUpperCase()}</code>
            </div>
          </div>
          <SliderNumberField
            id="rp-mat-emissive"
            label={t('render.materials.emissive')}
            value={emissivoForca}
            min={0}
            max={100}
            step={0.5}
            precision={1}
            disabled={readOnly}
            onLiveChange={(forca) =>
              preview(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    emissivo: { cor: m.aparencia?.emissivo?.cor ?? '#ffffff', forca },
                  },
                })),
              )
            }
            onCommit={(forca) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  aparencia: {
                    ...(m.aparencia ?? {}),
                    emissivo: { cor: m.aparencia?.emissivo?.cor ?? '#ffffff', forca },
                  },
                })),
              )
            }
          />
        </MaterialChannelAccordion>
      ) : null}
    </div>
  );
});
