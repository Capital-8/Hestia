import { useMemo, useState, type ReactElement } from 'react';
import {
  CORES_CONDUTOR_QUADRO,
  OPCOES_SECAO_CONDUTOR_MM2,
  TIPOS_CONDUTOR_QUADRO,
  corDoCondutorConfigurada,
  pontosDeConexaoDoQuadro,
  problemasDoInteriorQuadro,
  trilhosDoQuadro,
  type Component,
  type CorCondutorQuadro,
  type Project,
  type ResultadoLigacaoAutomatica,
  type TipoCondutorQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Aviso, Botao, CampoTexto, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import {
  atualizarLigacaoDoQuadro,
  definirCoresLigacoesDoQuadro,
  ligarAutomaticamenteDoQuadro,
  removerLigacaoDoQuadro,
} from './quadroInteriorAcoes.ts';

/*
 * Seção "Ligações" do painel de montagem interna (ficha elet-quadro-trilhos): ligação automática com resumo, lista de
 * ligações internas com filtros de tipo/texto, edição de tipo e seção, remoção e cores por função (fase/neutro/terra).
 * Só kit do painel e textos dos sete idiomas.
 */

interface Props {
  projeto: Project;
  componente: Component;
  origemPonto: string | null;
  destinoPonto: string | null;
  onCancelarSelecao: () => void;
}

const CORES_LABEL: Readonly<Record<CorCondutorQuadro, keyof Dict>> = {
  vermelho: 'qtr_cor_vermelho',
  azul: 'qtr_cor_azul',
  verde: 'qtr_cor_verde',
  amarelo: 'qtr_cor_amarelo',
  verdeAmarelo: 'qtr_cor_verde_amarelo',
  preto: 'qtr_cor_preto',
  branco: 'qtr_cor_branco',
  marrom: 'qtr_cor_marrom',
  cinza: 'qtr_cor_cinza',
};

export function QuadroLigacoesSecao({ projeto, componente, origemPonto, destinoPonto, onCancelarSelecao }: Props): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const [resumo, setResumo] = useState<ResultadoLigacaoAutomatica | null>(null);
  const [filtroTipo, setFiltroTipo] = useState<string>('');
  const [filtroTexto, setFiltroTexto] = useState('');
  const trilhos = useMemo(() => trilhosDoQuadro(projeto, componente), [projeto, componente]);
  const pontos = useMemo(() => pontosDeConexaoDoQuadro(projeto, componente, trilhos), [projeto, componente, trilhos]);
  const porId = useMemo(() => new Map(pontos.map((p) => [p.id, p] as const)), [pontos]);
  const ligacoes = useMemo(() => componente.ligacoesQuadro ?? [], [componente]);
  const problemas = useMemo(() => problemasDoInteriorQuadro(projeto, componente), [projeto, componente]);
  const visiveis = useMemo(() => {
    const texto = filtroTexto.trim().toLowerCase();
    return ligacoes.filter((l) => {
      if (filtroTipo !== '' && l.tipo !== filtroTipo) return false;
      if (texto === '') return true;
      const a = porId.get(l.origem)?.nome ?? l.origem;
      const b = porId.get(l.destino)?.nome ?? l.destino;
      return `${l.id} ${a} ${b} ${l.tipo}`.toLowerCase().includes(texto);
    });
  }, [ligacoes, filtroTipo, filtroTexto, porId]);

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

  const rotuloTipo = (tipo: TipoCondutorQuadro): string => (tipo === 'fase' ? t('qtr_tipo_fase') : tipo === 'neutro' ? t('qtr_tipo_neutro') : t('qtr_tipo_terra'));
  const rotuloCor = (cor: CorCondutorQuadro): string => t(CORES_LABEL[cor]);

  const ligarAuto = (): void => {
    const r = executar(ligarAutomaticamenteDoQuadro(editor.store, componente.id));
    if (r) {
      setResumo(r);
      useUi.setState({ status: t('qtr_ok') });
    }
  };

  const nomePonto = (id: string | null): string => (id ? (porId.get(id)?.nome ?? id) : '—');

  return (
    <Secao titulo={t('qtr_ligacoes')} recolhivel aberta estadoId="quadro.ligacoes">
      <div className="qp-acoes">
        <Botao variante="primary" onClick={ligarAuto}>{t('qtr_ligar_automaticamente')}</Botao>
      </div>
      {resumo && (
        <div className="qp-previa">
          <div className="qp-resumo">
            {t('qtr_ligar_resumo', {
              ligacoes: resumo.resumo.ligacoes,
              circuitos: resumo.resumo.circuitos,
              barramentos: resumo.resumo.barramentos,
              terminais: resumo.resumo.terminaisUsados,
              drs: resumo.resumo.drs,
            })}
          </div>
          {resumo.avisos.map((a, i) => <Aviso key={i} nivel="aviso">{a}</Aviso>)}
        </div>
      )}
      <Dica>{t('qtr_ligar_dica')}</Dica>
      <div className="qp-resumo">
        {origemPonto && destinoPonto
          ? `${t('qtr_ponto_origem', { nome: nomePonto(origemPonto) })} · ${t('qtr_ponto_destino', { nome: nomePonto(destinoPonto) })}`
          : origemPonto
            ? t('qtr_ponto_origem', { nome: nomePonto(origemPonto) })
            : t('qtr_escolher_origem')}
      </div>
      {(origemPonto || destinoPonto) && (
        <div className="qp-acoes">
          <Botao variante="secondary" onClick={onCancelarSelecao}>{t('qtr_cancelar_ligar')}</Botao>
        </div>
      )}
      <div className="qtr-campos">
        {TIPOS_CONDUTOR_QUADRO.map((tipo) => (
          <LinhaCampo key={tipo} rotulo={tipo === 'fase' ? t('qtr_cor_fase') : tipo === 'neutro' ? t('qtr_cor_neutro') : t('qtr_cor_terra')}>
            {(id) => (
              <Lista
                id={id}
                value={corDoCondutorConfigurada(componente, tipo)}
                opcoes={CORES_CONDUTOR_QUADRO.map((cor) => ({ valor: cor, rotulo: rotuloCor(cor) }))}
                onChange={(v) => {
                  const cor = (CORES_CONDUTOR_QUADRO as readonly string[]).includes(v) ? (v as CorCondutorQuadro) : 'vermelho';
                  executar(definirCoresLigacoesDoQuadro(editor.store, componente.id, tipo, cor));
                }}
              />
            )}
          </LinhaCampo>
        ))}
      </div>
      <div className="qtr-campos">
        <LinhaCampo rotulo={t('qtr_filtro_ligacoes')}>
          {(id) => (
            <Lista
              id={id}
              value={filtroTipo}
              opcoes={[
                { valor: '', rotulo: t('qtr_filtro_todas') },
                ...TIPOS_CONDUTOR_QUADRO.map((tp) => ({ valor: tp, rotulo: rotuloTipo(tp) })),
              ]}
              onChange={setFiltroTipo}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qtr_ligacoes')}>
          {(id) => <CampoTexto id={id} value={filtroTexto} onCommit={setFiltroTexto} placeholder={t('qtr_filtro_todas')} />}
        </LinhaCampo>
      </div>
      {ligacoes.length === 0 ? (
        <Vazio>{t('qtr_sem_ligacoes')}</Vazio>
      ) : (
        <ul className="qp-lista qtr-lista">
          {visiveis.map((l) => {
            const a = porId.get(l.origem)?.nome ?? l.origem;
            const b = porId.get(l.destino)?.nome ?? l.destino;
            return (
              <li className="qp-item qtr-item" key={l.id} data-ligacao-id={l.id}>
                <div className="qp-item-txt">
                  <span className="qp-item-nome">
                    {t('qtr_ligacao_linha', { id: l.id, origem: a, destino: b, tipo: rotuloTipo(l.tipo), secao: l.secaoMm2 })}
                  </span>
                </div>
                <div className="qtr-campos">
                  <LinhaCampo rotulo={t('qtr_tipo_condutor')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={l.tipo}
                        opcoes={TIPOS_CONDUTOR_QUADRO.map((tp) => ({ valor: tp, rotulo: rotuloTipo(tp) }))}
                        onChange={(v) => {
                          const tp = (TIPOS_CONDUTOR_QUADRO as readonly string[]).includes(v) ? (v as TipoCondutorQuadro) : 'fase';
                          executar(atualizarLigacaoDoQuadro(editor.store, componente.id, l.id, { tipo: tp }));
                        }}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_secao')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={String(l.secaoMm2)}
                        opcoes={OPCOES_SECAO_CONDUTOR_MM2.map((s) => ({ valor: String(s), rotulo: `${s} mm²` }))}
                        onChange={(v) => {
                          const s = Number(v);
                          if (Number.isFinite(s) && s > 0) executar(atualizarLigacaoDoQuadro(editor.store, componente.id, l.id, { secaoMm2: s }));
                        }}
                      />
                    )}
                  </LinhaCampo>
                </div>
                <div className="qp-item-acoes">
                  <Botao variante="small" onClick={() => executar(removerLigacaoDoQuadro(editor.store, componente.id, l.id))}>{t('qtr_remover_ligacao')}</Botao>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {problemas.filter((p) => p.codigo.startsWith('quadro-ligacao') || p.codigo === 'quadro-ponte-neutro-terra' || p.codigo === 'quadro-dps-sem-terra' || p.codigo === 'quadro-modulo-sem-alimentacao' || p.codigo.startsWith('quadro-dr-')).map((p, i) => (
        <Aviso key={`${p.codigo}-${i}`} nivel={p.severidade === 'erro' ? 'erro' : 'aviso'}>{p.mensagem}</Aviso>
      ))}
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
    </Secao>
  );
}
