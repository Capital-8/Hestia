import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { FORMAS_FAIXA, ICONE_FORMA, ROTULO_FORMA, criarCorpoNoEditor } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Grupo "Formas" da faixa do editor de móveis (0.2.9): extrusão, revolução, varredura, transição e malha criam um corpo
 * direto na família aberta, sem passar pelo botão "Sistemas" (instalações). As recusas do modelo aparecem ao lado.
 */

const ESTILO_BOTAO = { width: 'auto', padding: '0 8px', gap: 4 } as const;
const ESTILO_ROTULO = { whiteSpace: 'nowrap' } as const;

export function FamiliaFaixaFormas(): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const criar = (tipo: (typeof FORMAS_FAIXA)[number]): void => setErro(criarCorpoNoEditor(tipo));
  return (
    <>
      <span className="fam-ferrs-sep" aria-hidden="true" />
      <span className="fam-ferrs-grupo" title={t('fam_formas_dica')}>{t('fam_formas')}</span>
      {FORMAS_FAIXA.map((tipo) => {
        const rotulo = t(ROTULO_FORMA[tipo]);
        return (
          <span key={tipo} className="fam-ferrs-item">
            <button
              type="button"
              className="fam-tb-btn"
              style={ESTILO_BOTAO}
              title={`${rotulo}\n— ${t('fam_corpo_criar_dica', { forma: rotulo })}`}
              aria-label={rotulo}
              onClick={() => criar(tipo)}
            >
              <Icon name={ICONE_FORMA[tipo]} size={22} />
              <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{rotulo}</span>
            </button>
          </span>
        );
      })}
      <span className="fam-ferrs-item">
        <button
          type="button"
          className="fam-tb-btn"
          style={ESTILO_BOTAO}
          title={`${t('fam_me_criar')}\n— ${t('fam_me_criar_dica')}`}
          aria-label={t('fam_me_criar')}
          onClick={() => setErro(criarCorpoNoEditor('malhaEditavel'))}
        >
          <Icon name="mesh" size={22} />
          <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{t('fam_me_criar')}</span>
        </button>
      </span>
      <span className="fam-ferrs-item">
        <button
          type="button"
          className="fam-tb-btn"
          style={ESTILO_BOTAO}
          title={`${t('fam_est_botao')}\n— ${t('fam_est_botao_dica')}`}
          aria-label={t('fam_est_botao')}
          onClick={() => useFamilia.getState().set({ dialogo: 'estofado' })}
        >
          <Icon name="style" size={22} />
          <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{t('fam_est_botao')}</span>
        </button>
      </span>
      <span className="fam-ferrs-sep" aria-hidden="true" />
      <span className="fam-ferrs-item">
        <button
          type="button"
          className="fam-tb-btn"
          style={ESTILO_BOTAO}
          title={t('fam_tr_aba_deformar')}
          aria-label={t('fam_tr_aba_deformar')}
          onClick={() => useFamilia.getState().set({ abaTransformar: 'deformar' })}
        >
          <Icon name="style" size={22} />
          <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{t('fam_tr_aba_deformar')}</span>
        </button>
      </span>
      <span className="fam-ferrs-item">
        <button
          type="button"
          className="fam-tb-btn"
          style={ESTILO_BOTAO}
          title={t('fam_tr_aba_repetir')}
          aria-label={t('fam_tr_aba_repetir')}
          onClick={() => useFamilia.getState().set({ abaTransformar: 'repetir' })}
        >
          <Icon name="component" size={22} />
          <span className="fam-tb-rotulo" style={ESTILO_ROTULO}>{t('fam_tr_aba_repetir')}</span>
        </button>
      </span>
      {erro !== null && <span className="fam-msg erro" role="alert">{erro}</span>}
    </>
  );
}
