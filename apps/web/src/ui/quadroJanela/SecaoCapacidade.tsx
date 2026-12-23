import { useMemo, type ReactElement } from 'react';
import {
  capacidadeFisicaDoQuadro,
  conferirCapacidadeGeometricaQuadro,
  dimensoesMontagemDoQuadro,
  fileirasQueCabemNaAltura,
  posicoesQueCabemNoTrilho,
  type Component,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, Botao, CampoNumero, Dica, LinhaCampo, Secao } from '../kit/index.ts';
import { reacomodarModulosDoQuadro } from '../quadroMontagemAcoes.ts';
import { redimensionarCapacidadeDoQuadro } from '../quadroInteriorAcoes.ts';

/* Tamanho da caixa: largura, altura, fileiras e posições, com a conferência de que tudo cabe. */

interface Props {
  store: ProjectStore;
  projeto: Project;
  componente: Component;
  onErro: (msg: string | null) => void;
}

export function SecaoCapacidade({ store, projeto, componente, onErro }: Props): ReactElement {
  const { t } = useT();
  const dimensoesCapacidade = useMemo(() => dimensoesMontagemDoQuadro(projeto, componente), [projeto, componente]);
  const geometriaCapacidade = useMemo(() => conferirCapacidadeGeometricaQuadro({
    L: dimensoesCapacidade.L,
    A: dimensoesCapacidade.A,
    trilhos: dimensoesCapacidade.trilhos,
    posicoesPorTrilho: dimensoesCapacidade.posicoesPorTrilho,
  }), [dimensoesCapacidade]);
  const capacidadeFisica = capacidadeFisicaDoQuadro(dimensoesCapacidade);
  const redimensionarCapacidade = (pedido: { L?: number; A?: number; trilhos?: number; posicoesPorTrilho?: number }): void => {
    const r = redimensionarCapacidadeDoQuadro(store, componente.id, pedido);
    onErro(r.ok ? null : r.erro);
  };
  const aplicarSugestaoCapacidade = (): void => {
    if (geometriaCapacidade.ok) return;
    redimensionarCapacidade({
      L: geometriaCapacidade.sugestao.L,
      A: geometriaCapacidade.sugestao.A,
      trilhos: dimensoesCapacidade.trilhos,
      posicoesPorTrilho: dimensoesCapacidade.posicoesPorTrilho,
    });
  };
  const reacomodarModulos = (): void => {
    const r = reacomodarModulosDoQuadro(store, componente.id);
    if (!r.ok) onErro(r.erro);
    else {
      onErro(null);
      useUi.setState({ status: r.valor.naoCabem > 0 ? t('qcap_reacomodar_parcial', { n: r.valor.naoCabem }) : t('qcap_reacomodar_ok') });
    }
  };
  return (
    <Secao titulo={t('qcap_titulo')} recolhivel aberta estadoId="quadro.capacidade">
      <div className="qp-resumo">{t('qcap_resumo', { capacidade: capacidadeFisica, fileiras: dimensoesCapacidade.trilhos, posicoes: dimensoesCapacidade.posicoesPorTrilho })}</div>
      <div className="qtr-campos">
        <LinhaCampo rotulo={t('qcap_L')} unidade="mm">
          {(id) => (
            <CampoNumero id={id} value={dimensoesCapacidade.L} decimals={0} min={1} max={10000} onCommit={(v) => redimensionarCapacidade({ L: v })} />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qcap_A')} unidade="mm">
          {(id) => (
            <CampoNumero id={id} value={dimensoesCapacidade.A} decimals={0} min={1} max={10000} onCommit={(v) => redimensionarCapacidade({ A: v })} />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qcap_trilhos')}>
          {(id) => (
            <CampoNumero
              id={id}
              value={dimensoesCapacidade.trilhos}
              decimals={0}
              min={1}
              max={Math.max(dimensoesCapacidade.trilhos, fileirasQueCabemNaAltura(dimensoesCapacidade.A))}
              onCommit={(v) => redimensionarCapacidade({ trilhos: v })}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qcap_posicoes')}>
          {(id) => (
            <CampoNumero
              id={id}
              value={dimensoesCapacidade.posicoesPorTrilho}
              decimals={0}
              min={1}
              max={Math.max(dimensoesCapacidade.posicoesPorTrilho, posicoesQueCabemNoTrilho(dimensoesCapacidade.L))}
              onCommit={(v) => redimensionarCapacidade({ posicoesPorTrilho: v })}
            />
          )}
        </LinhaCampo>
      </div>
      {!geometriaCapacidade.ok && (
        <>
          <Aviso nivel="aviso">
            {t('qcap_geometria_aviso', {
              fileiras: dimensoesCapacidade.trilhos,
              posicoes: dimensoesCapacidade.posicoesPorTrilho,
              L: Math.round(dimensoesCapacidade.L),
              A: Math.round(dimensoesCapacidade.A),
              Lmin: geometriaCapacidade.sugestao.L,
              Amin: geometriaCapacidade.sugestao.A,
            })}
          </Aviso>
          <div className="qp-acoes">
            <Botao variante="secondary" onClick={aplicarSugestaoCapacidade}>{t('qcap_aplicar_sugestao')}</Botao>
          </div>
        </>
      )}
      <div className="qp-acoes">
        <Botao variante="secondary" onClick={reacomodarModulos}>{t('qcap_reacomodar')}</Botao>
      </div>
      <Dica>{t('qcap_dica')}</Dica>
    </Secao>
  );
}
