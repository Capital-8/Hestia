import { Fragment, useId, useMemo, useState, type ReactElement } from 'react';
import { csvTabelaFerros, tabelaFerrosDoProjeto, type Id } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { colocarTabelaFerrosNaPrancha } from '../../editor/tabelaFerrosSheet.ts';
import { Botao, CampoNumero, Dica, Janela, LinhaCampo, Rodape, Vazio } from '../kit/index.ts';
import { fecharTabelaFerros, useTabelaFerrosUi } from './tabelaFerrosStore.ts';
import './tabelaFerrosPainel.css';

/**
 * Painel "Tabela de ferros" (abre pelo ribbon da aba Estrutura): lista as posições N por elemento/marca, o resumo de
 * aço e permite renumerar (sobrescrita manual em `armaduraPosicoes`), exportar CSV e colocar a tabela na prancha.
 * Fechado não assina o projeto nem gera barras; aberto reaproveita o cache por elemento.
 */
export function TabelaFerrosPainel({ aberto: abertoProp }: { aberto?: boolean }): ReactElement | null {
  const abertoLoja = useTabelaFerrosUi((s) => s.aberto);
  const aberto = abertoProp ?? abertoLoja;
  return aberto ? <TabelaFerrosAberta /> : null;
}

function numero(v: number, casas: number, lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): string {
  const texto = (Math.round(v * 10 ** casas) / 10 ** casas).toFixed(casas);
  return lang === 'en' ? texto : texto.replace('.', ',');
}

function TabelaFerrosAberta(): ReactElement {
  const project = useProject();
  const { t, lang } = useT();
  const [perdaPct, setPerdaPct] = useState(0);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const idPerda = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tabela = useMemo(() => tabelaFerrosDoProjeto(project, { perdaPct }), [project, perdaPct]);
  const fechar = (): void => { fecharTabelaFerros(); };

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

  const exportar = (): void => {
    const nome = `${(project.name || 'projeto').replace(/[^\w-]+/g, '_')}-tabela-de-ferros.csv`;
    void entregarArquivo({ nome, conteudo: csvTabelaFerros(project, { lang, perdaPct }) }).then((r) => {
      setMensagem(r === 'falhou' ? t('tf_exportar_falhou') : null);
    });
  };

  const colocar = (): void => {
    try {
      const st = useUi.getState();
      const sheetAtual = st.view === 'sheet' ? st.sheetId : null;
      const r = colocarTabelaFerrosNaPrancha(editor.store, sheetAtual);
      if (r.criouPrancha) activateView({ kind: 'sheet', sheetId: r.sheetId });
      useUi.setState({ status: { key: r.criouPrancha ? 'tf_sem_prancha' : 'tf_na_prancha' } });
      fechar();
    } catch (e) {
      setMensagem(e instanceof Error ? e.message : String(e));
    }
  };

  const temLinhas = tabela.linhas.length > 0;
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
              <Botao variante="primary" disabled={!temLinhas} onClick={colocar}>{t('tf_colocar')}</Botao>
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
      {mensagem ? <div className="tf-msg" role="alert">{mensagem}</div> : null}
      {!temLinhas ? (
        <Vazio>{t('tf_vazio')}</Vazio>
      ) : (
        <div className="tf-rolagem">
          <table className="tf-tabela" data-tabela-ferros="1">
            <thead>
              <tr>
                <th scope="col">{t('tf_col_pos')}</th>
                <th scope="col">{t('tf_col_bitola')}</th>
                <th scope="col">{t('tf_col_aco')}</th>
                <th scope="col">{t('tf_col_qtd')}</th>
                <th scope="col">{t('tf_col_unit')}</th>
                <th scope="col">{t('tf_col_total')}</th>
                <th scope="col">{t('tf_col_peso')}</th>
              </tr>
            </thead>
            <tbody>
              {tabela.grupos.map((g) => (
                <Fragment key={`${g.kind}:${g.marca}`}>
                  <tr className="tf-grupo">
                    <th colSpan={7} scope="colgroup">
                      {g.marca}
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
                      <td className="num">{p.comprimentoUnitarioCm}</td>
                      <td className="num">{numero(p.comprimentoTotalM, 3, lang)}</td>
                      <td className="num">{numero(p.pesoTotalKg, 3, lang)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
          <h3 className="tf-subtitulo">{t('tf_resumo')}</h3>
          <table className="tf-tabela tf-resumo">
            <thead>
              <tr>
                <th scope="col">{t('tf_col_bitola')}</th>
                <th scope="col">{t('tf_col_total')}</th>
                <th scope="col">{t('tf_col_peso')}</th>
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
            <span>{t('tf_volume')}: {numero(tabela.volumeConcretoM3, 3, lang)} m³</span>
            <span>{t('tf_forma')}: {numero(tabela.areaFormaM2, 2, lang)} m²</span>
          </div>
        </div>
      )}
    </Janela>
  );
}
