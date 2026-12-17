import { APELIDOS_MATERIAL_CORPO, corDoMaterialInstalacao, MAPA_ACABAMENTOS, OPCOES_MATERIAL_CORPO, OPCOES_MATERIAL_MOVEL, resolverMaterialVisualCorpo, type Corpo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Lista, vars } from '../kit/index.ts';

/*
 * Seletor de material do corpo (ficha K3 + móveis): numa família de MÓVEL (marcenaria/mobiliário) a lista é a de
 * acabamentos de móvel (madeira, MDF/laca, tecido, metal, vidro); numa família de instalações continua a lista de PVC,
 * cobre, aço etc. O campo de texto ao lado continua aceitando qualquer id de parâmetro/material do projeto.
 */

/** Cor da amostra; sem cor conhecida, a classe CSS usa o cinza neutro do tema. */
const corDoVisual = (id: string): string | undefined => corDoMaterialInstalacao(id) ?? MAPA_ACABAMENTOS[id]?.cor;

export function FamiliaCorpoMaterial({ corpo, movel, aplicar, seguirParametro = false }: { corpo: Pick<Corpo, 'id' | 'material'>; movel: boolean; aplicar: (material: string | undefined) => void; seguirParametro?: boolean }): ReactElement {
  const { t } = useT();
  const atual = corpo.material ?? '';
  const opcoes = movel ? OPCOES_MATERIAL_MOVEL : OPCOES_MATERIAL_CORPO;
  const ehOpcao = opcoes.some((o) => o.apelido === atual);
  const visual = resolverMaterialVisualCorpo(atual === '' ? null : atual, {}, (id) => MAPA_ACABAMENTOS[id] !== undefined);
  const rotuloSem = atual === '' ? t('fam_corpo_sem_material') : ehOpcao ? t('fam_corpo_sem_material') : seguirParametro ? 'Segue o acabamento do móvel' : t('fam_corpo_material_personalizado', { id: atual });
  return (
    <label className="fam-corpo-material">
      <span>{t('fame_mat_corpo')}</span>
      <span className="fam-corpo-amostra" aria-hidden style={vars({ '--cor': corDoVisual(APELIDOS_MATERIAL_CORPO[atual] ?? visual) })} />
      <Lista
        id={`fcn-${corpo.id}-material-lista`}
        ariaLabel={t('fame_mat_corpo')}
        value={ehOpcao ? atual : ''}
        opcoes={[
          { valor: '', rotulo: rotuloSem },
          ...opcoes.map((o) => ({ valor: o.apelido, rotulo: o.nome })),
        ]}
        onChange={(v) => aplicar(v === '' ? undefined : v)}
      />
    </label>
  );
}
