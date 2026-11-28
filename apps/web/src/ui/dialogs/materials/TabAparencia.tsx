import type { ReactElement } from 'react';
import type { Material } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import type { Editar } from './materialsLogic.ts';

/**
 * Aba Aparência: cor, rugosidade, metálico, opacidade e mapeamento de textura do 3D (bloco `aparencia`).
 */
export function TabAparencia({ m, editar }: { m: Material; editar: Editar }): ReactElement {
  const { t } = useT();
  const a = m.aparencia;
  const tex = a?.textura;
  // Mesmas reservas de `materialEfetivo`: cor do material, rugosidade 1 - brilho * 0.75, opacidade do material.
  const rugosidadeReserva = 1 - m.gloss * 0.75;
  return (
    <>
      <div className="field-row">
        <label htmlFor="mat-ap-cor">{t('dlt_fld_color')}</label>
        <input
          id="mat-ap-cor"
          type="color"
          value={a?.cor ?? m.color}
          onChange={(e) => editar('aparencia', ['cor'], e.target.value)}
          style={{ width: 54, height: 28, padding: 0, border: '1px solid var(--line-strong)', background: 'none' }}
        />
      </div>
      <div className="field-row">
        <label htmlFor="mat-ap-rug">{t('dlt_mat_fld_roughness')}</label>
        <input id="mat-ap-rug" type="range" min={0} max={1} step={0.05} value={a?.rugosidade ?? rugosidadeReserva} onChange={(e) => editar('aparencia', ['rugosidade'], parseFloat(e.target.value))} />
      </div>
      <div className="field-row">
        <label htmlFor="mat-ap-metal">{t('dlt_mat_fld_metal')}</label>
        <input id="mat-ap-metal" type="range" min={0} max={1} step={0.05} value={a?.metal ?? 0} onChange={(e) => editar('aparencia', ['metal'], parseFloat(e.target.value))} />
      </div>
      <div className="field-row">
        <label htmlFor="mat-ap-op">{t('dlt_fld_opacity')}</label>
        <input id="mat-ap-op" type="range" min={0.05} max={1} step={0.05} value={a?.opacidade ?? m.opacity} onChange={(e) => editar('aparencia', ['opacidade'], parseFloat(e.target.value))} />
      </div>
      {tex ? (
        <>
          <div className="field-row">
            <label htmlFor="mat-ap-tex-escala">{t('dlt_mat_tex_scale')}</label>
            <input
              id="mat-ap-tex-escala"
              type="number"
              min={0.05}
              max={50}
              step={0.05}
              value={tex.escalaMetros}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) editar('aparencia', ['textura', 'escalaMetros'], v);
              }}
            />
          </div>
          <div className="field-row">
            <label htmlFor="mat-ap-tex-rot">{t('dlt_mat_tex_rotation')}</label>
            <input
              id="mat-ap-tex-rot"
              type="number"
              min={-360}
              max={360}
              step={5}
              value={tex.rotacao}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v)) editar('aparencia', ['textura', 'rotacao'], v);
              }}
            />
          </div>
          <div className="field-row">
            <label htmlFor="mat-ap-tex-var">{t('dlt_mat_tex_variation')}</label>
            <input
              id="mat-ap-tex-var"
              type="checkbox"
              checked={tex.variacao ?? false}
              onChange={(e) => editar('aparencia', ['textura', 'variacao'], e.target.checked ? true : undefined)}
            />
          </div>
        </>
      ) : (
        <p className="hint" style={{ padding: '6px 0' }}>{t('dlt_mat_texture_soon')}</p>
      )}
    </>
  );
}
