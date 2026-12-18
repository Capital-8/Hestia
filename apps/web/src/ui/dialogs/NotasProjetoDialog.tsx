import { useMemo, useState, type ReactElement } from 'react';
import { CAMPOS_ESPECIFICACAO, equipamentosUsadosNoProjeto, especificacaoDoEquipamento, notasGeraisPreventivo, rotuloCampoEspecificacao, rotuloEquipamentoPreventivo } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Rodape, Secao, Vazio } from '../kit/index.ts';
import { numeroMep } from '../orcamentoMep.ts';
import { Dialog } from './Dialog.tsx';
import { NotasArquivoBarra } from './NotasArquivoBarra.tsx';
import {
  adicionarNotaGeralPreventivo, alterarNotaGeralPreventivo, editarEspecificacaoPreventivo, removerNotaGeralPreventivo, restaurarNotasGeraisPreventivo,
} from './preventivoEspecificacoesEdicao.ts';
import {
  agruparNotas, dataDeHoje, desmarcarConferida, editarNota, FILTRO_NOTAS_VAZIO, linhasDeNotas, marcarConferida, resumoDasNotas, restaurarTodas, validarValorNota, voltarAoPadrao,
  type FiltroNotas, type LinhaNota,
} from './notasProjetoEdicao.ts';
import './notasProjeto.css';

/** Pergunta em aberto dentro da própria janela (a janela de confirmação do app fecharia esta). */
interface Pendente {
  texto: string;
  confirmar: () => void;
}

/** Casas decimais do campo pela unidade da nota: só a declividade tem fração. */
const casasDa = (l: LinhaNota): number => (l.unidade === '%' ? 2 : 0);

const numeroDaNota = (l: LinhaNota, v: number): string => numeroMep(v, casasDa(l));

/**
 * Tela "Notas de projeto" (ficha M71): todos os valores padrão que as ferramentas usam (alturas, DN, declividades, barras, circuitos,
 * incêndio), cada um editável e com a marca "conferir" até alguém registrar quem conferiu. Valores típicos de mercado: o aviso no topo é fixo.
 */
export function NotasProjetoDialog(): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const [filtro, setFiltro] = useState<FiltroNotas>(FILTRO_NOTAS_VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const [conferindo, setConferindo] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const close = (): void => useUi.setState({ dialog: null });

  const linhas = useMemo(() => linhasDeNotas(project, filtro), [project, filtro]);
  const grupos = useMemo(() => agruparNotas(linhas), [linhas]);
  const resumo = useMemo(() => resumoDasNotas(project), [project]);
  const equipamentos = useMemo(() => equipamentosUsadosNoProjeto(project), [project]);
  const notasGerais = useMemo(() => notasGeraisPreventivo(project, lang), [project, lang]);
  const tentarPreventivo = (fn: () => void): void => {
    try { fn(); setErro(null); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
  };

  const editar = (l: LinhaNota, entrada: number): void => {
    const v = validarValorNota(entrada, l.padrao);
    if (!v.ok) {
      setErro(t('m71_erro_valor'));
      return;
    }
    setErro(null);
    const aplicar = (): void => {
      editarNota(editor.store, l.chave, v.valor);
      setPendente(null);
    };
    if (v.confirmar) setPendente({ texto: t('m71_confirma_grande', { valor: numeroDaNota(l, v.valor), padrao: numeroDaNota(l, l.padrao) }), confirmar: aplicar });
    else aplicar();
  };

  const conferir = (l: LinhaNota, ligado: boolean): void => {
    if (!ligado) {
      desmarcarConferida(editor.store, l.chave);
      return;
    }
    setConferindo(l.chave);
    setNome('');
  };

  const gravarConferencia = (chave: string): void => {
    if (nome.trim() === '') {
      setErro(t('m71_erro_nome'));
      return;
    }
    setErro(null);
    marcarConferida(editor.store, chave, nome, dataDeHoje());
    setConferindo(null);
  };

  return (
    <Dialog
      id="notas-projeto"
      title={t('m71_titulo')}
      sub={t('m71_sub')}
      size="XG"
      onClose={close}
      footer={
        <Rodape
          esquerda={
            <Botao
              disabled={resumo.alteradas === 0 && resumo.conferidas === 0}
              onClick={() => setPendente({ texto: t('m71_restaurar_confirma'), confirmar: () => { restaurarTodas(editor.store); setPendente(null); } })}
            >
              {t('m71_restaurar_todos')}
            </Botao>
          }
          onFechar={close}
        />
      }
    >
      <Aviso nivel="aviso">{t('m71_aviso')}</Aviso>
      <div className="notas-barra">
        <input className="input wide" aria-label={t('m71_busca')} placeholder={t('m71_busca')} value={filtro.texto} onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })} />
        <Alternar checked={filtro.soAlteradas} onChange={(v) => setFiltro({ ...filtro, soAlteradas: v })}>{t('m71_so_alteradas')}</Alternar>
        <Alternar checked={filtro.soNaoConferidas} onChange={(v) => setFiltro({ ...filtro, soNaoConferidas: v })}>{t('m71_so_nao_conferidas')}</Alternar>
        <Dica>{t('m71_resumo', { n: resumo.total, a: resumo.alteradas, c: resumo.conferidas })}</Dica>
      </div>
      <NotasArquivoBarra />
      {erro !== null ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {pendente !== null ? (
        <Aviso nivel="aviso">
          <span>{pendente.texto}</span>
          <span className="notas-acoes">
            <Botao variante="small" onClick={pendente.confirmar}>{t('m71_sim')}</Botao>
            <Botao variante="small" onClick={() => setPendente(null)}>{t('m71_nao')}</Botao>
          </span>
        </Aviso>
      ) : null}
      {grupos.length === 0 ? <Vazio>{t('m71_nenhuma')}</Vazio> : null}
      {grupos.map((g) => (
        <Secao key={g.grupo} titulo={`${g.grupo} (${g.linhas.length})`} recolhivel estadoId={`notas.${g.grupo}`}>
          <table className="notas-tab" data-grupo={g.grupo}>
            <thead>
              <tr>
                <th>{t('m71_col_desc')}</th>
                <th>{t('m71_col_valor')}</th>
                <th>{t('m71_col_padrao')}</th>
                <th>{t('m71_col_conferido')}</th>
              </tr>
            </thead>
            <tbody>
              {g.linhas.map((l) => (
                <tr key={l.chave} data-nota={l.chave} className={l.alterada ? 'notas-alterada' : undefined}>
                  <td title={l.chave}>{l.rotulo}</td>
                  <td>
                    <div className="notas-valor">
                      <CampoNumero value={l.valor} decimals={casasDa(l)} suffix={l.unidade} min={0} strictRange onCommit={(v) => editar(l, v)} onInvalid={() => setErro(t('m71_erro_valor'))} onValid={() => setErro(null)} />
                      {l.alterada ? <Botao variante="small" onClick={() => voltarAoPadrao(editor.store, l.chave)}>{t('m71_voltar_padrao')}</Botao> : null}
                    </div>
                  </td>
                  <td className="notas-padrao">{`${numeroDaNota(l, l.padrao)} ${l.unidade}`}</td>
                  <td>
                    {conferindo === l.chave ? (
                      <span className="notas-nome">
                        <input className="input" autoFocus aria-label={t('m71_pedir_nome')} placeholder={t('m71_pedir_nome')} value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') gravarConferencia(l.chave); e.stopPropagation(); }} />
                        <Botao variante="small" onClick={() => gravarConferencia(l.chave)}>{t('m71_confirmar_nome')}</Botao>
                        <Botao variante="small" onClick={() => setConferindo(null)}>{t('m71_cancelar_nome')}</Botao>
                      </span>
                    ) : (
                      <Alternar checked={l.conferida} onChange={(v) => conferir(l, v)}>
                        {l.conferida ? t('m71_conferido_por', { nome: l.conferidoPor ?? '', data: l.conferidoEm ?? '' }) : t('m71_conferir')}
                      </Alternar>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Secao>
      ))}
      <Secao titulo={t('m99_prev_espec_titulo')} recolhivel estadoId="notas.preventivo.espec">
        <Dica>{t('m99_prev_espec_dica')}</Dica>
        {equipamentos.length === 0 ? <Vazio>{t('m99_prev_espec_vazio')}</Vazio> : equipamentos.map((eq) => {
          const valores = especificacaoDoEquipamento(project, eq, lang);
          return (
            <div key={eq} className="notas-prev-eq" data-equipamento={eq}>
              <h4 className="notas-prev-eq-tit">{rotuloEquipamentoPreventivo(eq, lang)}</h4>
              <div className="notas-prev-campos">
                {CAMPOS_ESPECIFICACAO.map((campo) => (
                  <LinhaCampo key={campo} rotulo={rotuloCampoEspecificacao(campo, lang)}>
                    {(id) => (
                      <CampoTexto id={id} value={valores[campo]} onCommit={(v) => tentarPreventivo(() => editarEspecificacaoPreventivo(editor.store, eq, campo, v))} />
                    )}
                  </LinhaCampo>
                ))}
              </div>
            </div>
          );
        })}
      </Secao>
      <Secao
        titulo={t('m99_prev_notas_titulo')}
        recolhivel
        estadoId="notas.preventivo.gerais"
        acoes={<Botao variante="small" onClick={() => tentarPreventivo(() => adicionarNotaGeralPreventivo(editor.store, lang))}>{t('m99_prev_notas_adicionar')}</Botao>}
      >
        <Dica>{t('m99_prev_notas_dica')}</Dica>
        {notasGerais.length === 0 ? <Vazio>{t('m99_prev_notas_vazio')}</Vazio> : notasGerais.map((linha, i) => (
          <div key={i} className="notas-prev-nota">
            <CampoTexto value={linha} ariaLabel={`${t('m99_prev_notas_titulo')} ${i + 1}`} onCommit={(v) => tentarPreventivo(() => alterarNotaGeralPreventivo(editor.store, i, v, lang))} />
            <Botao variante="small" onClick={() => tentarPreventivo(() => removerNotaGeralPreventivo(editor.store, i, lang))}>{t('m99_prev_notas_remover')}</Botao>
          </div>
        ))}
        {project.preventivoNotasGerais !== undefined ? (
          <Botao variante="small" onClick={() => tentarPreventivo(() => restaurarNotasGeraisPreventivo(editor.store))}>{t('m99_prev_notas_restaurar')}</Botao>
        ) : null}
      </Secao>
    </Dialog>
  );
}
