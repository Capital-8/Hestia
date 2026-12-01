import { Fragment, useState, type CSSProperties, type ReactElement } from 'react';
import {
  disciplinasDoProjeto,
  isBuiltinDiscipline,
  perfilDaDisciplina,
  tDoModelo,
  type ChaveModelo,
  type Discipline,
  type Tone,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { pedirConfirmacao } from '../../editor/confirmacaoPrompt.ts';
import {
  apresentacaoDoEstado,
  copiarPerfilDe,
  criarDisciplina,
  definirApresentacaoDaCategoria,
  definirApresentacaoDaDisciplina,
  definirOpacidadeDasReferencias,
  definirOrigemDaCategoria,
  excluirDisciplina,
  linhasDaMatriz,
  linhasSimples,
  renomearDisciplina,
  restaurarPerfil,
  type DisciplineEdit,
  type LinhaDaMatriz,
} from '../../editor/disciplineConfig.ts';
import { rotuloDaDisciplina } from '../../editor/planViewActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT, type Lang } from '../../editor/i18n.ts';
import { categoryLabel } from '../graphicsLabels.ts';
import { Abas, Aviso, Botao, CampoNumero, Dica, Lista, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/** Cor inicial do seletor (dado editável, não cor de tema). */
const COR_PADRAO = '#' + '808080';
/** Cor vinda dos dados da disciplina. */
const corDeFundo = (cor: string): CSSProperties => ({ background: cor });

/** Ordem dos tons na lista (do normal ao oculto, como na tabela do ADR 0060 §4.2). */
const TONE_ORDER: readonly Tone[] = ['normal', 'halftone', 'hidden'];
const toneLabel = (lang: Lang, tone: Tone): string => tDoModelo(lang, `md_tone_${tone}` as ChaveModelo);

/** Rótulo do estado no modo simples: Normal / Referência / Oculto (o plano de UX usa “Referência” para o meio-tom). */
const stateKey = (tone: Tone): 'dsc_state_normal' | 'dsc_state_reference' | 'dsc_state_hidden' =>
  tone === 'normal' ? 'dsc_state_normal' : tone === 'hidden' ? 'dsc_state_hidden' : 'dsc_state_reference';

/** Linhas já agrupadas pela origem efetiva, na ordem em que `linhasDaMatriz` as devolve. */
function gruposDeLinhas(linhas: LinhaDaMatriz[]): Array<{ origem: LinhaDaMatriz['origem']; linhas: LinhaDaMatriz[] }> {
  const grupos = new Map<LinhaDaMatriz['origem'], LinhaDaMatriz[]>();
  for (const linha of linhas) {
    const lista = grupos.get(linha.origem);
    if (lista) lista.push(linha);
    else grupos.set(linha.origem, [linha]);
  }
  return [...grupos.entries()].map(([origem, lista]) => ({ origem, linhas: lista }));
}

/** Converte a apresentação escolhida no seletor de tom, preservando clareamento/opacidade só quando continua referência. */
function apresentacaoDoTom(linha: LinhaDaMatriz, tone: Tone): { tone: Tone; clareamento: number; opacidade: number } {
  if (tone === 'halftone') {
    return linha.apresentacao.tone === 'halftone'
      ? { tone, clareamento: linha.apresentacao.clareamento ?? 0.5, opacidade: linha.apresentacao.opacidade ?? 1 }
      : { tone, clareamento: 0.5, opacidade: 1 };
  }
  return { tone, clareamento: 0, opacidade: 1 };
}

/**
 * Configurador de disciplinas (decisão 0060, adendo 3; plano de UX de 2026-11-23): à esquerda, as disciplinas do
 * projeto (as cinco embutidas e as criadas). À direita, duas abas: **Simples** (disciplina × disciplina, com o slider
 * global das referências) e **Avançado** (matriz por categoria, com clareamento e opacidade). Cada alteração grava um
 * comando (um passo de desfazer) e a recusa aparece em `role="alert"`. É um diálogo do PROJETO, não da vista.
 */
export function DisciplineConfigDialog(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const arg = useUi((s) => s.dialogArg);
  const disciplinas = disciplinasDoProjeto(p);
  const [selecionadaId, setSelecionadaId] = useState<Discipline>((arg as Discipline | null) ?? 'arquitetura');
  const selecionada = disciplinas.find((d) => d.id === selecionadaId) ?? disciplinas[0]!;
  const builtin = isBuiltinDiscipline(selecionada.id);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<'simples' | 'avancado'>('simples');
  const [opacidadeManual, setOpacidadeManual] = useState<number | null>(null);
  const [modo, setModo] = useState<'novo' | 'editar' | null>(null);
  const [nome, setNome] = useState('');
  const [cor, setCor] = useState(COR_PADRAO);
  const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const linhas = linhasDaMatriz(p, selecionada.id);
  const grupos = gruposDeLinhas(linhas);
  const simples = linhasSimples(p, selecionada.id);
  const perfilVazio = Object.keys(perfilDaDisciplina(p, selecionada.id)).length === 0;
  const outras = disciplinas.filter((d) => d.id !== selecionada.id);
  // Opacidade mostrada no slider: a média atual das referências (50% quando não há nenhuma ou antes de mexer).
  const referencias = linhas.filter((l) => l.apresentacao.tone === 'halftone');
  const opacidadeAtual = referencias.length === 0
    ? 50
    : Math.round((referencias.reduce((acc, l) => acc + (l.apresentacao.opacidade ?? 1), 0) / referencias.length) * 100);
  const opacidade = opacidadeManual ?? opacidadeAtual;

  const run = (acao: () => DisciplineEdit): void => {
    const r = acao();
    setErro(r.error);
  };

  const abrirNovo = (): void => {
    setErro(null);
    setModo('novo');
    setNome('');
    setCor(COR_PADRAO);
  };

  const abrirEditar = (): void => {
    setErro(null);
    setModo('editar');
    setNome(selecionada.name);
    setCor(selecionada.color ?? COR_PADRAO);
  };

  const salvar = (): void => {
    const r = modo === 'novo' ? criarDisciplina(editor.store, nome, cor) : renomearDisciplina(editor.store, selecionada.id, nome, cor);
    if (r.error) {
      setErro(r.error);
      return;
    }
    setErro(null);
    setModo(null);
  };

  const excluir = (): void => {
    const id = selecionada.id;
    void pedirConfirmacao(t('dsc_confirm_delete', { name: selecionada.name })).then((ok) => {
      const r = ok ? excluirDisciplina(editor.store, id) : null;
      // A confirmação troca o diálogo aberto; o configurador volta com a mesma disciplina (ou Arquitetura, se excluiu).
      const proxima = r === null || r.error ? id : 'arquitetura';
      useUi.setState({ dialog: 'disciplineConfig', dialogArg: proxima });
    });
  };

  const definirNaCategoria = (categoria: LinhaDaMatriz['categoria'], apresentacao: LinhaDaMatriz['apresentacao']): void =>
    run(() => definirApresentacaoDaCategoria(editor.store, selecionada.id, categoria, apresentacao));

  const mudarEstadoDaDisciplina = (linha: (typeof simples)[number], tone: Tone): void =>
    run(() => definirApresentacaoDaDisciplina(editor.store, linha.disciplina, apresentacaoDoEstado(selecionada.id, linha.disciplina, tone), selecionada.id));

  return (
    <Dialog
      title={t('dsc_title')}
      onClose={fechar}
      size="wide"
      trapFocus
      footer={<Rodape onFechar={fechar} />}
    >
      <div className="dlg-split">
        <section className="dlg-side" aria-label={t('dsc_title')}>
          <ul className="dlg-list dlg-dlist">
            {disciplinas.map((d) => {
              const ativa = d.id === selecionada.id;
              return (
                <li key={d.id}>
                  <Botao
                    variante={ativa ? 'primary' : 'small'}
                    ligado={ativa}
                    onClick={() => {
                      setErro(null);
                      setModo(null);
                      setOpacidadeManual(null);
                      setSelecionadaId(d.id);
                    }}
                  >
                    {d.color && <span aria-hidden="true" className="dlg-swatch" style={corDeFundo(d.color)} />}
                    {rotuloDaDisciplina(p, lang, d.id)}
                  </Botao>
                </li>
              );
            })}
          </ul>
          <Botao variante="small" onClick={abrirNovo}>{t('dsc_new')}</Botao>
          <Botao variante="small" disabled={builtin} onClick={abrirEditar}>{t('dsc_rename')}</Botao>
          <Botao variante="small" disabled={builtin} onClick={excluir}>{t('dsc_delete')}</Botao>
          {builtin && <Dica>{t('dsc_readonly_builtin')}</Dica>}
          {modo && (
            <div className="dlg-card-inline">
              <label className="lbl" htmlFor="dsc-nome">{t('dsc_name')}</label>
              <input
                id="dsc-nome"
                className="input"
                value={nome}
                autoFocus
                onChange={(e) => { setNome(e.target.value); setErro(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }}
              />
              <label className="lbl" htmlFor="dsc-cor">{t('dsc_color')}</label>
              <input id="dsc-cor" type="color" value={cor} aria-label={t('dsc_color')} onChange={(e) => setCor(e.target.value)} />
              <div className="dlg-row-nowrap">
                <Botao variante="primary" onClick={salvar}>{t('kit_ok')}</Botao>
                <Botao variante="small" onClick={() => { setModo(null); setErro(null); }}>{t('kit_cancelar')}</Botao>
              </div>
            </div>
          )}
        </section>
        <section className="dlg-main">
          <div className="dlg-row dlg-mb-sm">
            <strong className="dlg-grow">{rotuloDaDisciplina(p, lang, selecionada.id)}</strong>
            <Botao variante="small" disabled={perfilVazio} onClick={() => run(() => restaurarPerfil(editor.store, selecionada.id))}>
              {t('dsc_restore')}
            </Botao>
          </div>
          <Abas
            ariaLabel={t('dsc_title')}
            abas={[
              { id: 'simples', rotulo: t('dsc_tab_simple') },
              { id: 'avancado', rotulo: t('dsc_tab_advanced') },
            ]}
            ativa={aba}
            onChange={(id) => { setErro(null); setAba(id as 'simples' | 'avancado'); }}
          >
          {aba === 'simples' ? (
            <>
              <table className="layers" aria-label={t('dsc_simple_table')}>
                <thead>
                  <tr>
                    <th>{t('dlt_ton_col_discipline')}</th>
                    {TONE_ORDER.map((tone) => <th key={tone}>{t(stateKey(tone))}</th>)}
                    <th>{t('dsc_ref_opacity_short')}</th>
                  </tr>
                </thead>
                <tbody>
                  {simples.map((linha) => (
                    <tr key={linha.disciplina} data-discipline={linha.disciplina}>
                      <td>{rotuloDaDisciplina(p, lang, linha.disciplina)}</td>
                      {TONE_ORDER.map((tone) => (
                        <td key={tone}>
                          <input
                            type="radio"
                            name={`dsc-estado-${linha.disciplina}`}
                            checked={linha.estado === tone}
                            aria-label={`${t(stateKey(tone))}: ${rotuloDaDisciplina(p, lang, linha.disciplina)}`}
                            onChange={() => mudarEstadoDaDisciplina(linha, tone)}
                          />
                        </td>
                      ))}
                      <td>{Math.round(linha.opacidade * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="dlg-row dlg-mt">
                <label className="lbl dlg-nowrap" htmlFor="dsc-ref-opacidade">{t('dsc_ref_opacity')}</label>
                <input
                  id="dsc-ref-opacidade"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={opacidade}
                  className="dlg-grow"
                  aria-label={t('dsc_ref_opacity')}
                  // Slider: o valor local acompanha o arraste; o comando só sai ao soltar (um passo de desfazer por arraste).
                  onChange={(e) => setOpacidadeManual(Number(e.target.value))}
                  onPointerUp={(e) => run(() => definirOpacidadeDasReferencias(editor.store, selecionada.id, Number((e.target as HTMLInputElement).value) / 100))}
                  onKeyUp={(e) => run(() => definirOpacidadeDasReferencias(editor.store, selecionada.id, Number((e.target as HTMLInputElement).value) / 100))}
                  onBlur={(e) => run(() => definirOpacidadeDasReferencias(editor.store, selecionada.id, Number(e.target.value) / 100))}
                />
                <span>{opacidade}%</span>
              </div>
              <div className="dlg-row dlg-mt">
                <label className="lbl" htmlFor="dsc-copiar-de">{t('dsc_copy_from')}</label>
                <Lista
                  id="dsc-copiar-de"
                  value=""
                  onChange={(v) => {
                    if (v) run(() => copiarPerfilDe(editor.store, selecionada.id, v as Discipline));
                  }}
                  opcoes={[
                    { valor: '', rotulo: t('dsc_copy_from') },
                    ...outras.map((d) => ({ valor: d.id, rotulo: rotuloDaDisciplina(p, lang, d.id) })),
                  ]}
                />
              </div>
              <Dica>{t('dsc_simple_help')}</Dica>
            </>
          ) : (
            <>
              <table className="layers" aria-label={t('dsc_advanced_table')}>
                <thead>
                  <tr>
                    <th>{t('dlt_col_category')}</th>
                    <th>{t('dlt_ton_col_tone')}</th>
                    <th>{t('dsc_lighten')}</th>
                    <th>{t('dsc_opacity')}</th>
                    <th>{t('dsc_origin')}</th>
                  </tr>
                </thead>
                <tbody>
                  {grupos.map((grupo) => (
                    <Fragment key={grupo.origem}>
                      <tr className="cat-group" data-origin={grupo.origem}>
                        <th colSpan={5} scope="colgroup" className="dlg-th-group">
                          {rotuloDaDisciplina(p, lang, grupo.origem)}
                        </th>
                      </tr>
                      {grupo.linhas.map((linha) => {
                        const override = p.categoryDiscipline?.[linha.categoria];
                        const origem = override && disciplinas.some((d) => d.id === override) ? override : '';
                        const referencia = linha.apresentacao.tone === 'halftone';
                        return (
                          <tr key={linha.categoria} data-category={linha.categoria}>
                            <td>{categoryLabel(linha.categoria, lang)}</td>
                            <td>
                              <Lista
                                ariaLabel={`${t('dlt_ton_col_tone')}: ${categoryLabel(linha.categoria, lang)}`}
                                value={linha.apresentacao.tone}
                                disabled={linha.origem === 'geral'}
                                onChange={(v) => definirNaCategoria(linha.categoria, apresentacaoDoTom(linha, v as Tone))}
                                opcoes={TONE_ORDER.map((tone) => ({ valor: tone, rotulo: toneLabel(lang, tone) }))}
                              />
                            </td>
                            <td>
                              {referencia ? (
                                <CampoNumero
                                  id={`dsc-clarear-${linha.categoria}`}
                                  value={Math.round((linha.apresentacao.clareamento ?? 0) * 100)}
                                  min={0}
                                  max={100}
                                  decimals={0}
                                  suffix="%"
                                  width={72}
                                  onCommit={(v) => definirNaCategoria(linha.categoria, { ...linha.apresentacao, clareamento: v / 100 })}
                                />
                              ) : '—'}
                            </td>
                            <td>
                              {referencia ? (
                                <CampoNumero
                                  id={`dsc-opacidade-${linha.categoria}`}
                                  value={Math.round((linha.apresentacao.opacidade ?? 1) * 100)}
                                  min={0}
                                  max={100}
                                  decimals={0}
                                  suffix="%"
                                  width={72}
                                  onCommit={(v) => definirNaCategoria(linha.categoria, { ...linha.apresentacao, opacidade: v / 100 })}
                                />
                              ) : '—'}
                            </td>
                            <td>
                              <Lista
                                ariaLabel={`${t('dsc_origin')}: ${categoryLabel(linha.categoria, lang)}`}
                                value={origem}
                                onChange={(v) => run(() => definirOrigemDaCategoria(editor.store, linha.categoria, v === '' ? undefined : v))}
                                opcoes={[
                                  { valor: '', rotulo: t('dlt_ton_default') },
                                  ...disciplinas.map((d) => ({ valor: d.id, rotulo: rotuloDaDisciplina(p, lang, d.id) })),
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              <Dica>{t('dsc_advanced_help')}</Dica>
            </>
          )}
          </Abas>
          {erro && <Aviso nivel="erro">{erro}</Aviso>}
        </section>
      </div>
    </Dialog>
  );
}
