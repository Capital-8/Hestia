import { memo, type ReactElement } from 'react';
import { defaultUnits, formatQuantity, rugosidadeEfetiva, type MaterialRelevoTipo } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { MaterialChannelAccordion } from './MaterialChannelAccordion.tsx';
import { MaterialImageSlot } from './MaterialImageSlot.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import { patchMaterial, type MaterialChannelCommonProps } from './materialChannelHelpers.ts';

/** Canais Rugosidade e Relevo do Editor de Materiais. */
export const MaterialRoughnessReliefChannels = memo(function MaterialRoughnessReliefChannels({
  draft,
  canais,
  readOnly,
  advanced,
  preview,
  commit,
}: MaterialChannelCommonProps): ReactElement {
  const { t, lang } = useT();
  const ap = draft.aparencia ?? {};
  // units-ok: parametro adimensional 0..1 de rugosidade
  const roughnessRaw = ap.rugosidade ?? Number(Math.max(0.02, 1 - draft.gloss * 0.75).toFixed(2));
  const roughnessInverter = ap.rugosidadeInverter === true;
  const relevoTipo: MaterialRelevoTipo = ap.relevoTipo ?? (ap.altura?.escalaMetros ? 'altura' : 'normal');
  const normalEscala = ap.normalEscala ?? 1;
  const alturaMm = Math.round((ap.altura?.escalaMetros ?? 0.02) * 1000);
  const baseUnits = defaultUnits(lang);
  const summaryAltura = formatQuantity(
    { ...baseUnits, smallLength: { ...baseUnits.smallLength, unit: 'mm', decimals: 0 } },
    'smallLength',
    alturaMm / 1000,
  );

  return (
    <>
      {canais.rugosidade ? (
        <MaterialChannelAccordion
          id="roughness"
          title={t('render.materials.ch.roughness')}
          // units-ok: parametro adimensional 0..1 de rugosidade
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
                  // units-ok: arredondamento interno de gloss adimensional 0..1
                  gloss: Number((1 - v).toFixed(4)),
                  aparencia: { ...(m.aparencia ?? {}), rugosidade: v },
                })),
              )
            }
            onCommit={(v) =>
              commit(
                patchMaterial(draft, (m) => ({
                  ...m,
                  // units-ok: arredondamento interno de gloss adimensional 0..1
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

      {canais.relevo ? (
        <MaterialChannelAccordion
          id="relief"
          title={t('render.materials.ch.relief')}
          // units-ok: escala adimensional de normal map no resumo
          summary={relevoTipo === 'altura' ? summaryAltura : normalEscala.toFixed(2)}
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
              // units-ok: altura de relevo exibida em mm conforme editor de materiais
              unit="mm"
              disabled={readOnly}
              onLiveChange={(v) =>
                preview(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    // units-ok: arredondamento interno ao converter mm do slider para metros
                    aparencia: { ...(m.aparencia ?? {}), altura: { escalaMetros: Number((v / 1000).toFixed(4)) } },
                  })),
                )
              }
              onCommit={(v) =>
                commit(
                  patchMaterial(draft, (m) => ({
                    ...m,
                    // units-ok: arredondamento interno ao converter mm do slider para metros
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
    </>
  );
});
