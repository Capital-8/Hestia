import { useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import type { Chave, PainelAba } from './familiaAbaAcoes.ts';
import { FamiliaAbaRibbon } from './FamiliaAbaRibbon.tsx';
import { PAINEIS_GERENCIAR, PAINEIS_VISTA } from './familiaAbaPaineisVista.ts';
import { PAINEIS_INSERIR, PAINEIS_MODIFICAR } from './familiaAbaPaineis.ts';

/*
 * Faixa de Sistemas do editor de famílias (MEP, fichas B3, G2): ligações, símbolos 2D, detalhe e catálogo de fabricante.
 * Fica recolhida sob a barra de contexto das camadas, para a faixa de marcenaria continuar como está; cada aba usa os
 * painéis de `familiaAbaPaineis*.ts`. As FORMAS curvas (extrusão, revolução, varredura, transição e malha) saíram daqui
 * e vivem no grupo "Formas" da faixa de móveis.
 */

type AbaSistemas = 'inserir' | 'modificar' | 'vista' | 'gerenciar';

const ABAS: ReadonlyArray<{ id: AbaSistemas; rotulo: keyof Dict }> = [
  { id: 'inserir', rotulo: 'fa_aba_inserir' },
  { id: 'modificar', rotulo: 'fa_aba_modificar' },
  { id: 'vista', rotulo: 'fa_aba_vista' },
  { id: 'gerenciar', rotulo: 'fa_aba_gerenciar' },
];

const PAINEIS_DA_ABA: Record<AbaSistemas, { titulo: Chave; paineis: PainelAba[] }> = {
  inserir: { titulo: 'fa_aba_inserir', paineis: PAINEIS_INSERIR },
  modificar: { titulo: 'fa_aba_modificar', paineis: PAINEIS_MODIFICAR },
  vista: { titulo: 'fa_aba_vista', paineis: PAINEIS_VISTA },
  gerenciar: { titulo: 'fa_aba_gerenciar', paineis: PAINEIS_GERENCIAR },
};

export function FamiliaFaixaSistemas(): ReactElement {
  const { t } = useT();
  const [aberta, setAberta] = useState(false);
  const [aba, setAba] = useState<AbaSistemas>('inserir');
  return (
    <div className="fam-sistemas">
      <button
        type="button"
        className={`fam-bt${aberta ? ' on' : ''}`}
        aria-expanded={aberta}
        title={t('fam_sistemas_dica')}
        onClick={() => setAberta((a) => !a)}
      >
        {t('fam_sistemas')}
      </button>
      {aberta && (
        <>
          <nav className="ribbon-tabs" aria-label={t('fam_sistemas')}>
            {ABAS.map((a) => (
              <button key={a.id} type="button" className={`rtab${aba === a.id ? ' on' : ''}`} aria-pressed={aba === a.id} onClick={() => setAba(a.id)}>
                {t(a.rotulo)}
              </button>
            ))}
          </nav>
          <FamiliaAbaRibbon titulo={PAINEIS_DA_ABA[aba].titulo} paineis={PAINEIS_DA_ABA[aba].paineis} />
        </>
      )}
    </div>
  );
}
