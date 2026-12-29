import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { csvTabelaFerros, elementosEstruturaisComArmadura, formatarNumeroTabelaFerros, tabelaFerrosDoProjeto, type Id, formatQuantity, unitsOf } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { alternarEscopoElemento, escopoInicialTabelaFerros, numerarMarcasAoTabelaFerros } from '../../editor/tabelaFerrosAcoes.ts';
import { colocarTabelaFerrosNaPrancha, type TabelaFerrosPrancha } from '../../editor/tabelaFerrosSheet.ts';
import { Alternar, Aviso, Botao, CampoNumero, Dica, Janela, LinhaCampo, Rodape, Vazio } from '../kit/index.ts';
import { fecharTabelaFerros, useTabelaFerrosUi } from './tabelaFerrosStore.ts';
import './tabelaFerrosPainel.css';

/**
 * Painel "Tabela de ferros" (abre pelo ribbon da aba Estrutura): lista as posições N por elemento/marca, o resumo de
 * aço e a tabela dos pesos, permite escolher os elementos (seleção inicial = seleção do modelo), renumerar (sobrescrita
 * manual em `armaduraPosicoes`), exportar CSV e colocar os quadros na prancha com quebra automática em blocos/folhas.
 * Fechado não assina o projeto nem gera barras; aberto reaproveita o cache por elemento e numera marcas vazias em um
 * único passo de desfazer.
 */
export function TabelaFerrosPainel({ aberto: abertoProp }: { aberto?: boolean }): ReactElement | null {
  const abertoLoja = useTabelaFerrosUi((s) => s.aberto);
  const aberto = abertoProp ?? abertoLoja;
  return aberto ? <TabelaFerrosAberta /> : null;
}

function numero(v: number, casas: number, lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): string {
  return formatarNumeroTabelaFerros(v, casas, lang);
}

function TabelaFerrosAberta(): ReactElement {
  const project = useProject();
  const { t, lang } = useT();
  const [perdaPct, setPerdaPct] = useState(0);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [escopo, setEscopo] = useState<Id[] | null>(() => escopoInicialTabelaFerros(editor.project, useUi.getState().selection));
  const [numeracao, setNumeracao] = useState<{ marcas: string[] } | null>(null);
  const numerouRef = useRef(false);
  const idPerda = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const fechar = (): void => { fecharTabelaFerros(); };

  useEffect(() => {
    if (numerouRef.current) return;
    numerouRef.current = true;
    const assignments = numerarMarcasAoTabelaFerros(editor.store, lang);
    if (assignments.length > 0) setNumeracao({ marcas: assignments.map((a) => a.marca) });
  }, [lang]);

  const elegiveis = useMemo(() => elementosEstruturaisComArmadura(project), [project]);
  const todosIds = useMemo(() => elegiveis.map((e) => e.id), [elegiveis]);
  const tabela = useMemo(
    () => tabelaFerrosDoProjeto(project, { perdaPct, lang, ...(escopo !== null ? { elementoIds: escopo } : {}) }),
    [project, perdaPct, lang, escopo],
  );

  const renumerar = (elementoIds: readonly Id[], chave: string, numeroNovo: number): void => {
    if (!Number.isFinite(numeroNovo) || !Number.isInteger(numeroNovo) || numeroNovo < 1) return;
    const merged: Record<string, number> = {};
    for (const id of elementoIds) {
      const el = editor.project.elements[id];
      const mapa = el && 'armaduraPosicoes' in el ? el.armaduraPosicoes : undefined;
      if (mapa && typeof mapa === 'object') {
        for (const [k, v] of Object.entries(mapa)) if (!(k in merged)) merged[k] = v;
      }
    }
    merged[chave] = numeroNovo;
    editor.store.exec({ type: 'setArmaduraPosicoes', ids: [...elementoIds], posicoes: merged });
  };

  const restaurar = (): void => {
    editor.store.transaction(t('tf_restaurar'), () => {
      for (const id of Object.keys(editor.project.elements)) {
        const el = editor.project.elements[id];
        if (el && 'armaduraPosicoes' in el && el.armaduraPosicoes !== undefined) {
          editor.store.exec({ type: 'setArmaduraPosicoes', ids: [id], posicoes: null });
        }
      }
    });
    setMensagem(null);
  };

  const desfazerNumeracao = (): void => {
    editor.undo();
    setNumeracao(null);
  };

  const exportar = (): void => {
    const nome = `${(project.name || 'projeto').replace(/[^\w-]+/g, '_')}-tabela-de-ferros.csv`;
    void entregarArquivo({
      nome,
      conteudo: csvTabelaFerros(project, { lang, perdaPct, ...(escopo !== null ? { elementoIds: escopo } : {}) }),
    }).then((r) => {
      setMensagem(r === 'falhou' ? t('tf_exportar_falhou') : null);
    });
  };

  const colocar = (tabelaQuadro: TabelaFerrosPrancha = 'ferros'): void => {
    try {
      const st = useUi.getState();
      const sheetAtual = st.view === 'sheet' ? st.sheetId : null;
      const r = colocarTabelaFerrosNaPrancha(editor.store, sheetAtual, {
        tabela: tabelaQuadro,
        perdaPct,
        ...(escopo !== null ? { elementoIds: escopo } : {}),
      });
      if (r.criouPrancha) activateView({ kind: 'sheet', sheetId: r.sheetId });
      useUi.setState({ status: { key: r.criouPrancha ? 'tf_sem_prancha' : 'tf_na_prancha' } });
      fechar();
    } catch (e) {
      setMensagem(e instanceof Error ? e.message : String(e));
    }
  };

  const temLinhas = tabela.linhas.length > 0;
  const pesoRotulo = perdaPct > 0
    ? `${t('tf_col_peso')} +${numero(perdaPct, 2, lang)}%`
    : t('tf_col_peso');
  return (
    <Janela
      id="tabela-ferros"
      titulo={t('tf_titulo')}
      sub={t('tf_sub')}
      tamanho="XG"
      onFechar={fechar}
      rodape={
        <Rodape
          esquerda={<Botao disabled={!temLinhas} onClick={restaurar}>{t('tf_restaurar')}</Botao>}
          extras={
            <>
              <Botao disabled={!temLinhas} onClick={exportar}>{t('tf_exportar')}</Botao>
              <Botao variante="primary" disabled={!temLinhas} onClick={() => colocar('ferros')}>{t('tf_colocar')}</Botao>
            </>
          }
          onFechar={fechar}
        />
      }
    >
      <Dica>{t('tf_sub')}</Dica>
      <div className="tf-topo">
        <LinhaCampo rotulo={t('tf_perda')} dica={t('tf_perda_dica')} id={`tf-perda-${idPerda}`}>
          {(id) => (
            <CampoNumero
              id={id}
              value={perdaPct}
              decimals={2}
              suffix="%"
              min={0}
              max={100}
              width={96}
              onCommit={(v) => setPerdaPct(Math.max(0, Number.isFinite(v) ? v : 0))}
            />
          )}
        </LinhaCampo>
        <Dica>{t('tf_renumerar_dica')}</Dica>
      </div>
      {numeracao ? (
        <Aviso nivel="info">
          <div className="tf-aviso-numeracao">
            <span>{t('tf_numeracao_aviso', { marcas: numeracao.marcas.join(', ') })}</span>
            <Botao variante="small" onClick={desfazerNumeracao}>{t('tf_desfazer')}</Botao>
          </div>
        </Aviso>
      ) : null}
      {elegiveis.length > 1 ? (
        <div className="tf-escopo">
          <div className="tf-escopo-cab">
            <span className="tf-subtitulo">{t('tf_elementos')}</span>
            <Dica>{t('tf_escopo_dica')}</Dica>
          </div>
          <div className="tf-escopo-lista">
            {elegiveis.map((el) => {
              const marca = typeof el.marca === 'string' && el.marca.trim() !== '' ? el.marca.trim() : (('mark' in el && typeof el.mark === 'string' && el.mark.trim() !== '') ? el.mark.trim() : el.id);
              const ativo = escopo === null || escopo.includes(el.id);
              return (
                <Alternar
                  key={el.id}
                  checked={ativo}
                  onChange={() => setEscopo((atual) => alternarEscopoElemento(atual, todosIds, el.id))}
                >
                  {marca}
                </Alternar>
              );
            })}
          </div>
        </div>
      ) : null}
      {mensagem ? <div className="tf-msg" role="alert">{mensagem}</div> : null}
      {!temLinhas ? (
        <Vazio>{t('tf_vazio')}</Vazio>
      ) : (
        <div className="tf-rolagem">
          <table className="tf-tabela" data-tabela-ferros="1">
            <thead>
              <tr>
                <th scope="col">{t('tf_col_pos')}</th>
                <th scope="col" className="num">{t('tf_col_bitola')}</th>
                <th scope="col">{t('tf_col_aco')}</th>
                <th scope="col" className="num">{t('tf_col_qtd')}</th>
                <th scope="col" className="num">{t('tf_col_unit')}</th>
                <th scope="col" className="num">{t('tf_col_total')}</th>
                <th scope="col" className="num">{t('tf_col_peso')}</th>
              </tr>
            </thead>
            <tbody>
              {tabela.grupos.map((g) => {
                const qtd = g.posicoes.reduce((s, p) => s + p.quantidadeTotal, 0);
                const compTotal = g.posicoes.reduce((s, p) => s + p.comprimentoTotalM, 0);
                const pesoTotal = g.posicoes.reduce((s, p) => s + p.pesoTotalKg, 0);
                return (
                  <Fragment key={`${g.kind}:${g.marca}:${g.nivel ?? ''}:${g.elementoIds[0] ?? ''}`}>
                    <tr className="tf-grupo">
                      <th colSpan={7} scope="colgroup">
                        {g.rotulo ?? g.marca}
                        {g.pecas > 1 ? ` × ${g.pecas} ${t('tf_col_pecas')}` : ''}
                      </th>
                    </tr>
                    {g.posicoes.map((p) => (
                      <tr key={p.chave} title={p.chamada}>
                        <td className="tf-pos">
                          <CampoNumero
                            value={p.numero}
                            decimals={0}
                            min={1}
                            max={9999}
                            width={64}
                            title={`${t('tf_col_pos')} ${p.posicao}`}
                            onCommit={(v) => renumerar(g.elementoIds, p.chave, Math.round(v))}
                          />
                          <span className={p.manual ? 'tf-selo tf-selo-manual' : 'tf-selo'}>{p.posicao}</span>
                        </td>
                        <td className="num">{numero(p.bitolaMm, 1, lang)}</td>
                        <td>{p.material}</td>
                        <td className="num">{p.quantidade}</td>
                        <td className="num">{p.variaveis ? 'VAR' : p.comprimentoUnitarioCm}</td>
                        <td className="num">{numero(p.comprimentoTotalM, 3, lang)}</td>
                        <td className="num">{numero(p.pesoTotalKg, 3, lang)}</td>
                      </tr>
                    ))}
                    <tr className="tf-total tf-total-grupo">
                      <td>{t('tf_total')} {g.rotulo ?? g.marca}</td>
                      <td />
                      <td />
                      <td className="num">{qtd}</td>
                      <td />
                      <td className="num">{numero(compTotal, 3, lang)}</td>
                      <td className="num">{numero(pesoTotal, 3, lang)}</td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <h3 className="tf-subtitulo">{t('tf_resumo')}</h3>
          <table className="tf-tabela tf-resumo">
            <thead>
              <tr>
                <th scope="col" className="num">{t('tf_col_bitola')}</th>
                <th scope="col" className="num">{t('tf_col_total')}</th>
                <th scope="col" className="num">{t('tf_col_peso')}</th>
              </tr>
            </thead>
            <tbody>
              {tabela.resumo.porBitola.map((b) => (
                <tr key={b.bitolaMm}>
                  <td className="num">{numero(b.bitolaMm, 1, lang)}</td>
                  <td className="num">{numero(b.comprimentoTotalM, 3, lang)}</td>
                  <td className="num">{numero(b.pesoKg, 3, lang)}</td>
                </tr>
              ))}
              <tr className="tf-total">
                <td>{t('tf_total')}</td>
                <td className="num">{numero(tabela.resumo.total.comprimentoTotalM, 3, lang)}</td>
                <td className="num">{numero(tabela.resumo.total.pesoKg, 3, lang)}</td>
              </tr>
            </tbody>
          </table>
          <div className="tf-pesos-cab">
            <h3 className="tf-subtitulo">{t('tf_tabela_pesos')}</h3>
            <Botao variante="small" disabled={!temLinhas} onClick={() => colocar('tabelaPesos')}>{t('tf_colocar_pesos')}</Botao>
          </div>
          <table className="tf-tabela tf-pesos" data-tabela-pesos="1">
            <thead>
              <tr>
                <th scope="col" className="num">{t('tf_col_bitola')}</th>
                <th scope="col" className="num">{t('tf_col_total')}</th>
                <th scope="col" className="num">{pesoRotulo}</th>
              </tr>
            </thead>
            <tbody>
              {tabela.resumo.porBitola.map((b) => (
                <tr key={b.bitolaMm}>
                  <td className="num">{numero(b.bitolaMm, 1, lang)}</td>
                  <td className="num">{numero(b.comprimentoTotalM, 3, lang)}</td>
                  <td className="num">{numero(b.pesoKg, 3, lang)}</td>
                </tr>
              ))}
              <tr className="tf-total">
                <td>{t('tf_total')}</td>
                <td className="num">{numero(tabela.resumo.total.comprimentoTotalM, 3, lang)}</td>
                <td className="num">{numero(tabela.resumo.total.pesoKg, 3, lang)}</td>
              </tr>
            </tbody>
          </table>
          <div className="tf-rodape-info">
            <span>{t('tf_volume')}: {formatQuantity(unitsOf(project, lang), 'volume', tabela.volumeConcretoM3, { decimals: 3 })}</span>
            <span>{t('tf_forma')}: {formatQuantity(unitsOf(project, lang), 'area', tabela.areaFormaM2, { decimals: 2 })}</span>
          </div>
        </div>
      )}
    </Janela>
  );
}
