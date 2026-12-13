import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoTexto, Dica, LinhaCampo } from '../kit/index.ts';
import { idPadraoDeNome } from './familiaPeca.ts';
import { PopoverPeca } from './FamiliaPecaPopover.tsx';
import { useFamilia } from './familiaStore.ts';

/*
 * Botão "→P" dos valores de deformador, matriz e espelho: abre um popover para o valor atual virar parâmetro do tipo
 * (ângulo, inteiro, número ou comprimento). Mesmo contrato da promoção das medidas da peça: com erro nada muda.
 */

export interface FamiliaPromoverValorProps {
  /** Rótulo do valor (ex.: "Ângulo (graus)"). */
  rotulo: string;
  /** Id sugerido (a interface completa com um número quando já existe). */
  sugestaoId: string;
  /** Nome sugerido do parâmetro. */
  sugestaoNome: string;
  /** Devolve `null` no sucesso ou o motivo; a família é gravada pelo chamador. */
  aoPromover: (id: string, nome: string) => string | null;
}

export function FamiliaPromoverValor({ rotulo, sugestaoId, sugestaoNome, aoPromover }: FamiliaPromoverValorProps): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const ocupados = [...familia.parametros.map((p) => p.id), ...familia.planos.map((p) => p.id)];
  const [ancora, setAncora] = useState<DOMRect | null>(null);
  const [id, setId] = useState(() => idPadraoDeNome(sugestaoId, ocupados));
  const [nome, setNome] = useState(sugestaoNome);
  const [erro, setErro] = useState<string | null>(null);

  const promover = (): void => {
    const motivo = aoPromover(id.trim(), nome.trim() || sugestaoNome);
    if (motivo !== null) {
      setErro(motivo);
      return;
    }
    setAncora(null);
  };

  return (
    <>
      <Botao
        variante="small"
        title={t('fam_tr_promover')}
        aria-label={`${t('fam_tr_promover')}: ${rotulo}`}
        onClick={(e) => setAncora(e.currentTarget.getBoundingClientRect())}
      >
        →P
      </Botao>
      {ancora !== null && (
        <PopoverPeca ancora={ancora} titulo={t('fam_tr_promover')} onFechar={() => setAncora(null)}>
          <div className="fam-tr-promover">
            <LinhaCampo rotulo={t('fam_tr_parametro_id')}>{(idCampo) => <CampoTexto id={idCampo} value={id} onCommit={setId} />}</LinhaCampo>
            <LinhaCampo rotulo={t('fam_tr_parametro_nome')}>{(idCampo) => <CampoTexto id={idCampo} value={nome} onCommit={setNome} />}</LinhaCampo>
            <Dica>{t('fam_tr_promover_dica')}</Dica>
            {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
            <div className="fam-tr-promover-acoes">
              <Botao variante="small" onClick={() => setAncora(null)}>{t('fam_tr_cancelar')}</Botao>
              <Botao variante="primary" onClick={promover}>{t('fam_tr_promover')}</Botao>
            </div>
          </div>
        </PopoverPeca>
      )}
    </>
  );
}
