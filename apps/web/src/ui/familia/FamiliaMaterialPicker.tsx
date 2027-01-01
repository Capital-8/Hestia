import { listarMateriaisNaCena, type LadoFitaPeca, type Material, type Peca, type PresetFita } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { MaterialThumb } from '../materiais/MaterialThumb.tsx';
import { SeletorMateriais } from '../materiais/SeletorMateriais.tsx';
import { posicaoDoLado, ROTULO_DO_LADO, ROTULO_DO_PADRAO } from './ladosFita.ts';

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
  /** Cartões arrastáveis para soltar no 3D do editor (mesmo MIME do editor de materiais). */
  arrastavel?: boolean;
  aoEscolher: (materialId: string | undefined) => void;
}

/** Grade compacta de esferas clicáveis para escolher o material do corpo, de uma peça ou de uma frente. */
export function FamiliaMaterialPicker({
  materiais,
  atual,
  rotulo,
  permitirPadrao = true,
  limite = 80,
  arrastavel = true,
  aoEscolher,
}: PropsPicker): ReactElement {
  const { t } = useT();
  const projeto = useProject();
  const [aberto, setAberto] = useState(false);
  const usados = useMemo(() => new Set(listarMateriaisNaCena(projeto).map((u) => u.materialId)), [projeto]);
  const lista = useMemo(() => materiais.slice(0, Math.max(limite, 400)), [materiais, limite]);
  const atualMat = materiais.find((m) => m.id === atual);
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
      <button type="button" className="fam-mat-atual" aria-expanded={aberto} aria-label={rotulo ?? t('matpro_escolher')} onClick={() => setAberto((v) => !v)}>
        {atualMat ? <MaterialThumb material={atualMat} size={96} selected /> : null}
        <span className="fam-mat-atual-nome">{atualMat?.name ?? t('matpro_escolher')}</span>
      </button>
      {aberto && (
        <SeletorMateriais
          materiais={lista}
          usados={usados}
          atual={atual}
          compacto
          altura={240}
          arrastavel={arrastavel}
          onEscolher={(m) => {
            aoEscolher(m.id);
            setAberto(false);
          }}
        />
      )}
    </div>
  );
}

interface PropsFitaBox {
  /** Eixo da espessura da peça: define qual borda é a frente, o fundo, em cima ou embaixo. */
  eixo: Peca['eixo'];
  fita: Peca['fita'] | undefined;
  fitaAtiva: string;
  aoAlternarLado: (lado: LadoFitaPeca, proximo: string | undefined) => void;
  /** Aplica um padrão pronto trocando o mapa inteiro (4 lados, só frente ou frente e laterais). */
  aoAplicarPreset: (preset: PresetFita) => void;
  aoLimparTodas: () => void;
}

/** Diagrama clicável dos 4 lados da peça, com o nome de cada borda no móvel, e padrões prontos de fita. */
export function SeletorFitaQuatroLados({
  eixo,
  fita,
  fitaAtiva,
  aoAlternarLado,
  aoAplicarPreset,
  aoLimparTodas,
}: PropsFitaBox): ReactElement {
  const { t } = useT();
  const btn = (lado: LadoFitaPeca, extraCls: string): ReactElement => {
    const ativo = fita?.[lado] !== undefined;
    return (
      <button
        type="button"
        className={`fam-fita-borda ${extraCls}${ativo ? ' on' : ''}`}
        title={ativo ? fita![lado] : t('fame_fita_limpar')}
        aria-pressed={ativo}
        onClick={() => aoAlternarLado(lado, ativo ? undefined : fitaAtiva)}
      >
        {t(ROTULO_DO_LADO[posicaoDoLado(eixo, lado)])}
      </button>
    );
  };
  return (
    <div className="fam-mat-bloco">
      <div className="fam-fita-cruz">
        <div className="fam-fita-top">{btn('n', 'h')}</div>
        <div className="fam-fita-meio">
          {btn('o', 'v')}
          <div className="fam-fita-miolo" />
          {btn('l', 'v')}
        </div>
        <div className="fam-fita-bot">{btn('s', 'h')}</div>
      </div>
      <div className="fam-cx-acoes-lin">
        <Botao onClick={() => aoAplicarPreset('quatro_lados')}>{t('fame_fita_4lados')}</Botao>
        <Botao onClick={() => aoAplicarPreset('so_frente')}>{t(ROTULO_DO_PADRAO[eixo].so_frente)}</Botao>
        <Botao onClick={() => aoAplicarPreset('frente_laterais')}>{t(ROTULO_DO_PADRAO[eixo].frente_laterais)}</Botao>
        <Botao onClick={aoLimparTodas}>{t('fame_fita_limpar')}</Botao>
      </div>
    </div>
  );
}
