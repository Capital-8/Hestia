import { useMemo, useState, type ReactElement } from 'react';
import {
  CORES_FIO_QUADRO,
  FUNCOES_FIO_QUADRO,
  SECOES_FIO_QUADRO,
  circuitoDoFioDoQuadro,
  configuracaoFiacaoDoQuadro,
  exportarListaDeLigacoesCsv,
  fiosDoQuadro,
  fiosEmDestaqueDoQuadro,
  normalizarFioQuadro,
  portasDosCircuitosDoQuadro,
  ponteiraEfetivaDoFio,
  validarFiosDoQuadro,
  vistaFrontalDaFiacao,
  type Component,
  type CorFioQuadro,
  type FioQuadro,
  type FuncaoFioQuadro,
  type Project,
  formatQuantity,
  unitsOf,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { destacarNoQuadro } from '../editor/destaqueFiacao.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import { aplicarValorDeParametro } from './componentPropAcoes.ts';
import {
  atualizarConfigFiacaoDoQuadroAcao,
  atualizarFaixaPonteiraDoQuadro,
  atualizarFioDoQuadroAcao,
  definirCorFuncaoFioDoQuadro,
  gerarFiosDasLigacoesDoQuadroAcao,
  removerFioDoQuadroAcao,
  rotearFiosDoQuadroAcao,
} from './quadroFiacaoAcoes.ts';
import { QuadroFiacaoVista } from './QuadroFiacaoVista.tsx';
import { QuadroFiacaoRelatorios } from './QuadroFiacaoRelatorios.tsx';

/*
 * Painel "Fiação" da montagem do quadro (ficha elet-quadro-fiacao): rotear automaticamente (todos ou selecionados),
 * lista de fios com filtro por circuito/função, edição de seção/cor/ponteira/etiqueta, fixar canal/ordem, remover,
 * tabela de cores e ponteiras editável, vista frontal 2D com a mesma rota do 3D, lista de ligações com CSV, materiais
 * e validações. Só kit do painel e textos dos sete idiomas; nenhum estilo solto.
 */

interface Props {
  projeto: Project;
  componente: Component;
  moduloSelecionadoId?: string | null;
}

const CORES_LABEL: Readonly<Record<CorFioQuadro, keyof Dict>> = {
  vermelho: 'qfi_cor_vermelho',
  azul: 'qfi_cor_azul',
  verde: 'qfi_cor_verde',
  amarelo: 'qfi_cor_amarelo',
  verdeAmarelo: 'qfi_cor_verde_amarelo',
  preto: 'qfi_cor_preto',
  branco: 'qfi_cor_branco',
  marrom: 'qfi_cor_marrom',
  cinza: 'qfi_cor_cinza',
};

const FUNCAO_LABEL: Readonly<Record<FuncaoFioQuadro, keyof Dict>> = {
  faseR: 'qfi_funcao_faseR',
  faseS: 'qfi_funcao_faseS',
  faseT: 'qfi_funcao_faseT',
  neutro: 'qfi_funcao_neutro',
  terra: 'qfi_funcao_terra',
  comando: 'qfi_funcao_comando',
  sinal: 'qfi_funcao_sinal',
};

function baixarTexto(nome: string, conteudo: string, tipo: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

export function QuadroFiacaoSecao({ projeto, componente, moduloSelecionadoId = null }: Props): ReactElement {
  const { t, lang } = useT();
  const unidades = unitsOf(projeto, lang);
  const secaoTexto = (s: number): string => String(s).replace('.', unidades.decimalSymbol);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionadoFio, setSelecionadoFio] = useState<string | null>(null);
  const [filtroCircuito, setFiltroCircuito] = useState('');
  const [filtroFuncao, setFiltroFuncao] = useState('');
  const [avisoResumo, setAvisoResumo] = useState<string | null>(null);

  const config = useMemo(() => configuracaoFiacaoDoQuadro(componente), [componente]);
  const fios = useMemo(() => fiosDoQuadro(componente), [componente]);
  const portas = useMemo(() => portasDosCircuitosDoQuadro(projeto, componente), [projeto, componente]);
  const vista = useMemo(() => vistaFrontalDaFiacao(projeto, componente, portas), [projeto, componente, portas]);
  const problemas = useMemo(() => validarFiosDoQuadro(projeto, componente), [projeto, componente]);
  const problemasFiacao = useMemo(
    () => problemas.filter((p) => p.codigo.startsWith('quadro-fio-') || p.codigo === 'quadro-ponte-neutro-terra'),
    [problemas],
  );
  const circuitos = useMemo(() => {
    const ids = new Set<string>();
    for (const f of fios) if (f.circuitoId) ids.add(f.circuitoId);
    return [...ids].sort((a, b) => (projeto.circuitosEletricos?.[a]?.nome ?? a).localeCompare(projeto.circuitosEletricos?.[b]?.nome ?? b));
  }, [fios, projeto.circuitosEletricos]);
  const visiveis = useMemo(() => fios
    .map((f, i) => normalizarFioQuadro(f, i))
    .filter((f) => (filtroCircuito === '' || f.circuitoId === filtroCircuito) && (filtroFuncao === '' || f.funcao === filtroFuncao)), [fios, filtroCircuito, filtroFuncao]);
  // O destaque de sessão (disjuntor, cabo, circuito) vale aqui também, e é o mesmo do 3D.
  const circuitoUi = useUi((s) => s.circuitoDestaque) ?? null;
  const moduloUi = useUi((s) => s.moduloDestaque) ?? null;
  const moduloEscolhido = moduloSelecionadoId ?? (moduloUi?.quadroId === componente.id ? moduloUi.moduloId : null);
  const destaque = useMemo(() => fiosEmDestaqueDoQuadro(projeto, componente, {
    fioId: selecionadoFio,
    moduloId: moduloEscolhido,
    circuitoId: filtroCircuito || circuitoUi,
  }, portas), [projeto, componente, selecionadoFio, moduloEscolhido, filtroCircuito, circuitoUi, portas]);
  // Escolher um condutor na vista destaca o circuito dele (2D e 3D); o mesmo de novo desfaz.
  const escolherFio = (id: string): void => {
    const desfaz = selecionadoFio === id;
    setSelecionadoFio(desfaz ? null : id);
    const circuitoId = desfaz ? undefined : circuitoDoFioDoQuadro(projeto, componente, id, portas);
    if (circuitoId && circuitoId === circuitoUi) return;
    destacarNoQuadro(componente, circuitoId ? { circuitoId } : null);
  };
  const mostrarFiacao = projeto.componentFamilies?.[componente.familyId]?.parametros.some((q) => q.id === 'mostrarFiacao')
    ? componente.values?.mostrarFiacao !== false
    : true;

  const mostrarErro = (msg: string): void => {
    setErro(msg);
    useUi.setState({ status: msg });
  };
  const executar = <T,>(r: { ok: true; valor?: T } | { ok: false; erro?: string; mensagem?: string }): T | null => {
    if (!r.ok) {
      mostrarErro(r.erro ?? r.mensagem ?? t('qx_falhou'));
      return null;
    }
    setErro(null);
    return r.valor ?? null;
  };
  const rotuloCor = (cor: CorFioQuadro): string => t(CORES_LABEL[cor]);
  const rotuloFuncao = (f: FuncaoFioQuadro): string => t(FUNCAO_LABEL[f]);
  const rotuloCircuito = (id: string): string => projeto.circuitosEletricos?.[id]?.nome ?? id;

  const rotear = (selecionados?: string[]): void => {
    const r = executar(rotearFiosDoQuadroAcao(editor.store, componente.id, selecionados));
    if (r) {
      setAvisoResumo(t('qfi_roteado', { rotas: r.rotas, avisos: r.avisos }));
      useUi.setState({ status: t('qfi_roteado', { rotas: r.rotas, avisos: r.avisos }) });
    }
  };
  const gerarDasLigacoes = (): void => {
    const r = executar(gerarFiosDasLigacoesDoQuadroAcao(editor.store, componente.id));
    if (r) rotear();
  };
  const editar = (id: string, patch: Partial<Omit<FioQuadro, 'id'>>): void => {
    executar(atualizarFioDoQuadroAcao(editor.store, componente.id, id, patch));
  };
  const remover = (id: string): void => {
    const r = executar(removerFioDoQuadroAcao(editor.store, componente.id, id));
    if (r && selecionadoFio === id) setSelecionadoFio(null);
  };
  const alternarMostrarFiacao = (v: boolean): void => {
    const r = aplicarValorDeParametro(editor.store, [componente.id], 'mostrarFiacao', v);
    if (!r.ok) mostrarErro(r.erro);
    else setErro(null);
  };

  return (
    <Secao titulo={t('qfi_titulo')} recolhivel aberta estadoId="quadro.fiacao">
      <div className="qp-acoes">
        <Botao variante="primary" onClick={() => rotear()}>{t('qfi_rotear_auto')}</Botao>
        <Botao variante="secondary" disabled={!selecionadoFio} onClick={() => { if (selecionadoFio) rotear([selecionadoFio]); }}>{t('qfi_rotear_selecionados')}</Botao>
        {fios.length === 0 && <Botao variante="secondary" onClick={gerarDasLigacoes}>{t('qfi_gerar_ligacoes')}</Botao>}
      </div>
      <LinhaCampo rotulo={t('qfi_mostrar_fiacao')}>
        {(id) => (
          <Alternar id={id} checked={mostrarFiacao} ariaLabel={t('qfi_mostrar_fiacao')} onChange={alternarMostrarFiacao} />
        )}
      </LinhaCampo>
      {avisoResumo && <div className="qp-resumo">{avisoResumo}</div>}
      <div className="qp-resumo">{t('qfi_resumo', { fios: fios.length, rotas: vista.fios.filter((f) => !f.rota.semRota).length, cruzamentos: vista.cruzamentos.length, canais: vista.canais.filter((c) => c.excede).length })}</div>
      <div className="qp-resumo">{t('qfi_vista')}</div>
      <QuadroFiacaoVista
        vista={vista}
        destaque={destaque}
        onSelecionarFio={escolherFio}
        onSelecionarModulo={(moduloId) => { setSelecionadoFio(null); destacarNoQuadro(componente, { moduloId }); }}
      />
      <div className="qtr-campos">
        <LinhaCampo rotulo={t('qfi_filtro_circuito')}>
          {(id) => (
            <Lista
              id={id}
              value={filtroCircuito}
              opcoes={[
                { valor: '', rotulo: t('qfi_todos') },
                ...circuitos.map((c) => ({ valor: c, rotulo: rotuloCircuito(c) })),
              ]}
              onChange={(v) => setFiltroCircuito(v)}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qfi_filtro_funcao')}>
          {(id) => (
            <Lista
              id={id}
              value={filtroFuncao}
              opcoes={[
                { valor: '', rotulo: t('qfi_todos') },
                ...FUNCOES_FIO_QUADRO.map((f) => ({ valor: f, rotulo: rotuloFuncao(f) })),
              ]}
              onChange={(v) => setFiltroFuncao(v)}
            />
          )}
        </LinhaCampo>
      </div>
      {fios.length === 0 ? (
        <Vazio>{t('qfi_sem_fios')}</Vazio>
      ) : visiveis.length === 0 ? (
        <Vazio>{t('qfi_filtro_vazio')}</Vazio>
      ) : (
        <ul className="qp-lista qtr-lista">
          {visiveis.map((f) => {
            const rota = vista.fios.find((x) => x.fio.id === f.id)?.rota;
            const ponteira = ponteiraEfetivaDoFio(f, config);
            const cor = f.cor ?? config.cores[f.funcao];
            return (
              <li className={`qp-item qtr-item qf-item${selecionadoFio === f.id ? ' sel' : ''}`} key={f.id} data-fio-id={f.id}>
                <div className="qp-item-txt">
                  <span className="qp-item-nome">{t('qfi_fio_linha', { etiqueta: f.etiqueta ?? f.id, funcao: rotuloFuncao(f.funcao), secao: secaoTexto(f.secaoMm2), cor: rotuloCor(cor) })}</span>
                  <span className="qp-item-meta">
                    {t('qfi_fio_pontas', { de: f.de, para: f.para, comprimento: rota ? formatQuantity(unidades, 'length', rota.comprimentoMm / 1000, { decimals: 2 }) : '—', camada: rota?.camada ?? 0 })}
                    {f.circuitoId ? ` · ${rotuloCircuito(f.circuitoId)}` : ''}
                  </span>
                </div>
                <div className="qp-item-acoes">
                  <Botao variante="small" ligado={selecionadoFio === f.id} onClick={() => setSelecionadoFio((atual) => (atual === f.id ? null : f.id))}>{t('qfi_selecionar')}</Botao>
                  <Botao variante="small" onClick={() => remover(f.id)}>{t('qfi_remover')}</Botao>
                </div>
                <div className="qtr-campos">
                  <LinhaCampo rotulo={t('qfi_etiqueta')}>
                    {(id) => <CampoTexto id={id} value={f.etiqueta ?? ''} onCommit={(v) => editar(f.id, { etiqueta: v })} placeholder={f.id} />}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_funcao')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={f.funcao}
                        opcoes={FUNCOES_FIO_QUADRO.map((fn) => ({ valor: fn, rotulo: rotuloFuncao(fn) }))}
                        onChange={(v) => {
                          const fn = (FUNCOES_FIO_QUADRO as readonly string[]).includes(v) ? (v as FuncaoFioQuadro) : f.funcao;
                          editar(f.id, { funcao: fn });
                        }}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_secao')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={String(f.secaoMm2)}
                        opcoes={SECOES_FIO_QUADRO.map((s) => ({ valor: String(s), rotulo: `${secaoTexto(s)} mm²` }))} // units-ok: seção do condutor em mm² (unidade fixa de bitola); separador do projeto
                        onChange={(v) => {
                          const s = Number(v);
                          if (Number.isFinite(s) && s > 0) editar(f.id, { secaoMm2: s });
                        }}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_cor')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={cor}
                        opcoes={CORES_FIO_QUADRO.map((c) => ({ valor: c, rotulo: rotuloCor(c) }))}
                        onChange={(v) => editar(f.id, { cor: (CORES_FIO_QUADRO as readonly string[]).includes(v) ? (v as CorFioQuadro) : cor })}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_ponteira_tipo')}>
                    {(id) => <CampoTexto id={id} value={f.ponteira?.tipo ?? ponteira.tipo} onCommit={(v) => editar(f.id, { ponteira: { ...f.ponteira, tipo: v } })} />}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_ponteira_cor')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={f.ponteira?.cor ?? ponteira.cor}
                        opcoes={CORES_FIO_QUADRO.map((c) => ({ valor: c, rotulo: rotuloCor(c) }))}
                        onChange={(v) => editar(f.id, { ponteira: { ...f.ponteira, cor: (CORES_FIO_QUADRO as readonly string[]).includes(v) ? (v as CorFioQuadro) : ponteira.cor } })}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_ponteira_comprimento')} unidade="mm">
                    {(id) => (
                      <CampoNumero id={id} value={f.ponteira?.comprimentoMm ?? ponteira.comprimentoMm} decimals={0} min={8} max={12} onCommit={(v) => editar(f.id, { ponteira: { ...f.ponteira, comprimentoMm: v } })} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_canal_fixo')}>
                    {(id) => <CampoTexto id={id} value={f.canal ?? ''} onCommit={(v) => editar(f.id, { canal: v })} placeholder={t('qfi_canal_auto')} />}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qfi_ordem_fixa')}>
                    {(id) => (
                      <CampoNumero
                        id={id}
                        value={f.ordem ?? 0}
                        decimals={0}
                        min={0}
                        max={9999}
                        onCommit={(v) => {
                          const patch: Partial<Omit<FioQuadro, 'id'>> = {};
                          if (v > 0) patch.ordem = Math.round(v);
                          else patch.ordem = undefined;
                          editar(f.id, patch);
                        }}
                      />
                    )}
                  </LinhaCampo>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Secao titulo={t('qfi_cores_ponteiras')} recolhivel aberta estadoId="quadro.fiacao.config">
        <div className="qtr-campos">
          {FUNCOES_FIO_QUADRO.map((fn) => (
            <LinhaCampo key={fn} rotulo={rotuloFuncao(fn)}>
              {(id) => (
                <Lista
                  id={id}
                  value={config.cores[fn]}
                  opcoes={CORES_FIO_QUADRO.map((c) => ({ valor: c, rotulo: rotuloCor(c) }))}
                  onChange={(v) => {
                    if ((CORES_FIO_QUADRO as readonly string[]).includes(v)) executar(definirCorFuncaoFioDoQuadro(editor.store, componente.id, fn, v as CorFioQuadro));
                  }}
                />
              )}
            </LinhaCampo>
          ))}
        </div>
        <ul className="qp-lista">
          {config.ponteiras.map((faixa) => (
            <li className="qp-item qf-faixa-ponteira" key={faixa.id} data-faixa-ponteira={faixa.id}>
              <div className="qp-item-txt">
                <span className="qp-item-nome">{`${secaoTexto(faixa.secaoMinMm2)}–${secaoTexto(faixa.secaoMaxMm2)} mm²` /* units-ok: seção em mm² (unidade fixa de bitola); separador do projeto */}</span>
              </div>
              <div className="qtr-campos">
                <LinhaCampo rotulo={t('qfi_ponteira_tipo')}>
                  {(id) => (
                    <CampoTexto id={id} value={faixa.tipo} onCommit={(v) => executar(atualizarFaixaPonteiraDoQuadro(editor.store, componente.id, faixa.id, { tipo: v }))} />
                  )}
                </LinhaCampo>
                <LinhaCampo rotulo={t('qfi_ponteira_cor')}>
                  {(id) => (
                    <Lista
                      id={id}
                      value={faixa.cor}
                      opcoes={CORES_FIO_QUADRO.map((c) => ({ valor: c, rotulo: rotuloCor(c) }))}
                      onChange={(v) => {
                        if ((CORES_FIO_QUADRO as readonly string[]).includes(v)) executar(atualizarFaixaPonteiraDoQuadro(editor.store, componente.id, faixa.id, { cor: v as CorFioQuadro }));
                      }}
                    />
                  )}
                </LinhaCampo>
                <LinhaCampo rotulo={t('qfi_ponteira_comprimento')} unidade="mm">
                  {(id) => (
                    <CampoNumero id={id} value={faixa.comprimentoMm} decimals={0} min={8} max={12} onCommit={(v) => executar(atualizarFaixaPonteiraDoQuadro(editor.store, componente.id, faixa.id, { comprimentoMm: v }))} />
                  )}
                </LinhaCampo>
              </div>
            </li>
          ))}
        </ul>
        <div className="qtr-campos">
          <LinhaCampo rotulo={t('qfi_fator_raio')}>
            {(id) => (
              <CampoNumero id={id} value={config.fatorRaioCurva} decimals={1} min={1} max={12} onCommit={(v) => executar(atualizarConfigFiacaoDoQuadroAcao(editor.store, componente.id, { fatorRaioCurva: v }))} />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qfi_folga')} unidade="mm">
            {(id) => (
              <CampoNumero id={id} value={config.folgaMm} decimals={1} min={0} max={20} onCommit={(v) => executar(atualizarConfigFiacaoDoQuadroAcao(editor.store, componente.id, { folgaMm: v }))} />
            )}
          </LinhaCampo>
        </div>
        <Dica>{t('qfi_config_dica')}</Dica>
      </Secao>

      <QuadroFiacaoRelatorios
        unidades={unidades}
        vista={vista}
        selecionadoFio={selecionadoFio}
        problemas={problemasFiacao}
        erro={erro}
        rotuloFuncao={rotuloFuncao}
        rotuloCor={rotuloCor}
        onExportarCsv={() => baixarTexto('lista-ligacoes-quadro.csv', exportarListaDeLigacoesCsv(projeto, componente, portas), 'text/csv;charset=utf-8')}
      />
    </Secao>
  );
}
