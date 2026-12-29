import { useMemo, type ReactElement } from 'react';
import {
  CATEGORIAS_COR_ARMADURA,
  CORES_PAPEL_ARMADURA,
  MAX_BARRAS_ARMADURA,
  PAPEIS_ARMADURA,
  type ResumoGrupoCorArmadura,
} from '@hestia/render';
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
  const grupos: ResumoGrupoCorArmadura[] = [];
  if (dados.porGrupoCor) {
    for (const categoria of CATEGORIAS_COR_ARMADURA) {
      const g = dados.porGrupoCor[categoria];
      if (g && g.barras > 0) grupos.push(g);
    }
  } else {
    // Compatibilidade com dados antigos sem `porGrupoCor`: legenda por papel.
    for (const papel of PAPEIS_ARMADURA) {
      const r = dados.porPapel[papel];
      if (r && r.barras > 0) {
        grupos.push({
          categoria: papel,
          papel,
          cor: CORES_PAPEL_ARMADURA[papel],
          barras: r.barras,
          metros: r.metros,
          pesoKg: r.pesoKg,
        });
      }
    }
  }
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
          {grupos.length > 0 && (
            <ul className="armaduras-hud-legenda">
              {grupos.map((g) => (
                <li key={g.categoria} data-categoria-cor={g.categoria}>
                  <i className="armaduras-hud-cor" style={{ background: g.cor }} aria-hidden="true" />
                  <span>
                    {g.categoria === 'longitudinal:column'
                      ? `${t('arm_papel_longitudinal')} (${t('tool_column')})`
                      : g.categoria === 'longitudinal:beam'
                        ? `${t('arm_papel_longitudinal')} (${t('tool_beam')})`
                        : g.papel === 'estriboVertical'
                          ? t('arm_papel_estribo_vertical')
                          : g.papel === 'diagonalX'
                            ? t('arm_papel_diagonal_x')
                            : t(`arm_papel_${g.papel}`)}
                  </span>
                  <b>{g.barras}</b>
                  <em>{fmtNum(g.pesoKg, 2, lang)} kg</em>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
