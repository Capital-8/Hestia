import { Fragment, useState, type ReactElement } from 'react';
import {
  chegadaDoQuadro,
  LADOS_CHEGADA_QUADRO,
  MODULOS_DIN,
  parametrosDeMontagemDoQuadro,
  SECOES_CONDUTOR_MM2,
  type ChegadaQuadro,
  type Component,
  type Project,
  type ProjectStore,
  type ResultadoAutoMontagem,
} from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Alternar, Aviso, Botao, CampoNumero, Dica, LinhaCampo, Lista, Secao } from '../kit/index.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { aplicarAutoMontagem, preverAutoMontagem } from '../quadroMontagemAcoes.ts';
import { QuadroTrilhosSecao } from '../QuadroTrilhosSecao.tsx';
import { QuadroBarramentosSecao } from '../QuadroBarramentosSecao.tsx';
import { QuadroFiacaoSecao } from '../QuadroFiacaoSecao.tsx';
import { QuadroFluxoSecao } from '../QuadroFluxoSecao.tsx';
import { ajustarFases, gravarChegada, limparFiosSemPonta } from './acoes.ts';
import { listaDeFios } from './listaDeFios.ts';
import { SecaoCapacidade } from './SecaoCapacidade.tsx';
import type { Etapa } from './ColunaEsquerda.tsx';
import type { Esquema } from './esquemaTipos.ts';
import type { SelecaoQuadro } from './EsquemaVista.tsx';
import { decimais } from './numero.ts';
import { chaveDaChegada, UsoDoQuadro } from './UsoDoQuadro.tsx';

/* Controles da etapa escolhida no passo a passo. Nenhuma etapa bloqueia as outras. */

interface Props {
  store: ProjectStore;
  projeto: Project;
  componente: Component;
  etapa: Etapa;
  esquema: Esquema;
  selecao: SelecaoQuadro;
  onSelecionar: (s: SelecaoQuadro) => void;
  onErro: (msg: string | null) => void;
}

const SECOES_DA_CHEGADA = SECOES_CONDUTOR_MM2.filter((s) => s >= 4);

export function PainelEtapa(props: Props): ReactElement {
  const { t } = useT();
  return (
    <section className="qmj-bloco" data-painel-etapa={props.etapa}>
      <h3>{t(props.etapa === 'chegada' ? chaveDaChegada(props.projeto, props.componente.id) : (`qmj_etapa_${props.etapa}` as keyof Dict))}</h3>
      <Dica>{t(props.etapa === 'chegada' && chaveDaChegada(props.projeto, props.componente.id) === 'qmj_chegada_outro' ? 'qmj_dica_chegada_outro' : (`qmj_dica_${props.etapa}` as keyof Dict))}</Dica>
      {props.etapa === 'caixa' && <EtapaCaixa {...props} />}
      {props.etapa === 'chegada' && <EtapaChegada {...props} />}
      {props.etapa === 'protecoes' && <EtapaProtecoes {...props} />}
      {props.etapa === 'circuitos' && <EtapaCircuitos {...props} />}
      {props.etapa === 'ligacoes' && <EtapaLigacoes {...props} />}
    </section>
  );
}

function EtapaCaixa({ store, projeto, componente, selecao, onSelecionar, onErro }: Props): ReactElement {
  const { t } = useT();
  const q = parametrosDeMontagemDoQuadro(projeto, componente);
  const familia = projeto.componentFamilies?.[componente.familyId];
  const tipo = familia?.tipos.find((x) => x.id === (componente.typeId ?? familia.tipoPadrao));
  const valor = (id: string): unknown => componente.values?.[id] ?? tipo?.valores?.[id] ?? familia?.parametros.find((x) => x.id === id)?.padrao;
  const gravar = (id: string, v: string | number | boolean): void => {
    const r = aplicarValorDeParametro(store, [componente.id], id, v);
    onErro(r.ok ? null : r.erro);
  };
  const opcoesDin = [...new Set([...MODULOS_DIN, q.modulosDIN])].sort((a, b) => a - b);
  return (
    <>
      <LinhaCampo rotulo={t('qmj_capacidade')}>
        {(id) => <Lista id={id} value={String(q.modulosDIN)} opcoes={opcoesDin.map((n) => ({ valor: String(n), rotulo: t('qmj_n_modulos', { n }) }))} onChange={(v) => gravar('modulosDIN', Number(v))} />}
      </LinhaCampo>
      <UsoDoQuadro store={store} projeto={projeto} componente={componente} onErro={onErro} />
      <LinhaCampo rotulo={t('qmj_montagem')}>
        {(id) => <Lista id={id} value={q.montagem} opcoes={[{ valor: 'embutir', rotulo: t('qmj_embutir') }, { valor: 'sobrepor', rotulo: t('qmj_sobrepor') }]} onChange={(v) => gravar('montagem', v)} />}
      </LinhaCampo>
      <SecaoCapacidade store={store} projeto={projeto} componente={componente} onErro={onErro} />
      <QuadroTrilhosSecao projeto={projeto} componente={componente} selecionadoId={selecao?.tipo === 'modulo' ? selecao.id : null} onSelecionarModulo={(id) => onSelecionar(id ? { tipo: 'modulo', id } : null)} />
      <QuadroBarramentosSecao projeto={projeto} componente={componente} />
      <Secao titulo={t('qmj_opcoes')} recolhivel aberta={false} estadoId="quadro.janela.opcoes">
        <Alternar checked={valor('mostrarFiacao') !== false} onChange={(v) => gravar('mostrarFiacao', v)}>{t('qmj_fiacao_no_3d')}</Alternar>
        <Alternar checked={valor('dpsFalha') === true} onChange={(v) => gravar('dpsFalha', v)}>{t('qmj_dps_falha')}</Alternar>
        <LinhaCampo rotulo={t('qmj_pente_modulos')}>
          {(id) => <CampoNumero id={id} value={Number(valor('penteModulos') ?? 0)} decimals={0} min={0} max={54} onCommit={(v) => gravar('penteModulos', v)} />}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qmj_limite_desequilibrio')} unidade="%">
          {(id) => <CampoNumero id={id} value={Number(valor('limiteDesbalanceamentoPct') ?? 30)} decimals={0} min={0} max={100} onCommit={(v) => gravar('limiteDesbalanceamentoPct', v)} />}
        </LinhaCampo>
      </Secao>
    </>
  );
}

function EtapaChegada({ store, projeto, componente, onErro }: Props): ReactElement {
  const { t } = useT();
  const chegada = chegadaDoQuadro(projeto, componente);
  const gravada = componente.chegadaQuadro !== undefined;
  const mudar = (patch: Partial<ChegadaQuadro>): void => {
    const r = gravarChegada(store, componente.id, { ...chegada, ...patch });
    onErro(r.ok ? null : r.erro);
  };
  const secao = (rotulo: keyof Dict, chave: 'secaoFaseMm2' | 'secaoNeutroMm2' | 'secaoTerraMm2'): ReactElement => (
    <LinhaCampo rotulo={t(rotulo)}>
      {/* units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais() */}
      {(id) => <Lista id={id} value={String(chegada[chave])} opcoes={[...new Set([...SECOES_DA_CHEGADA, chegada[chave]])].sort((a, b) => a - b).map((s) => ({ valor: String(s), rotulo: `${decimais(s, t)} mm²` }))} onChange={(v) => mudar({ [chave]: Number(v) })} />}
    </LinhaCampo>
  );
  return (
    <>
      <LinhaCampo rotulo={t('qmj_chega_por')}>
        {(id) => <Lista id={id} value={chegada.lado} opcoes={LADOS_CHEGADA_QUADRO.map((l) => ({ valor: l, rotulo: t(`qmj_lado_${l}` as keyof Dict) }))} onChange={(v) => mudar({ lado: v as ChegadaQuadro['lado'] })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('qmj_fases')}>
        {(id) => <Lista id={id} value={String(chegada.fases)} opcoes={[1, 2, 3].map((n) => ({ valor: String(n), rotulo: t(`qmj_fases_${n}` as keyof Dict) }))} onChange={(v) => mudar({ fases: Number(v) as ChegadaQuadro['fases'] })} />}
      </LinhaCampo>
      <LinhaCampo rotulo={t('qmj_tensao')}>
        {(id) => <Lista id={id} value={String(chegada.tensaoFaseNeutro)} opcoes={[{ valor: '127', rotulo: '127/220 V' }, { valor: '220', rotulo: '220/380 V' }]} onChange={(v) => mudar({ tensaoFaseNeutro: v === '220' ? 220 : 127 })} />}
      </LinhaCampo>
      {secao('qmj_bitola_fase', 'secaoFaseMm2')}
      {secao('qmj_bitola_neutro', 'secaoNeutroMm2')}
      {secao('qmj_bitola_terra', 'secaoTerraMm2')}
      {!gravada && <Botao variante="primary" onClick={() => mudar({})}>{t('qmj_confirmar_chegada')}</Botao>}
    </>
  );
}

function EtapaProtecoes({ store, projeto, componente, onErro }: Props): ReactElement {
  const { t } = useT();
  const familia = projeto.componentFamilies?.[componente.familyId];
  const tipo = familia?.tipos.find((x) => x.id === (componente.typeId ?? familia.tipoPadrao));
  const bruto = componente.values?.usarCaixaMoldadaGeral ?? tipo?.valores?.usarCaixaMoldadaGeral ?? familia?.parametros.find((x) => x.id === 'usarCaixaMoldadaGeral')?.padrao;
  return (
    <Alternar checked={bruto !== false} onChange={(v) => { const r = aplicarValorDeParametro(store, [componente.id], 'usarCaixaMoldadaGeral', v); onErro(r.ok ? null : r.erro); }}>
      {t('qx_regra_caixa_moldada')}
    </Alternar>
  );
}

function EtapaCircuitos({ store, projeto, componente, onSelecionar, onErro }: Props): ReactElement {
  const { t } = useT();
  const [previa, setPrevia] = useState<ResultadoAutoMontagem | null>(null);
  const executar = (acao: () => void): void => {
    try {
      acao();
      onErro(null);
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e));
    }
  };
  const aplicar = (): void => executar(() => {
    store.transaction('Montagem automática do quadro', () => {
      aplicarAutoMontagem(store, componente.id);
      ajustarFases(store, componente.id);
      limparFiosSemPonta(store, componente.id);
    });
    setPrevia(null);
    onSelecionar(null);
  });
  return (
    <>
      <QuadroFluxoSecao projeto={projeto} componente={componente} recolhida />
      <Secao titulo={t('qx_auto_montagem')} recolhivel aberta={false} estadoId="quadro.janela.auto">
        <div className="qmj-acoes">
          <Botao variante="small" onClick={() => executar(() => setPrevia(preverAutoMontagem(store, componente.id)))}>{t('qx_auto_prever')}</Botao>
          {previa && <Botao variante="small" onClick={aplicar}>{t('qx_auto_aplicar')}</Botao>}
        </div>
        {previa && (
          <>
            {(componente.modulos ?? []).length > 0 && <Aviso nivel="aviso">{t('qmj_auto_substitui')}</Aviso>}
            <div className="qp-resumo">{t('qx_auto_resumo', {
              circuitos: previa.resumo.circuitos, disjuntores: previa.resumo.disjuntores, drs: previa.resumo.drs,
              dps: previa.resumo.dps, geral: previa.resumo.geral, reservas: previa.resumo.reservas, livres: previa.resumo.posicoesLivres,
            })}</div>
            <div className="qp-resumo">{t('qx_auto_fases', { r: previa.resumo.faseR, s: previa.resumo.faseS, t: previa.resumo.faseT })}</div>
            {previa.resumo.caixaMoldada > 0 && <div className="qp-resumo">{t('qx_auto_caixa_moldada', { n: previa.resumo.caixaMoldada })}</div>}
            {previa.modulos.length === 0 && <Dica>{t('qx_auto_sem_circuitos')}</Dica>}
            {previa.avisos.map((a, i) => <Aviso key={i} nivel="aviso">{a}</Aviso>)}
          </>
        )}
      </Secao>
    </>
  );
}

function EtapaLigacoes({ projeto, componente, esquema, selecao, onSelecionar }: Props): ReactElement {
  const { t } = useT();
  const grupos = listaDeFios(projeto, componente, esquema, t);
  return (
    <>
      {grupos.length === 0 ? <p className="qmj-vazio">{t('qmj_sem_fios')}</p> : (
        <ul className="qmj-fios">
          {grupos.map((g) => (
            <Fragment key={g.chave}>
              <li className="qmj-fios-titulo">{g.titulo}</li>
              {g.linhas.map((l) => (
                <li key={l.ligacaoId}>
                  <button type="button" className={selecao?.tipo === 'fio' && selecao.id === l.ligacaoId ? 'on' : ''} data-fio={l.ligacaoId} onClick={() => onSelecionar({ tipo: 'fio', id: l.ligacaoId })}>
                    {l.texto}
                  </button>
                </li>
              ))}
            </Fragment>
          ))}
        </ul>
      )}
      <Secao titulo={t('qmj_fiacao_fisica')} recolhivel aberta={false} estadoId="quadro.janela.fiacao">
        <QuadroFiacaoSecao projeto={projeto} componente={componente} moduloSelecionadoId={selecao?.tipo === 'modulo' ? selecao.id : null} />
      </Secao>
    </>
  );
}
