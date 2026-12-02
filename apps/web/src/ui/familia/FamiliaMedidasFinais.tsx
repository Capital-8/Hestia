import { caixasDeResolucao, tamanhoTotalDasCaixas } from '@hestia/engine';
import { definirMedidaFinal, faixaDaMedida } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, CampoNumero, Dica, LinhaCampo } from '../kit/index.ts';
import { medidasPadraoDe } from './familiaMedidasPadrao.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/** Medidas finais (L, A, P): o `padrao` que o módulo tem ao ser inserido. Cada edição confirmada é um passo de desfazer. */

const CAMPOS = [['L', 'Largura'], ['A', 'Altura'], ['P', 'Profundidade']] as const;

function CampoMedida({ id, rotulo }: { id: 'L' | 'A' | 'P'; rotulo: string }): ReactElement | null {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const executar = useFamilia((s) => s.executar);
  const faixa = faixaDaMedida(familia, id);
  const [erro, setErro] = useState<string | null>(null);
  if (faixa === null) return null;
  const aplicar = (n: number): void => {
    if (n === faixa.padrao) { setErro(null); return; }
    const motivo = executar('Medidas finais', (f) => definirMedidaFinal(f, id, n));
    setErro(motivo);
  };
  return (
    <div className="fam-ctl-reset">
      <LinhaCampo rotulo={`${rotulo} (mm)`}>
        {(lid, desc) => (
          <CampoNumero id={lid} describedBy={desc} invalid={erro !== null} decimals={0} value={faixa.padrao} onCommit={aplicar} />
        )}
      </LinhaCampo>
      <div className="fam-cx-pills fam-medidas-padrao" role="group" aria-label={rotulo}>
        {medidasPadraoDe(id).map((mm) => (
          <button key={mm} type="button" className={`fam-cx-pill${faixa.padrao === mm ? ' on' : ''}`} title={t('famf_preset_dica', { mm })}
            onClick={() => aplicar(mm)}>{mm}</button>
        ))}
      </div>
      {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
    </div>
  );
}

export function FamiliaMedidasFinais(): ReactElement | null {
  const { t } = useT();
  const temMedidas = useFamilia((s) => CAMPOS.some(([id]) => faixaDaMedida(s.historico.atual, id) !== null));
  const res = useResolucao();
  const total = useMemo(() => tamanhoTotalDasCaixas(caixasDeResolucao(res.pecas)), [res.pecas]);
  if (!temMedidas) return null;
  return (
    <div className="fam-grp"><div className="fam-gh">Medidas finais</div>
      {CAMPOS.map(([id, rotulo]) => <CampoMedida key={id} id={id} rotulo={rotulo} />)}
      {total !== null && <Dica>{t('famf_tamanho_total', { l: Math.round(total.x), a: Math.round(total.z), p: Math.round(total.y) })}</Dica>}
      <Dica>Estas medidas são as do módulo ao inserir</Dica>
    </div>
  );
}
