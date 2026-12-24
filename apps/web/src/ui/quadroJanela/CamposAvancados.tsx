import type { ReactElement } from 'react';
import {
  CORES_SINALIZADOR,
  DIMENSOES_CAIXA_MOLDADA_MM,
  FORMATOS_FUSIVEL,
  FUNCOES_BORNE,
  TAMANHOS_CARCACA,
  TIPOS_MODULO_QUADRO_OFERECIDOS,
  capacidadeInterrupcaoPadraoKa,
  correntePadraoDoTipo,
  polosPadraoDoTipo,
  tamanhoCarcacaPorCorrente,
  tipoAceitaCapacidadeInterrupcao,
  type ModuloQuadro,
  type TipoModuloQuadro,
} from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Alternar, CampoNumero, Dica, LinhaCampo, Lista, Secao } from '../kit/index.ts';

/* Campos menos usados de uma peça: trocar o tipo, capacidade de interrupção, alavanca e os próprios de cada tipo. */

interface Props {
  modulo: ModuloQuadro;
  editar: (patch: Partial<Omit<ModuloQuadro, 'id'>>) => void;
}

export function CamposAvancados({ modulo: m, editar }: Props): ReactElement {
  const { t } = useT();
  const oferecidos: readonly TipoModuloQuadro[] = TIPOS_MODULO_QUADRO_OFERECIDOS;
  const temCamposProprios = m.tipo === 'CAIXA_MOLDADA' || m.tipo === 'FUSIVEL' || m.tipo === 'SINALIZADOR' || m.tipo === 'BORNE_PASSAGEM';
  const tipos = oferecidos.includes(m.tipo) ? oferecidos : [...oferecidos, m.tipo];
  const trocarTipo = (v: string): void => {
    const escolhido = tipos.find((x) => x === v) ?? '1P';
    const corrente = correntePadraoDoTipo(escolhido);
    editar({
      tipo: escolhido,
      polos: polosPadraoDoTipo(escolhido),
      corrente,
      ...(tipoAceitaCapacidadeInterrupcao(escolhido) ? { capacidadeInterrupcaoKa: capacidadeInterrupcaoPadraoKa(escolhido, corrente) } : {}),
      ...(escolhido === 'SINALIZADOR' ? { cor: 'verde' } : {}),
      ...(escolhido === 'BORNE_PASSAGEM' ? { cor: 'fase' } : {}),
      ...(escolhido === 'FUSIVEL' ? { fusivel: '10x38' as const } : {}),
    });
  };
  return (
    <Secao titulo={t('qmj_mais_opcoes')} recolhivel aberta={temCamposProprios} estadoId={temCamposProprios ? 'quadro.janela.peca.tipo' : 'quadro.janela.peca'}>
      <LinhaCampo rotulo={t('qx_tipo')}>
        {(id) => <Lista id={id} value={m.tipo} opcoes={tipos.map((x) => ({ valor: x, rotulo: t(`qx_tipo_${x}` as keyof Dict) }))} onChange={trocarTipo} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('qx_alavanca')}>
        {(id) => <Alternar id={id} checked={m.ligado !== false} ariaLabel={t('qx_alavanca')} onChange={(v) => editar({ ligado: v })} />}
      </LinhaCampo>
      {tipoAceitaCapacidadeInterrupcao(m.tipo) && (
        <LinhaCampo rotulo={t('qx_capacidade_interrupcao')} unidade="kA">
          {(id) => (
            <CampoNumero
              id={id}
              value={m.capacidadeInterrupcaoKa ?? capacidadeInterrupcaoPadraoKa(m.tipo, m.corrente)}
              decimals={1}
              min={0.5}
              max={500}
              onCommit={(v) => editar({ capacidadeInterrupcaoKa: v })}
            />
          )}
        </LinhaCampo>
      )}
      {m.tipo === 'FUSIVEL' && (
        <LinhaCampo rotulo={t('qx_fusivel')}>
          {(id) => (
            <Lista
              id={id}
              value={m.fusivel ?? '10x38'}
              opcoes={FORMATOS_FUSIVEL.map((f) => ({ valor: f, rotulo: t(f === '10x38' ? 'qx_fusivel_10x38' : 'qx_fusivel_14x51') }))}
              onChange={(v) => editar({ fusivel: v === '14x51' ? '14x51' : '10x38' })}
            />
          )}
        </LinhaCampo>
      )}
      {(m.tipo === 'SINALIZADOR' || m.tipo === 'BORNE_PASSAGEM') && (
        <LinhaCampo rotulo={m.tipo === 'SINALIZADOR' ? t('qx_cor') : t('qx_funcao_borne')}>
          {(id) => {
            const opcoes = m.tipo === 'SINALIZADOR'
              ? CORES_SINALIZADOR.map((c) => ({ valor: c, rotulo: t(`qx_cor_${c}` as keyof Dict) }))
              : FUNCOES_BORNE.map((f) => ({ valor: f, rotulo: t(`qx_funcao_${f}` as keyof Dict) }));
            const atual = m.cor ?? (m.tipo === 'SINALIZADOR' ? 'verde' : 'fase');
            return <Lista id={id} value={atual} opcoes={opcoes} onChange={(v) => editar({ cor: v })} />;
          }}
        </LinhaCampo>
      )}
      {m.tipo === 'CAIXA_MOLDADA' && (() => {
        const tamanho = m.tamanhoCarcaca ?? tamanhoCarcacaPorCorrente(m.corrente);
        const base = DIMENSOES_CAIXA_MOLDADA_MM[tamanho];
        const larg = m.dimensoesPotenciaMm?.larguraMm ?? base.larguraMm;
        const alt = m.dimensoesPotenciaMm?.alturaMm ?? base.alturaMm;
        const prof = m.dimensoesPotenciaMm?.profundidadeMm ?? base.profundidadeMm;
        const atualX = m.posicaoPotenciaMm?.x ?? 0;
        const atualZ = m.posicaoPotenciaMm?.z ?? 0;
        return (
          <>
            <LinhaCampo rotulo={t('qx_tamanho_carcaca')}>
              {(id) => (
                <Lista
                  id={id}
                  value={tamanho}
                  opcoes={TAMANHOS_CARCACA.map((c) => ({ valor: c, rotulo: t(`qx_carcaca_${c}` as keyof Dict) }))}
                  onChange={(v) => {
                    const novo = v === 'pequena' || v === 'media' || v === 'grande' ? v : 'pequena';
                    editar({ tamanhoCarcaca: novo, dimensoesPotenciaMm: undefined });
                  }}
                />
              )}
            </LinhaCampo>
            <div className="qp-resumo">{t('qx_dimensoes_potencia')}</div>
            <LinhaCampo rotulo={t('qx_largura_mm')} unidade="mm">
              {(id) => <CampoNumero id={id} value={larg} decimals={1} min={10} max={2000} onCommit={(v) => editar({ dimensoesPotenciaMm: { ...m.dimensoesPotenciaMm, larguraMm: v } })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_altura_mm')} unidade="mm">
              {(id) => <CampoNumero id={id} value={alt} decimals={1} min={10} max={2000} onCommit={(v) => editar({ dimensoesPotenciaMm: { ...m.dimensoesPotenciaMm, alturaMm: v } })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_profundidade_mm')} unidade="mm">
              {(id) => <CampoNumero id={id} value={prof} decimals={1} min={10} max={2000} onCommit={(v) => editar({ dimensoesPotenciaMm: { ...m.dimensoesPotenciaMm, profundidadeMm: v } })} />}
            </LinhaCampo>
            <div className="qp-resumo">{t('qx_posicao_potencia')}</div>
            <LinhaCampo rotulo={t('qx_pos_x')} unidade="mm">
              {(id) => <CampoNumero id={id} value={atualX} decimals={1} min={0} max={100000} onCommit={(v) => editar({ posicaoPotenciaMm: { x: v, z: atualZ } })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_pos_z')} unidade="mm">
              {(id) => <CampoNumero id={id} value={atualZ} decimals={1} min={0} max={100000} onCommit={(v) => editar({ posicaoPotenciaMm: { x: atualX, z: v } })} />}
            </LinhaCampo>
            <Dica>{t('qx_potencia_dica')}</Dica>
          </>
        );
      })()}
    </Secao>
  );
}
