import type { Familia } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao, Dica } from '../kit/index.ts';
import { tipoCriador } from './criadorMoveis.ts';
import { FamiliaMedidasFinais } from './FamiliaMedidasFinais.tsx';
import { useFamilia } from './familiaStore.ts';

/*
 * Painel da aba do tipo (0.2.9): o móvel não é marcenaria, então a aba principal mostra o tipo escolhido, as medidas
 * finais e os atalhos para Materiais (Acabamento) e Produção (Montagem). As formas do corpo vivem na faixa "Formas",
 * sempre visível, e continuam paramétricas.
 */

export function FamiliaSecaoTipo({ familia }: { familia: Familia }): ReactElement {
  const { t } = useT();
  const tipo = tipoCriador(familia.criadorTipo);
  const corpos = familia.corpos?.length ?? 0;
  const pecas = familia.pecas.length;
  const irPara = (camada: 'acabamento' | 'montagem'): void => useFamilia.getState().selecionarCamada(camada);
  return (
    <div className="fam-grp fam-tipo-painel">
      <div className="fam-gh">{t('famc_tipo_gh')}</div>
      {tipo !== undefined && <div className="fam-tipo-nome">{t(tipo.rotulo)}</div>}
      <div className="fam-tipo-contagens">
        {corpos > 0 && <span>{t('famc_tipo_formas', { n: corpos })}</span>}
        {pecas > 0 && <span>{t('famc_tipo_pecas', { n: pecas })}</span>}
      </div>
      <FamiliaMedidasFinais />
      <Dica>{t('famc_tipo_dica')}</Dica>
      <div className="fam-cx-acoes-lin">
        <Botao variante="small" onClick={() => irPara('acabamento')}>{t('famc_tipo_ir_materiais')}</Botao>
        <Botao variante="small" onClick={() => irPara('montagem')}>{t('famc_tipo_ir_producao')}</Botao>
      </div>
    </div>
  );
}
