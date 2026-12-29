import { useMemo, useState, type ReactElement } from 'react';
import {
  LADOS_BARRAMENTO_QUADRO,
  MATERIAIS_COR_BARRAMENTO_OUTRO,
  MONTAGENS_BARRAMENTO_QUADRO,
  TIPOS_BARRAMENTO_QUADRO,
  barramentosDoQuadro,
  dimensoesBasicasDoQuadro,
  materiaisDosBarramentosQuadro,
  problemasDoInteriorQuadro,
  resumoDosTerminaisDoBarramento,
  ladoDoBarramento,
  trilhosDoQuadro,
  type BarramentoQuadro,
  type Component,
  type FuncaoBarramentoQuadro,
  type LadoBarramentoQuadro,
  type MontagemBarramentoQuadro,
  type Project,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import {
  adicionarBarramentoDoQuadro,
  atualizarBarramentoDoQuadro,
  duplicarBarramentoDoQuadro,
  removerBarramentoDoQuadro,
} from './quadroInteriorAcoes.ts';

/*
 * Seção "Barramentos" do painel de montagem do quadro (ficha elet-quadro-trilhos2): lista persistente de barramentos
 * (neutro, terra, fases R/S/T, ponte/equipotencial e genérico), adicionar/remover/duplicar, editar lado (topo, base,
 * laterais ou livre em x/y mm), orientação automática pelo lado, distância à borda, montagem, terminais (4 a 36),
 * nome/cor do tipo genérico, estado de cada terminal, validação e materiais. Só kit e textos dos sete idiomas.
 */

interface Props {
  projeto: Project;
  componente: Component;
}

const TIPOS: readonly FuncaoBarramentoQuadro[] = TIPOS_BARRAMENTO_QUADRO;
const LADOS: readonly LadoBarramentoQuadro[] = LADOS_BARRAMENTO_QUADRO;
const MONTAGENS: readonly MontagemBarramentoQuadro[] = MONTAGENS_BARRAMENTO_QUADRO;
const COR_CHAVE: Readonly<Record<string, keyof Dict>> = {
  comp_terminal_fase_vermelho: 'qtr_cor_vermelho',
  comp_terminal_fase_branco: 'qtr_cor_branco',
  comp_terminal_fase_preto: 'qtr_cor_preto',
  comp_terminal_fase_marrom: 'qtr_cor_marrom',
  comp_terminal_fase_azul: 'qtr_cor_azul',
  comp_barramento_neutro_azul_claro: 'qtr_cor_azul',
  comp_barramento_terra_verde: 'qtr_cor_verde',
  comp_cobre_barramento_pente: 'qtr_cor_cobre',
  comp_latao: 'qtr_cor_latao',
};

export function QuadroBarramentosSecao({ projeto, componente }: Props): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [novoTipo, setNovoTipo] = useState<FuncaoBarramentoQuadro>('neutro');
  const [novaLado, setNovaLado] = useState<LadoBarramentoQuadro>('base');
  const dimensoes = useMemo(() => dimensoesBasicasDoQuadro(projeto, componente), [projeto, componente]);
  const trilhos = useMemo(() => trilhosDoQuadro(projeto, componente), [projeto, componente]);
  const barramentos = useMemo(() => barramentosDoQuadro(componente), [componente]);
  const problemas = useMemo(() => problemasDoInteriorQuadro(projeto, componente), [projeto, componente]);
  const materiais = useMemo(() => materiaisDosBarramentosQuadro(componente), [componente]);
  const modulos = useMemo(() => componente.modulos ?? [], [componente]);

  const rotuloFuncao = (f: FuncaoBarramentoQuadro): string => {
    switch (f) {
      case 'neutro': return t('qtr_funcao_neutro');
      case 'terra': return t('qtr_funcao_terra');
      case 'faseR': return t('qtr_funcao_faseR');
      case 'faseS': return t('qtr_funcao_faseS');
      case 'faseT': return t('qtr_funcao_faseT');
      case 'ponte': return t('qtr_funcao_ponte');
      default: return t('qtr_funcao_outro');
    }
  };
  const rotuloLado = (l: LadoBarramentoQuadro): string => {
    switch (l) {
      case 'topo': return t('qtr_lado_topo');
      case 'base': return t('qtr_lado_base');
      case 'esquerda': return t('qtr_lado_esquerda');
      case 'direita': return t('qtr_lado_direita');
      default: return t('qtr_lado_livre');
    }
  };
  const rotuloMontagem = (m: MontagemBarramentoQuadro): string => (m === 'trilho' ? t('qtr_montagem_trilho') : m === 'fundo' ? t('qtr_montagem_fundo') : t('qtr_montagem_lateral'));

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
  const editar = (id: string, patch: Partial<Omit<BarramentoQuadro, 'id'>>): void => {
    executar(atualizarBarramentoDoQuadro(editor.store, componente.id, id, patch));
  };

  const problemasDeBarramento = problemas.filter((p) =>
    p.codigo.startsWith('quadro-barramento') || p.codigo === 'quadro-terminal-sobrecarregado' ||
    p.codigo === 'quadro-ponte-sem-ligacao' || p.codigo === 'quadro-terra-sem-carcaca' || p.codigo === 'quadro-neutro-na-carcaca');

  return (
    <Secao titulo={t('qtr_barramentos')} recolhivel aberta estadoId="quadro.barramentos">
      <div className="qp-form">
        <LinhaCampo rotulo={t('qtr_barramento_novo_tipo')}>
          {(id) => (
            <Lista
              id={id}
              value={novoTipo}
              opcoes={TIPOS.map((f) => ({ valor: f, rotulo: rotuloFuncao(f) }))}
              onChange={(v) => setNovoTipo((TIPOS as readonly string[]).includes(v) ? (v as FuncaoBarramentoQuadro) : 'neutro')}
            />
          )}
        </LinhaCampo>
        <LinhaCampo rotulo={t('qtr_barramento_novo_lado')}>
          {(id) => (
            <Lista
              id={id}
              value={novaLado}
              opcoes={LADOS.map((l) => ({ valor: l, rotulo: rotuloLado(l) }))}
              onChange={(v) => setNovaLado((LADOS as readonly string[]).includes(v) ? (v as LadoBarramentoQuadro) : 'base')}
            />
          )}
        </LinhaCampo>
        <div className="qp-form-acoes">
          <Botao variante="primary" onClick={() => { if (executar(adicionarBarramentoDoQuadro(editor.store, componente.id, novoTipo, novaLado))) setAbertoId(null); }}>
            {t('qtr_adicionar_barramento')}
          </Botao>
        </div>
      </div>

      {barramentos.length === 0 ? (
        <Vazio>{t('qtr_sem_barramentos')}</Vazio>
      ) : (
        <ul className="qp-lista qtr-lista">
          {barramentos.map((b) => {
            const terminais = resumoDosTerminaisDoBarramento(projeto, componente, b, trilhos);
            const aberto = abertoId === null || abertoId === b.id;
            const nome = b.rotulo?.trim() || b.nome?.trim() || b.id;
            const lado = ladoDoBarramento(b);
            const distancia = b.distanciaMm ?? b.margemMm ?? (lado === 'base' || lado === 'topo' ? 20 : 12);
            const orientacaoAuto = lado === 'topo' || lado === 'base' ? 'horizontal' : lado === 'esquerda' || lado === 'direita' ? 'vertical' : null;
            const rotuloCor = (idMaterial: string): string => {
              const chave = COR_CHAVE[idMaterial];
              return chave ? t(chave) : idMaterial;
            };
            return (
              <li className="qp-item qtr-item" key={b.id} data-barramento-id={b.id} data-funcao={b.funcao} data-lado={lado}>
                <div className="qp-item-txt">
                  <span className="qp-item-nome">{nome} · {rotuloFuncao(b.funcao)} · {b.terminais} {t('qtr_terminais').toLowerCase()}</span>
                  <span className="qp-item-meta">{rotuloMontagem(b.montagem)} · {rotuloLado(lado)}</span>
                </div>
                <div className="qp-item-acoes">
                  <Botao variante="small" onClick={() => setAbertoId(aberto && abertoId === b.id ? null : b.id)}>{aberto && abertoId === b.id ? '−' : '+'}</Botao>
                  <Botao variante="small" onClick={() => { const r = executar(duplicarBarramentoDoQuadro(editor.store, componente.id, b.id)); if (r) setAbertoId(null); }}>{t('qtr_duplicar')}</Botao>
                  <Botao variante="small" onClick={() => { executar(removerBarramentoDoQuadro(editor.store, componente.id, b.id)); if (abertoId === b.id) setAbertoId(null); }}>{t('qtr_remover_barramento')}</Botao>
                </div>
                {aberto && (
                  <>
                    <div className="qtr-campos">
                      <LinhaCampo rotulo={t('qtr_barramento_tipo')}>
                        {(id) => (
                          <Lista
                            id={id}
                            value={b.funcao}
                            opcoes={TIPOS.map((f) => ({ valor: f, rotulo: rotuloFuncao(f) }))}
                            onChange={(v) => editar(b.id, { funcao: (TIPOS as readonly string[]).includes(v) ? (v as FuncaoBarramentoQuadro) : 'neutro' })}
                          />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_terminais')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.terminais} decimals={0} min={4} max={36} onCommit={(v) => editar(b.id, { terminais: Math.round(v) })} />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_montagem')}>
                        {(id) => (
                          <Lista
                            id={id}
                            value={b.montagem}
                            opcoes={MONTAGENS.map((m) => ({ valor: m, rotulo: rotuloMontagem(m) }))}
                            onChange={(v) => editar(b.id, { montagem: (MONTAGENS as readonly string[]).includes(v) ? (v as MontagemBarramentoQuadro) : 'fundo' })}
                          />
                        )}
                      </LinhaCampo>
                      {b.funcao === 'outro' && (
                        <>
                          <LinhaCampo rotulo={t('qtr_barramento_nome')}>
                            {(id) => (
                              <CampoTexto id={id} value={b.rotulo ?? b.nome ?? ''} onCommit={(v) => editar(b.id, { rotulo: v, nome: v })} placeholder={b.id} />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_barramento_cor')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={b.corMaterial ?? (typeof b.cor === 'string' && MATERIAIS_COR_BARRAMENTO_OUTRO.includes(b.cor) ? b.cor : 'comp_latao')}
                                opcoes={MATERIAIS_COR_BARRAMENTO_OUTRO.map((cor) => ({ valor: cor, rotulo: rotuloCor(cor) }))}
                                onChange={(v) => editar(b.id, { corMaterial: v })}
                              />
                            )}
                          </LinhaCampo>
                        </>
                      )}
                      {b.montagem === 'trilho' ? (
                        <>
                          <LinhaCampo rotulo={t('qtr_barramento_trilho')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={String(b.trilho ?? 1)}
                                opcoes={trilhos.map((_, i) => ({ valor: String(i + 1), rotulo: t('qtr_trilho', { n: i + 1 }) }))}
                                onChange={(v) => editar(b.id, { trilho: Number(v), montagem: 'trilho' })}
                              />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_barramento_slot')}>
                            {(id) => (
                              <CampoNumero id={id} value={b.slot ?? 0} decimals={0} min={0} max={54} onCommit={(v) => editar(b.id, { slot: Math.round(v) })} />
                            )}
                          </LinhaCampo>
                        </>
                      ) : (
                        <>
                          <LinhaCampo rotulo={t('qtr_lado_posicao')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={lado}
                                opcoes={LADOS.map((l) => ({ valor: l, rotulo: rotuloLado(l) }))}
                                onChange={(v) => editar(b.id, { lado: (LADOS as readonly string[]).includes(v) ? (v as LadoBarramentoQuadro) : 'base' })}
                              />
                            )}
                          </LinhaCampo>
                          {lado === 'livre' ? (
                            <>
                              <LinhaCampo rotulo={t('qtr_orientacao')}>
                                {(id) => (
                                  <Lista
                                    id={id}
                                    value={b.orientacao ?? (b.rotacao === 90 ? 'vertical' : 'horizontal')}
                                    opcoes={[
                                      { valor: 'horizontal', rotulo: t('qtr_orientacao_horizontal') },
                                      { valor: 'vertical', rotulo: t('qtr_orientacao_vertical') },
                                    ]}
                                    onChange={(v) => editar(b.id, { orientacao: v === 'vertical' ? 'vertical' : 'horizontal', rotacao: v === 'vertical' ? 90 : 0 })}
                                  />
                                )}
                              </LinhaCampo>
                              <LinhaCampo rotulo={t('qtr_x')}>
                                {(id) => (
                                  <CampoNumero id={id} value={b.xMm ?? dimensoes.L / 2} decimals={0} min={0} max={dimensoes.L} onCommit={(v) => editar(b.id, { xMm: v })} />
                                )}
                              </LinhaCampo>
                              <LinhaCampo rotulo={t('qtr_y_livre')}>
                                {(id) => (
                                  <CampoNumero id={id} value={b.zMm ?? dimensoes.A / 2} decimals={0} min={0} max={dimensoes.A} onCommit={(v) => editar(b.id, { zMm: v })} />
                                )}
                              </LinhaCampo>
                            </>
                          ) : (
                            <>
                              <LinhaCampo rotulo={t('qtr_distancia_borda')}>
                                {(id) => (
                                  <CampoNumero id={id} value={distancia} decimals={0} min={0} max={Math.max(dimensoes.L, dimensoes.A)} onCommit={(v) => editar(b.id, { distanciaMm: v })} />
                                )}
                              </LinhaCampo>
                              {lado === 'topo' || lado === 'base' ? (
                                <LinhaCampo rotulo={t('qtr_x')}>
                                  {(id) => (
                                    <CampoNumero id={id} value={b.xMm ?? dimensoes.L / 2} decimals={0} min={0} max={dimensoes.L} onCommit={(v) => editar(b.id, { xMm: v })} />
                                  )}
                                </LinhaCampo>
                              ) : (
                                <LinhaCampo rotulo={t('qtr_z')}>
                                  {(id) => (
                                    <CampoNumero id={id} value={b.zMm ?? dimensoes.A / 2} decimals={0} min={0} max={dimensoes.A} onCommit={(v) => editar(b.id, { zMm: v })} />
                                  )}
                                </LinhaCampo>
                              )}
                              {orientacaoAuto && <Dica>{t('qtr_orientacao_automatica')}: {orientacaoAuto === 'horizontal' ? t('qtr_orientacao_horizontal') : t('qtr_orientacao_vertical')}</Dica>}
                            </>
                          )}
                        </>
                      )}
                      <LinhaCampo rotulo={t('qtr_altura')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.alturaMm ?? 14} decimals={0} min={1} max={60} onCommit={(v) => editar(b.id, { alturaMm: v })} />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_profundidade')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.profundidadeMm ?? 10} decimals={0} min={1} max={60} onCommit={(v) => editar(b.id, { profundidadeMm: v })} />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_distancia_espelho')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.distanciaEspelhoMm ?? 8} decimals={0} min={0} max={Math.max(dimensoes.L, dimensoes.A)} onCommit={(v) => editar(b.id, { distanciaEspelhoMm: v })} />
                        )}
                      </LinhaCampo>
                      {b.funcao === 'neutro' && (
                        <LinhaCampo rotulo={t('qtr_origem_dr')}>
                          {(id) => (
                            <Lista
                              id={id}
                              value={b.origemDrId ?? ''}
                              opcoes={[
                                { valor: '', rotulo: t('qtr_origem_dr_nenhum') },
                                ...modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P').map((m) => ({ valor: m.id, rotulo: m.rotulo?.trim() || m.id })),
                              ]}
                              onChange={(v) => editar(b.id, { origemDrId: v === '' ? undefined : v })}
                            />
                          )}
                        </LinhaCampo>
                      )}
                    </div>
                    <ul className="qtr-terminais" aria-label={t('qtr_terminais')}>
                      {terminais.map((tm) => (
                        <li key={tm.id} className={`qtr-terminal ${tm.estado}`} data-terminal={tm.nome}>
                          <span className="qtr-terminal-nome">{tm.nome}</span>
                          <span className="qp-item-meta">
                            {tm.estado === 'livre' ? t('qtr_ponto_livre') : t('qtr_ponto_ocupado')} · {tm.condutores}
                            {tm.circuitos.length > 0 ? ` · ${tm.circuitos.join(', ')}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {problemasDeBarramento.map((p, i) => (
        <div className="qp-msg" key={`${p.codigo}-${i}`}>
          <Aviso nivel={p.severidade === 'erro' ? 'erro' : 'aviso'}>{p.mensagem}</Aviso>
        </div>
      ))}

      <div className="qp-resumo">{t('qtr_materiais_interior')}</div>
      {materiais.barramentos.length === 0 && materiais.isoladores === 0 ? (
        <Dica>{t('qtr_sem_barramentos')}</Dica>
      ) : (
        <ul className="qp-lista">
          {materiais.barramentos.map((m) => (
            <li className="qp-item qp-material-item" key={`${m.funcao}-${m.terminais}`}>
              <span className="qp-item-nome">{t('qtr_material_barramento', { quantidade: m.quantidade, funcao: rotuloFuncao(m.funcao), terminais: m.terminais })}</span>
            </li>
          ))}
          {materiais.isoladores > 0 && (
            <li className="qp-item qp-material-item">
              <span className="qp-item-nome">{t('qtr_material_isoladores', { quantidade: materiais.isoladores })}</span>
            </li>
          )}
        </ul>
      )}
      <Dica>{t('qtr_barramentos_dica')}</Dica>
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
    </Secao>
  );
}
