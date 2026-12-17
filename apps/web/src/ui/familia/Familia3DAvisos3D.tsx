import type { AlvoSelecao3D, ModoInteracao3DFamilia } from '@hestia/render';
import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useFamilia } from './familiaStore.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';

/** Seletor do alvo de clique (peça, espaço ou fachada) no modo selecionar da caixaria. */
export function Familia3DAlvoSelecao(): ReactElement {
  const { t } = useT();
  const alvoSelecao = useFamilia((s) => s.alvoSelecao);
  return (
    <div className="fam3d-alvo" role="group" aria-label={t('famf_sel_alvo')}>
      <span>{t('famf_sel_alvo')}</span>
      {(['peca', 'espaco', 'fachada'] as AlvoSelecao3D[]).map((a) => (
        <button key={a} type="button" className={alvoSelecao === a ? 'on' : ''} aria-pressed={alvoSelecao === a}
          title={t(`famf_sel_alvo_${a}_dica` as keyof Dict)}
          onClick={() => useFamilia.getState().set({ alvoSelecao: a })}>{t(`famf_sel_alvo_${a}` as keyof Dict)}</button>
      ))}
    </div>
  );
}

/** Faixa inferior do vão sob o mouse: medida, alvo da porta e volta ao modo selecionar. */
export function Familia3DBadgeVao({ modo3d, temFrentes }: { modo3d: ModoInteracao3DFamilia; temFrentes: boolean }): ReactElement | null {
  const { t } = useT();
  const hoverVao = useFamilia((s) => s.hoverVao);
  const alvoPorta = useFamilia((s) => s.alvoPorta);
  if (hoverVao === null) return null;
  return (
    <div className="fam3d-badge" role="status" aria-live="polite">
      <span className="fam3d-badge-modo">{t(chaveDoModo3d(modo3d) ?? 'famf_rb_selecionar')}</span>
      <span className="fam3d-badge-medida">
        {Math.round(hoverVao.medidaInicioMm)} mm | {Math.round(hoverVao.medidaFimMm)} mm
      </span>
      {modo3d === 'porta' && !temFrentes && (
        <button
          type="button"
          className="fam3d-badge-voltar"
          onClick={() => useFamilia.getState().set({ alvoPorta: alvoPorta === 'inteiro' ? 'vao' : 'inteiro' })}
        >
          {alvoPorta === 'inteiro' ? `${t('famf_onde_porta')}: ${t('famf_movel_inteiro')}` : `${t('famf_onde_porta')}: ${t('famf_so_este_espaco')}`}
        </button>
      )}
      {modo3d !== 'selecionar' && (
        <button
          type="button"
          className="fam3d-badge-voltar"
          onClick={() => useFamilia.getState().set({ modo3d: 'selecionar' })}
        >
          {t('famf_rb_selecionar')}
        </button>
      )}
    </div>
  );
}
