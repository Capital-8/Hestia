/**
 * Seção Iluminação do painel Render (ficha W68; `UI §7.1`).
 *
 * Ajustes GERAIS da cena, gravados em `Project.render.lighting` (aditivo, padrões = render
 * anterior): multiplicador global das luminárias, luz rebatida (DDGI), céu/ambiente (IBL) e sol.
 * Não altera o projeto elétrico. A lista “Luminárias do projeto” agrupa as instâncias por tipo e
 * liga/desliga ou dimeriza **todas** as instâncias do grupo pelos campos da W67 (`lightOn`/
 * `lightDimmer`), entregues ao chamador por `onGrupoLuz` (uma transação por gesto).
 *
 * Deslizadores são os da W34 (`DecimalField`/`NumberField`: arrasto no número/rótulo, trilho,
 * prévia contínua e um commit só ao soltar).
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_LAMP_LIGHTING,
  DEFAULT_RENDER_LIGHTING,
  RENDER_LAMP_LIGHTING_LIMITS,
  RENDER_LIGHTING_LIMITS,
  type Id,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderLightingSettings,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { NumberField, ToggleField } from './fields.tsx';
import { dimmerEmPorcento, porcentoParaDimmer } from '../../componentFotometria.ts';
import { lightingPatch } from './projectSettings.ts';
import type { LuminariaGrupo } from './luminarias.ts';

export type GrupoLuzCampo = 'lightOn' | 'lightDimmer';

/** Resumo de uma linha do cabeçalho (fatores efetivos do sol, céu, GI e artificiais). */
export function lightingSummary(lighting: RenderLightingSettings): string {
  const lang = useI18n.getState().lang;
  const artificial = lighting.artificialEnabled ? lighting.artificialIntensity : 0;
  return t(lang, 'render.lighting.summary', {
    sun: fmtNum(lighting.sunIntensity, 2, lang),
    sky: fmtNum(lighting.skyIntensity, 2, lang),
    gi: fmtNum(lighting.giIntensity, 2, lang),
    art: fmtNum(artificial, 2, lang),
  });
}

export interface LightingSectionProps {
  lighting: RenderLightingSettings;
  /** Grupos de luminárias do projeto (vazio = nenhuma luminária). */
  luminarias?: readonly LuminariaGrupo[];
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua dos deslizadores (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
  /** Liga/desliga/dimmer do grupo: grava `lightOn`/`lightDimmer` em todas as instâncias. */
  onGrupoLuz?: (ids: readonly Id[], campo: GrupoLuzCampo, valor: number | boolean) => void;
}

function Group({ id, label }: { id: string; label: string }): ReactElement {
  return (
    <div className="rp-field-head" data-group={id}>
      <span className="rp-label">{label}</span>
    </div>
  );
}

export const LightingSection = memo(function LightingSection({
  lighting,
  luminarias = [],
  disabled,
  disabledReason,
  onCommit,
  onPreview,
  onGrupoLuz,
}: LightingSectionProps): ReactElement {
  const { t: tr } = useT();
  const artificialOff = !lighting.artificialEnabled;
  const artificialDisabled = disabled || artificialOff;
  const artificialReason = artificialOff ? tr('render.lighting.artificial.disabled') : disabledReason;

  return (
    <div className="rp-fields">
      <Group id="general" label={tr('render.lighting.group.general')} />
      <ToggleField
        id="rp-lighting-artificial-enabled"
        label={tr('render.lighting.artificial.enabled')}
        scope="project"
        checked={lighting.artificialEnabled}
        hint={tr('render.lighting.artificial.enabled.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(artificialEnabled) => onCommit(lightingPatch({ artificialEnabled }), 'render.undo.artificialEnabled')}
        onReset={() =>
          onCommit(
            lightingPatch({ artificialEnabled: DEFAULT_RENDER_LIGHTING.artificialEnabled }),
            'render.undo.resetArtificialEnabled',
          )
        }
      />
      <DecimalField
        id="rp-lighting-artificial-intensity"
        label={tr('render.lighting.artificial.intensity')}
        scope="project"
        value={lighting.artificialIntensity}
        min={RENDER_LIGHTING_LIMITS.artificialIntensityMin}
        max={RENDER_LIGHTING_LIMITS.artificialIntensityMax}
        step={0.05}
        unit="×"
        hint={tr('render.lighting.artificial.intensity.hint')}
        disabled={artificialDisabled}
        disabledReason={artificialReason}
        onCommit={(artificialIntensity) => onCommit(lightingPatch({ artificialIntensity }), 'render.undo.artificialIntensity')}
        onPreview={(artificialIntensity) => onPreview?.(lightingPatch({ artificialIntensity }))}
        onReset={() =>
          onCommit(
            lightingPatch({ artificialIntensity: DEFAULT_RENDER_LIGHTING.artificialIntensity }),
            'render.undo.resetArtificialIntensity',
          )
        }
      />
      <DecimalField
        id="rp-lighting-gi"
        label={tr('render.lighting.gi')}
        scope="project"
        value={lighting.giIntensity}
        min={RENDER_LIGHTING_LIMITS.giIntensityMin}
        max={RENDER_LIGHTING_LIMITS.giIntensityMax}
        step={0.05}
        unit="×"
        hint={tr('render.lighting.gi.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(giIntensity) => onCommit(lightingPatch({ giIntensity }), 'render.undo.giIntensity')}
        onPreview={(giIntensity) => onPreview?.(lightingPatch({ giIntensity }))}
        onReset={() =>
          onCommit(lightingPatch({ giIntensity: DEFAULT_RENDER_LIGHTING.giIntensity }), 'render.undo.resetGiIntensity')
        }
      />
      <DecimalField
        id="rp-lighting-sky"
        label={tr('render.lighting.sky')}
        scope="project"
        value={lighting.skyIntensity}
        min={RENDER_LIGHTING_LIMITS.skyIntensityMin}
        max={RENDER_LIGHTING_LIMITS.skyIntensityMax}
        step={0.05}
        unit="×"
        hint={tr('render.lighting.sky.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(skyIntensity) => onCommit(lightingPatch({ skyIntensity }), 'render.undo.skyIntensity')}
        onPreview={(skyIntensity) => onPreview?.(lightingPatch({ skyIntensity }))}
        onReset={() =>
          onCommit(lightingPatch({ skyIntensity: DEFAULT_RENDER_LIGHTING.skyIntensity }), 'render.undo.resetSkyIntensity')
        }
      />
      <DecimalField
        id="rp-lighting-sun"
        label={tr('render.lighting.sun')}
        scope="project"
        value={lighting.sunIntensity}
        min={RENDER_LIGHTING_LIMITS.sunIntensityMin}
        max={RENDER_LIGHTING_LIMITS.sunIntensityMax}
        step={0.05}
        unit="×"
        hint={tr('render.lighting.sun.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(sunIntensity) => onCommit(lightingPatch({ sunIntensity }), 'render.undo.sunIntensity')}
        onPreview={(sunIntensity) => onPreview?.(lightingPatch({ sunIntensity }))}
        onReset={() =>
          onCommit(lightingPatch({ sunIntensity: DEFAULT_RENDER_LIGHTING.sunIntensity }), 'render.undo.resetSunIntensity')
        }
      />
      <DecimalField
        id="rp-lighting-lamp-brightness"
        label={tr('render.lighting.lampBrightness')}
        scope="project"
        value={lighting.lampBrightness ?? DEFAULT_RENDER_LAMP_LIGHTING.lampBrightness}
        min={RENDER_LAMP_LIGHTING_LIMITS.lampBrightnessMin}
        max={RENDER_LAMP_LIGHTING_LIMITS.lampBrightnessMax}
        step={0.1}
        unit="×"
        hint={tr('render.lighting.lampBrightness.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(lampBrightness) => onCommit(lightingPatch({ lampBrightness }), 'render.undo.lampBrightness')}
        onPreview={(lampBrightness) => onPreview?.(lightingPatch({ lampBrightness }))}
        onReset={() =>
          onCommit(
            lightingPatch({ lampBrightness: DEFAULT_RENDER_LAMP_LIGHTING.lampBrightness }),
            'render.undo.resetLampBrightness',
          )
        }
      />
      <DecimalField
        id="rp-lighting-lamp-halo"
        label={tr('render.lighting.lampHalo')}
        scope="project"
        value={lighting.lampHalo ?? DEFAULT_RENDER_LAMP_LIGHTING.lampHalo}
        min={RENDER_LAMP_LIGHTING_LIMITS.lampHaloMin}
        max={RENDER_LAMP_LIGHTING_LIMITS.lampHaloMax}
        step={0.1}
        unit="×"
        hint={tr('render.lighting.lampHalo.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(lampHalo) => onCommit(lightingPatch({ lampHalo }), 'render.undo.lampHalo')}
        onPreview={(lampHalo) => onPreview?.(lightingPatch({ lampHalo }))}
        onReset={() =>
          onCommit(lightingPatch({ lampHalo: DEFAULT_RENDER_LAMP_LIGHTING.lampHalo }), 'render.undo.resetLampHalo')
        }
      />

      <Group id="fixtures" label={tr('render.lighting.group.fixtures')} />
      {luminarias.length === 0 ? (
        <p className="rp-hint">{tr('render.lighting.fixtures.empty')}</p>
      ) : (
        luminarias.map((grupo, indice) => {
          const nome = grupo.typeName ? `${grupo.nome} · ${grupo.typeName}` : grupo.nome;
          return (
            <div key={grupo.id} className="rp-fixture" data-fixture={grupo.familyId}>
              <div className="rp-field" data-field={`rp-light-group-${indice}`}>
                <div className="rp-field-head">
                  <span className="rp-label">{nome}</span>
                  <span className="rp-hint">{tr('render.lighting.fixtures.count', { n: grupo.ids.length })}</span>
                </div>
                <label className="rp-check">
                  <input
                    type="checkbox"
                    checked={grupo.acesa}
                    disabled={disabled || !onGrupoLuz}
                    title={disabled ? disabledReason : undefined}
                    aria-label={tr('render.lighting.fixtures.on', { label: nome })}
                    onChange={(event) => onGrupoLuz?.(grupo.ids, 'lightOn', event.target.checked)}
                  />
                  <span>{grupo.acesa ? tr('render.toggle.on') : tr('render.toggle.off')}</span>
                </label>
              </div>
              {/* units-ok: dimmer em porcentagem na interface; o projeto grava fração 0..1 (W67). */}
              <NumberField
                id={`rp-light-group-${indice}-dimmer`}
                label={`${nome} · ${tr('render.lighting.fixtures.dimmer')}`}
                scope="project"
                value={dimmerEmPorcento(grupo.dimmer)}
                min={0}
                max={100}
                step={1}
                // units-ok: dimmer em porcentagem na interface; o projeto grava fracao 0..1
                unit="%"
                hint={tr('render.lighting.fixtures.dimmer.hint')}
                disabled={disabled || !onGrupoLuz}
                disabledReason={disabledReason}
                onCommit={(porcento) => onGrupoLuz?.(grupo.ids, 'lightDimmer', porcentoParaDimmer(porcento))}
              />
            </div>
          );
        })
      )}
    </div>
  );
});
