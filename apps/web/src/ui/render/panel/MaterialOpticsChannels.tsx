import { memo, type ReactElement } from 'react';
import type { MaterialTipoRender } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { MaterialChannelAccordion } from './MaterialChannelAccordion.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import { clampNum, patchMaterial, type MaterialChannelCommonProps } from './materialChannelHelpers.ts';

export interface MaterialOpticsChannelsProps extends MaterialChannelCommonProps {
  tipo: MaterialTipoRender;
}

/** Canais Reflexão/Metal, Transparência/Vidro e Emissão do Editor de Materiais. */
export const MaterialOpticsChannels = memo(function MaterialOpticsChannels({
  draft,
  tipo,
  canais,
  readOnly,
  preview,
  commit,
}: MaterialOpticsChannelsProps): ReactElement {
  const { t } = useT();
  const ap = draft.aparencia ?? {};
  const metalness = ap.metal ?? 0;
  const anisoForca = ap.anisotropia?.forca ?? 0;
  const anisoRot = ap.anisotropia?.rotacaoGraus ?? 0;
  const sheenInt = ap.sheen?.intensidade ?? 0;
  const ior = ap.ior ?? 1.5;
  const espessuraMm = ap.espessuraMm ?? 8;
  const transparenciaCor = ap.transparenciaCor ?? draft.color;
  const emissivoCor = ap.emissivo?.cor ?? '#ffffff';
  const emissivoForca = ap.emissivo?.forca ?? 0;

  return (
    <>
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
                preview(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), metal: v } })))
              }
              onCommit={(v) =>
                commit(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), metal: v } })))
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
                // units-ok: angulo de anisotropia em graus (-180 a 180)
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
            value={clampNum(ior, 1, 2.5)}
            min={1}
            max={2.5}
            step={0.01}
            disabled={readOnly}
            onLiveChange={(v) =>
              preview(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), ior: v } })))
            }
            onCommit={(v) =>
              commit(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), ior: v } })))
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
              // units-ok: espessura otica de vidro/agua em mm conforme editor de materiais
              unit="mm"
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), espessuraMm: v } })))
              }
              onCommit={(v) =>
                commit(patchMaterial(draft, (m) => ({ ...m, aparencia: { ...(m.aparencia ?? {}), espessuraMm: v } })))
              }
            />
          ) : null}
        </MaterialChannelAccordion>
      ) : null}

      {canais.emissao ? (
        <MaterialChannelAccordion
          id="emissive"
          title={t('render.materials.ch.emissive')}
          // units-ok: multiplicador adimensional de emissao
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
    </>
  );
});
