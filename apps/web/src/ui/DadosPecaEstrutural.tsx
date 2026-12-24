import type { ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { Group, Row } from './fields.tsx';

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
  /** Texto pronto da linha de vínculo, para a peça armada sem lista de regras (escada). */
  vinculo?: string;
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
  vinculo,
}: DadosPecaEstruturalProps): ReactElement {
  const { t } = useT();
  const propria = regrasProprias !== undefined && regrasProprias !== null;
  const regras = propria ? regrasProprias : regrasTipo;
  const origem = propria
    ? t('arm_elem_propria_curta')
    : regrasTipo > 0 ? t('arm_elem_usar_tipo_curto') : t('str_fld_none');
  return (
    <>
      <Group title={t('str_pgrp_type_material')} stateKey={`${idPrefix}.tipo-material`}>
        <Row label={t('stt_f_materialId')} fromType><span className="val">{material}</span></Row>
        {dimensoes.map((d) => (
          <Row key={d.rotulo} label={d.rotulo} fromType><span className="val">{d.valor}</span></Row>
        ))}
      </Group>
      <Group title={t('str_pgrp_reinforcement_link')} stateKey={`${idPrefix}.armadura-vinculo`}>
        <Row label={t('arm_elem_toggle')}>
          <span className="val">{vinculo ?? (regras > 0 ? `${origem} · ${regras}` : origem)}</span>
        </Row>
      </Group>
    </>
  );
}
