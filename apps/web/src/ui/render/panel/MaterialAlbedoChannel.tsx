import { memo, type ReactElement } from 'react';
import { transformacaoMapaEmMm, type Material } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { MaterialChannelAccordion } from './MaterialChannelAccordion.tsx';
import { MaterialImageSlot } from './MaterialImageSlot.tsx';
import { SliderNumberField } from './SliderNumberField.tsx';
import {
  ensureTextura,
  patchMaterial,
  patchTexturaMm,
  type MaterialChannelCommonProps,
} from './materialChannelHelpers.ts';

export interface MaterialAlbedoChannelProps extends MaterialChannelCommonProps {
  onUserImageFile?: (file: File) => void;
}

const patchCorAjuste = (draft: Material, patch: Record<string, unknown>): Material =>
  patchMaterial(draft, (m) => ({
    ...m,
    aparencia: {
      ...(m.aparencia ?? {}),
      ajusteCor: { ...(m.aparencia?.ajusteCor ?? {}), ...patch },
    },
  }));

/** Canal Cor / Albedo do Editor de Materiais (cor base, mapa, tonalidade, brilho, contraste e UV em mm). */
export const MaterialAlbedoChannel = memo(function MaterialAlbedoChannel({
  draft,
  canais,
  readOnly,
  advanced,
  preview,
  commit,
  onUserImageFile,
}: MaterialAlbedoChannelProps): ReactElement | null {
  const { t } = useT();
  if (!canais.albedo) return null;

  const ap = draft.aparencia ?? {};
  const tex = ap.textura;
  const texMm = transformacaoMapaEmMm(tex);
  const variation = tex?.variacao === true;
  const brilhoPct = Math.round((ap.ajusteCor?.brilho ?? 0) * 100);
  const contrastePct = Math.round((ap.ajusteCor?.contraste ?? 0) * 100);
  const tonalidade = ap.ajusteCor?.tonalidade;

  return (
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
              aparencia: { ...(m.aparencia ?? {}), textura: ensureTextura(m, imagemId) },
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
            onChange={(e) => preview(patchCorAjuste(draft, { tonalidade: e.target.value }))}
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
        // units-ok: ajuste relativo de brilho em porcentagem (-100 a +100)
        unit="%"
        disabled={readOnly}
        // units-ok: fator normalizado -1..1 de ajuste de cor
        onLiveChange={(v) => preview(patchCorAjuste(draft, { brilho: Number((v / 100).toFixed(3)) }))}
        // units-ok: fator normalizado -1..1 de ajuste de cor
        onCommit={(v) => commit(patchCorAjuste(draft, { brilho: Number((v / 100).toFixed(3)) }))}
      />

      <SliderNumberField
        id="rp-mat-contrast"
        label={t('render.materials.contrast')}
        value={contrastePct}
        min={-100}
        max={100}
        step={2}
        precision={0}
        // units-ok: ajuste relativo de contraste em porcentagem (-100 a +100)
        unit="%"
        disabled={readOnly}
        // units-ok: fator normalizado -1..1 de ajuste de cor
        onLiveChange={(v) => preview(patchCorAjuste(draft, { contraste: Number((v / 100).toFixed(3)) }))}
        // units-ok: fator normalizado -1..1 de ajuste de cor
        onCommit={(v) => commit(patchCorAjuste(draft, { contraste: Number((v / 100).toFixed(3)) }))}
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
              // units-ok: escala UV do material exibida em mm conforme especificacao
              unit="mm"
              disabled={readOnly || !tex}
              onLiveChange={(v) => preview(patchTexturaMm(draft, { escalaXMm: v }))}
              onCommit={(v) => commit(patchTexturaMm(draft, { escalaXMm: v }))}
            />
            <button
              type="button"
              className="rp-icon-btn rp-mat-lock-btn"
              disabled={readOnly || !tex}
              aria-pressed={texMm.travarEscala}
              title={t('render.materials.lockScale')}
              aria-label={t('render.materials.lockScale')}
              onClick={() => commit(patchTexturaMm(draft, { travarEscala: !texMm.travarEscala }))}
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
            // units-ok: escala UV do material exibida em mm conforme especificacao
            unit="mm"
            disabled={readOnly || !tex}
            onLiveChange={(v) => preview(patchTexturaMm(draft, { escalaYMm: v }))}
            onCommit={(v) => commit(patchTexturaMm(draft, { escalaYMm: v }))}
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
              // units-ok: deslocamento UV do material em mm conforme especificacao
              unit="mm"
              disabled={readOnly || !tex}
              onLiveChange={(v) => preview(patchTexturaMm(draft, { deslocXMm: v }))}
              onCommit={(v) => commit(patchTexturaMm(draft, { deslocXMm: v }))}
            />
            <SliderNumberField
              id="rp-mat-offset-y"
              label={t('render.materials.offsetY')}
              value={texMm.deslocYMm}
              min={-5000}
              max={5000}
              step={10}
              precision={0}
              // units-ok: deslocamento UV do material em mm conforme especificacao
              unit="mm"
              disabled={readOnly || !tex}
              onLiveChange={(v) => preview(patchTexturaMm(draft, { deslocYMm: v }))}
              onCommit={(v) => commit(patchTexturaMm(draft, { deslocYMm: v }))}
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
            // units-ok: rotacao UV do material em graus (-180 a 180)
            unit="°"
            disabled={readOnly || !tex}
            onLiveChange={(v) => preview(patchTexturaMm(draft, { rotacaoGraus: v }))}
            onCommit={(v) => commit(patchTexturaMm(draft, { rotacaoGraus: v }))}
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
                      const nextTex = { ...m.aparencia!.textura! };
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
  );
});
