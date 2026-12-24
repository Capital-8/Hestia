import type { ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { LinhaCampo, Secao } from './kit/index.ts';

export interface DimensaoDaPeca {
  rotulo: string;
  valor: string;
}

export interface DadosPecaEstruturalProps {
  /** Prefixo estável dos ids e do estado aberto/fechado das seções. */
  idPrefix: string;
  material: string;
  dimensoes: readonly DimensaoDaPeca[];
  /** Regras de armadura do tipo. */
  regrasTipo: number;
  /** Regras próprias da instância; ausente = usa as do tipo. */
  regrasProprias?: number | null;
}

/**
 * Resumo agrupado da peça estrutural no painel de propriedades: material e dimensões do tipo (com unidade) num grupo,
 * e o vínculo com a armadura (do tipo ou própria) noutro. O tipo fica no cabeçalho do painel e a identificação na
 * marca estrutural (ou no `mark` da escada), logo acima, sem repetir os mesmos dados.
 */
export function DadosPecaEstrutural({
  idPrefix,
  material,
  dimensoes,
  regrasTipo,
  regrasProprias,
}: DadosPecaEstruturalProps): ReactElement {
  const { t } = useT();
  const propria = regrasProprias !== undefined && regrasProprias !== null;
  const regras = propria ? regrasProprias : regrasTipo;
  const origem = propria
    ? t('arm_elem_propria_curta')
    : regrasTipo > 0 ? t('arm_elem_usar_tipo_curto') : t('str_fld_none');
  return (
    <>
      <Secao titulo={t('str_pgrp_type_material')} estadoId={`${idPrefix}.tipo-material`}>
        <LinhaCampo rotulo={t('stt_f_materialId')} doTipo><span>{material}</span></LinhaCampo>
        {dimensoes.map((d) => (
          <LinhaCampo key={d.rotulo} rotulo={d.rotulo} doTipo><span>{d.valor}</span></LinhaCampo>
        ))}
      </Secao>
      <Secao titulo={t('str_pgrp_reinforcement_link')} estadoId={`${idPrefix}.armadura-vinculo`}>
        <LinhaCampo rotulo={t('arm_elem_toggle')}>
          <span>{regras > 0 ? `${origem} · ${regras}` : origem}</span>
        </LinhaCampo>
      </Secao>
    </>
  );
}
