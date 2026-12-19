import { useMemo, type ReactElement } from 'react';
import { CORES_PAPEL_ARMADURA, MAX_BARRAS_ARMADURA, PAPEIS_ARMADURA } from '@hestia/render';
import { useProject } from '../editor/controller.ts';
import { fmtNum, useT } from '../editor/i18n.ts';
import { dadosArmadurasDoProjeto } from '../editor/armadurasDoProjeto.ts';
import { useArmadurasVisiveis } from '../editor/armadurasVisiveis.ts';
import { Icon } from './Icon.tsx';

/**
 * Legenda/HUD das armaduras visíveis no 3D e nos cortes/elevações 2D: modo atual, total de barras/kg, aviso de
 * truncamento, cores/papéis presentes e o lembrete de que o modo vale também para as vistas 2D. Fica sobre o canvas,
 * sem bloquear o ponteiro, e só aparece quando a visualização está ligada.
 */
export function ArmadurasHud(): ReactElement | null {
  const { t, lang } = useT();
  const modo = useArmadurasVisiveis((s) => s.modo);
  const p = useProject();
  // Desligado não paga a coleta das barras (o HUD é montado sempre que a vista 3D está aberta).
  const dados = useMemo(() => (modo === 'off' ? null : dadosArmadurasDoProjeto(p)), [p, modo]);
  if (modo === 'off' || !dados) return null;
  const papeis = PAPEIS_ARMADURA.filter((papel) => (dados.porPapel[papel]?.barras ?? 0) > 0);
  return (
    <div className="armaduras-hud" data-testid="armaduras-hud" role="status" aria-live="polite" aria-label={t('arm_titulo')}>
      <div className="armaduras-hud-titulo">
        <Icon name="rebar" size={14} />
        <span>{t('arm_titulo')}</span>
        <em>{t(modo === 'isolar' ? 'arm_hud_modo_isolar' : 'arm_hud_modo_sobrepor')}</em>
      </div>
      <div className="armaduras-hud-2d">{t('arm_hud_2d')}</div>
      {dados.barras.length === 0 ? (
        <div className="armaduras-hud-vazio">{t('arm_hud_sem')}</div>
      ) : (
        <>
          <div className="armaduras-hud-total">
            {t('arm_hud_total', { n: dados.totalBarras, kg: fmtNum(dados.totalPesoKg, 2, lang) })}
          </div>
          {dados.truncado && (
            <div className="armaduras-hud-aviso">{t('arm_hud_truncado', { n: MAX_BARRAS_ARMADURA })}</div>
          )}
          {papeis.length > 0 && (
            <ul className="armaduras-hud-legenda">
              {papeis.map((papel) => {
                const r = dados.porPapel[papel]!;
                return (
                  <li key={papel}>
                    <i className="armaduras-hud-cor" style={{ background: CORES_PAPEL_ARMADURA[papel] }} aria-hidden="true" />
                    <span>{t(`arm_papel_${papel}`)}</span>
                    <b>{r.barras}</b>
                    <em>{fmtNum(r.pesoKg, 2, lang)} kg</em>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
