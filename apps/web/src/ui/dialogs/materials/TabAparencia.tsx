import type { ReactElement } from 'react';
import type { Material } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { Alternar, CampoNumero, Dica, LinhaCampo } from '../../kit/index.ts';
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
      <LinhaCampo rotulo={t('dlt_fld_color')} id="mat-ap-cor">
        <input
          id="mat-ap-cor"
          type="color"
          className="mat-cor"
          value={a?.cor ?? m.color}
          onChange={(e) => editar('aparencia', ['cor'], e.target.value)}
        />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlt_mat_fld_roughness')} id="mat-ap-rug">
        <input id="mat-ap-rug" type="range" min={0} max={1} step={0.05} value={a?.rugosidade ?? rugosidadeReserva} onChange={(e) => editar('aparencia', ['rugosidade'], parseFloat(e.target.value))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlt_mat_fld_metal')} id="mat-ap-metal">
        <input id="mat-ap-metal" type="range" min={0} max={1} step={0.05} value={a?.metal ?? 0} onChange={(e) => editar('aparencia', ['metal'], parseFloat(e.target.value))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlt_fld_opacity')} id="mat-ap-op">
        <input id="mat-ap-op" type="range" min={0.05} max={1} step={0.05} value={a?.opacidade ?? m.opacity} onChange={(e) => editar('aparencia', ['opacidade'], parseFloat(e.target.value))} />
      </LinhaCampo>
      {tex ? (
        <>
          <LinhaCampo rotulo={t('dlt_mat_tex_scale')} id="mat-ap-tex-escala">
            <CampoNumero
              id="mat-ap-tex-escala"
              value={tex.escalaMetros}
              decimals={2}
              min={0.05}
              max={50}
              onCommit={(v) => editar('aparencia', ['textura', 'escalaMetros'], v)}
            />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlt_mat_tex_rotation')} id="mat-ap-tex-rot">
            <CampoNumero
              id="mat-ap-tex-rot"
              value={tex.rotacao}
              decimals={1}
              min={-360}
              max={360}
              onCommit={(v) => editar('aparencia', ['textura', 'rotacao'], v)}
            />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlt_mat_tex_variation')} id="mat-ap-tex-var">
            <Alternar
              id="mat-ap-tex-var"
              checked={tex.variacao ?? false}
              onChange={(v) => editar('aparencia', ['textura', 'variacao'], v ? true : undefined)}
            />
          </LinhaCampo>
        </>
      ) : (
        <Dica>{t('dlt_mat_texture_soon')}</Dica>
      )}
    </>
  );
}
