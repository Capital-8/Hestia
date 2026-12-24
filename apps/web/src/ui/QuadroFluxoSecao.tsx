import { useMemo, useState, type ReactElement } from 'react';
import {
  entradasDeEletrodutoDoQuadro,
  resolverFluxoDoQuadro,
  rotuloDoModulo,
  type AvisoFluxoQuadro,
  type Component,
  type Project,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Aviso, Botao, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import { definirEntradaDoCircuitoNoQuadro } from './quadroFluxoAcoes.ts';
import './quadroFluxo.css';

/*
 * Seção "Fluxo dos circuitos" do quadro de distribuição (ficha elet-quadro-fluxo): entradas de eletroduto por lado e
 * DN, escolha manual de entrada, borne inferior nomeado, resumo dos circuitos e avisos de entrada ocupada/insuficiente
 * com o diâmetro necessário. Só controles do kit e textos dos sete idiomas.
 */

interface Props {
  projeto: Project;
  componente: Component;
  /** Na janela de montagem começa recolhida, para a conferência ficar à vista. */
  recolhida?: boolean;
}

const ROTULO_LADO: Readonly<Record<string, keyof Dict>> = {
  topo: 'qfl_lado_topo',
  base: 'qfl_lado_base',
  esquerda: 'qfl_lado_esquerda',
  direita: 'qfl_lado_direita',
};

export function QuadroFluxoSecao({ projeto, componente, recolhida = false }: Props): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const resultado = useMemo(() => resolverFluxoDoQuadro(projeto, componente.id), [projeto, componente]);
  const entradas = useMemo(() => entradasDeEletrodutoDoQuadro(projeto, componente), [projeto, componente]);
  const destaque = useUi((s) => s.circuitoDestaque);
  const circuitos = projeto.circuitosEletricos ?? {};
  // A pessoa lê o nome da peça e o número do eletroduto, nunca os identificadores internos.
  const nomeDaPeca = (id: string): string => {
    const m = componente.modulos?.find((x) => x.id === id);
    return m ? rotuloDoModulo(projeto, m) : '';
  };
  const eletroduto = (id: string | undefined): string => (id ?? '').toUpperCase();

  const textoDoLado = (lado: string): string => {
    const chave = ROTULO_LADO[lado] ?? 'qfl_lado_topo';
    return t(chave);
  };
  const textoDoAviso = (a: AvisoFluxoQuadro): string => {
    const dn = a.diametroNecessarioMm ?? a.dnNecessario ?? 0;
    if (a.codigo === 'quadro-fluxo-entrada-ocupada') return t('qfl_aviso_ocupada', { id: eletroduto(a.entradaId), dn });
    if (a.codigo === 'quadro-fluxo-entrada-insuficiente') {
      const entrada = entradas.find((e) => e.id === a.entradaId);
      return t('qfl_aviso_insuficiente', { id: eletroduto(a.entradaId), atual: entrada?.dn ?? 0, dn });
    }
    if (a.codigo === 'quadro-fluxo-sem-entrada') return t('qfl_aviso_sem_entrada', { dn });
    if (a.codigo === 'quadro-fluxo-sem-modulo') return t('qfl_aviso_sem_modulo');
    if (a.codigo === 'quadro-fluxo-sem-caminho') return t('qfl_aviso_sem_caminho');
    return a.mensagem;
  };

  const trocarEntrada = (circuitoId: string, entradaId: string): void => {
    const r = definirEntradaDoCircuitoNoQuadro(editor.store, circuitoId, entradaId);
    if (!r.ok) setErro(r.erro);
    else setErro(null);
  };

  const selecionarCircuito = (circuitoId: string): void => {
    useUi.setState({ circuitoDestaque: circuitoId, moduloDestaque: null });
  };

  // Na montagem, antes da primeira ligação não há o que avisar: é o que falta fazer.
  const porLigar = recolhida && (componente.ligacoesQuadro?.length ?? 0) === 0;
  const semCaminho = resultado.circuitos.filter((f) => f.semCaminho).length;
  return (
    <Secao titulo={t('qfl_titulo')} recolhivel aberta={!recolhida} estadoId={recolhida ? 'quadro.janela.fluxo' : 'quadro.fluxo'}>
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {porLigar ? null : <div className="qp-resumo">{t('qfl_resumo', { n: resultado.circuitos.length, sem: semCaminho, avisos: resultado.avisos.length })}</div>}
      {resultado.circuitos.length === 0 ? (
        <Vazio>{t('qfl_sem_circuitos')}</Vazio>
      ) : (
        <ul className="qfl-lista">
          {resultado.circuitos.map((fluxo) => {
            const circuito = circuitos[fluxo.circuitoId];
            const nome = circuito?.nome ?? fluxo.circuitoNome;
            const manual = circuito?.entradaQuadroId?.trim() ?? '';
            const avisosVisiveis = porLigar ? [] : fluxo.avisos.filter((a) => a.codigo !== 'quadro-fluxo-sem-modulo' || !fluxo.moduloId);
            return (
              <li key={fluxo.circuitoId} className="qfl-item" data-fluxo-circuito={fluxo.circuitoId}>
                <div className="qfl-cab">
                  <span className="qfl-nome">{t('qfl_circuito', { nome })}</span>
                  <Botao variante="small" ligado={destaque === fluxo.circuitoId} onClick={() => selecionarCircuito(fluxo.circuitoId)}>
                    {t('qfl_selecionar_circuito', { nome })}
                  </Botao>
                </div>
                <div className="qfl-meta">
                  {fluxo.moduloId ? t('qfl_modulo', { id: nomeDaPeca(fluxo.moduloId) }) : t('qfl_aviso_sem_modulo')}
                </div>
                <LinhaCampo rotulo={t('qfl_entrada')}>
                  {(idCampo) => (
                    <Lista
                      id={idCampo}
                      value={manual}
                      opcoes={[
                        { valor: '', rotulo: t('qfl_automatica') },
                        ...entradas.map((e) => ({
                          valor: e.id,
                          rotulo: `${eletroduto(e.id)} · ${textoDoLado(e.lado)} · DN ${e.dn} mm${e.conectada ? ' · ●' : ''}`,
                        })),
                      ]}
                      onChange={(v) => trocarEntrada(fluxo.circuitoId, v)}
                    />
                  )}
                </LinhaCampo>
                <div className="qfl-meta" hidden={porLigar}>
                  {fluxo.entradaId
                    ? t('qfl_entrada_escolhida', { id: eletroduto(fluxo.entradaId), lado: textoDoLado(fluxo.entrada?.lado ?? fluxo.ladoDestino), dn: fluxo.entrada?.dn ?? 0 })
                    : t('qfl_aviso_sem_entrada', { dn: fluxo.dnNecessario })}
                  {' · '}
                  {t('qfl_diametro_necessario', { dn: fluxo.dnNecessario })}
                </div>
                {avisosVisiveis.map((a, i) => (
                  <div key={`${a.codigo}-${i}`} className="qfl-aviso">
                    <Aviso nivel={a.severidade === 'erro' ? 'erro' : 'aviso'}>{textoDoAviso(a)}</Aviso>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      <Dica>{t('qfl_entrada')}: {textoDoLado('topo')}/{textoDoLado('base')} · {t('qfl_manual')} / {t('qfl_automatica')}</Dica>
    </Secao>
  );
}
