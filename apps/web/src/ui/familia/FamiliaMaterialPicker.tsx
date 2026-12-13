import type { LadoFitaPeca, Material, Peca, PresetFita } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { MaterialSphereThumb } from '../render/panel/MaterialSphereThumb.tsx';

/*
 * Controles visuais de acabamento (E9): grade de esferas reutilizando `MaterialSphereThumb` e diagrama interativo dos
 * 4 lados de fita de borda para o painel da peça e da camada Acabamento.
 */

interface PropsPicker {
  materiais: readonly Material[];
  atual: string | undefined;
  rotulo?: string;
  permitirPadrao?: boolean;
  limite?: number;
  aoEscolher: (materialId: string | undefined) => void;
}

/** Grade compacta de esferas clicáveis para escolher o material do corpo, de uma peça ou de uma frente. */
export function FamiliaMaterialPicker({
  materiais,
  atual,
  rotulo,
  permitirPadrao = true,
  limite = 80,
  aoEscolher,
}: PropsPicker): ReactElement {
  const { t } = useT();
  const visiveis = materiais.slice(0, limite);
  return (
    <div className="fam-mat-bloco">
      {rotulo !== undefined && (
        <div className="fam-row fam-mat-cab">
          <label>{rotulo}</label>
          {permitirPadrao && atual !== undefined && (
            <button type="button" className="fam-cx-pill" onClick={() => aoEscolher(undefined)}>
              {t('fame_mat_padrao')}
            </button>
          )}
        </div>
      )}
      <div className="fam-mat-grade">
        {visiveis.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`fam-mat-btn${atual === m.id ? ' on' : ''}`}
            title={m.name}
            aria-label={m.name}
            aria-pressed={atual === m.id}
            onClick={() => aoEscolher(m.id)}
          >
            <MaterialSphereThumb material={m} size={96} selected={atual === m.id} />
          </button>
        ))}
      </div>
    </div>
  );
}

interface PropsFitaBox {
  fita: Peca['fita'] | undefined;
  fitaAtiva: string;
  aoAlternarLado: (lado: LadoFitaPeca, proximo: string | undefined) => void;
  /** Aplica um padrão pronto trocando o mapa inteiro (4 lados, só frente ou frente e laterais). */
  aoAplicarPreset: (preset: PresetFita) => void;
  aoLimparTodas: () => void;
}

/** Diagrama clicável dos 4 lados da peça (Frente, Fundo, Direita, Esquerda) e padrões prontos de fita. */
export function SeletorFitaQuatroLados({
  fita,
  fitaAtiva,
  aoAlternarLado,
  aoAplicarPreset,
  aoLimparTodas,
}: PropsFitaBox): ReactElement {
  const { t } = useT();
  const btn = (lado: LadoFitaPeca, texto: string, extraCls: string): ReactElement => {
    const ativo = fita?.[lado] !== undefined;
    return (
      <button
        type="button"
        className={`fam-fita-borda ${extraCls}${ativo ? ' on' : ''}`}
        title={ativo ? fita![lado] : t('fame_fita_limpar')}
        aria-pressed={ativo}
        onClick={() => aoAlternarLado(lado, ativo ? undefined : fitaAtiva)}
      >
        {texto}
      </button>
    );
  };
  return (
    <div className="fam-mat-bloco">
      <div className="fam-fita-cruz">
        <div className="fam-fita-top">{btn('n', t('fame_fita_frente'), 'h')}</div>
        <div className="fam-fita-meio">
          {btn('o', t('fame_fita_esq'), 'v')}
          <div className="fam-fita-miolo" />
          {btn('l', t('fame_fita_dir'), 'v')}
        </div>
        <div className="fam-fita-bot">{btn('s', t('fame_fita_fundo'), 'h')}</div>
      </div>
      <div className="fam-cx-acoes-lin">
        <Botao onClick={() => aoAplicarPreset('quatro_lados')}>{t('fame_fita_4lados')}</Botao>
        <Botao onClick={() => aoAplicarPreset('so_frente')}>{t('fame_fita_so_frente')}</Botao>
        <Botao onClick={() => aoAplicarPreset('frente_laterais')}>{t('fame_fita_frente_laterais')}</Botao>
        <Botao onClick={aoLimparTodas}>{t('fame_fita_limpar')}</Botao>
      </div>
    </div>
  );
}
