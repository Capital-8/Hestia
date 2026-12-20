import { useMemo, useState, type ReactElement } from 'react';
import {
  TIPOS_TRILHO_QUADRO,
  aumentoSugeridoParaTrilhos,
  barramentosDoQuadro,
  dimensoesBasicasDoQuadro,
  materiaisDosBarramentosQuadro,
  pentesDoQuadro,
  problemasDoInteriorQuadro,
  resumoDosTerminaisDoBarramento,
  trilhosDoQuadro,
  type BarramentoQuadro,
  type Component,
  type FuncaoBarramentoQuadro,
  type ModuloQuadro,
  type MontagemBarramentoQuadro,
  type Project,
  type TipoTrilhoQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import {
  adicionarBarramentoDoQuadro,
  adicionarTrilhoDoQuadro,
  atualizarBarramentoDoQuadro,
  atualizarPenteDoQuadro,
  atualizarTrilhoDoQuadro,
  aumentarQuadroParaProximoDoQuadro,
  compactarTrilhoDoQuadro,
  duplicarTrilhoDoQuadro,
  moverModuloEmpurrandoDoQuadro,
  moverModuloParaTrilhoDoQuadro,
  moverTrilhoDoQuadro,
  removerBarramentoDoQuadro,
  removerTrilhoDoQuadro,
} from './quadroInteriorAcoes.ts';
import { moverModuloDoQuadro } from './quadroMontagemAcoes.ts';

/*
 * Seção "Trilhos" do painel de montagem interna (ficha elet-quadro-trilhos): lista de trilhos editáveis (posição z,
 * recuos, comprimento, tipo e rótulo), barramento pente, posição do módulo selecionado (campo trilho/posição, mover de
 * trilho, empurrar vizinhos, compactar) e barramentos de neutro/terra/fase com montagem, posição e terminais nomeados.
 * Só kit do painel e textos dos sete idiomas.
 */

interface Props {
  projeto: Project;
  componente: Component;
  selecionadoId?: string | null;
  onSelecionarModulo?: (moduloId: string) => void;
}

const FUNCOES: readonly FuncaoBarramentoQuadro[] = ['neutro', 'terra', 'fase'];
const MONTAGENS: readonly MontagemBarramentoQuadro[] = ['trilho', 'fundo', 'lateral'];

const rotuloFuncao = (t: (k: keyof Dict) => string, f: FuncaoBarramentoQuadro): string => (f === 'neutro' ? t('qtr_funcao_neutro') : f === 'terra' ? t('qtr_funcao_terra') : t('qtr_funcao_fase'));
const rotuloTipoTrilho = (t: (k: keyof Dict) => string, tipo: TipoTrilhoQuadro): string => (tipo === 'din35' ? t('qtr_tipo_din35') : tipo === 'din35alto' ? t('qtr_tipo_din35alto') : t('qtr_tipo_barraLisa'));
const rotuloMontagem = (t: (k: keyof Dict) => string, m: MontagemBarramentoQuadro): string => (m === 'trilho' ? t('qtr_montagem_trilho') : m === 'fundo' ? t('qtr_montagem_fundo') : t('qtr_montagem_lateral'));

export function QuadroTrilhosSecao({ projeto, componente, selecionadoId = null, onSelecionarModulo }: Props): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const [destinoRemocao, setDestinoRemocao] = useState<Record<string, string>>({});
  const [barSelecionado, setBarSelecionado] = useState<string | null>(null);
  const trilhos = useMemo(() => trilhosDoQuadro(projeto, componente), [projeto, componente]);
  const pentes = useMemo(() => pentesDoQuadro(componente, trilhos), [componente, trilhos]);
  const barramentos = useMemo(() => barramentosDoQuadro(componente), [componente]);
  const problemas = useMemo(() => problemasDoInteriorQuadro(projeto, componente), [projeto, componente]);
  const dimensoes = useMemo(() => dimensoesBasicasDoQuadro(projeto, componente), [projeto, componente]);
  const materiais = useMemo(() => materiaisDosBarramentosQuadro(componente), [componente]);
  const modulos = useMemo(() => componente.modulos ?? [], [componente]);
  const selecionado = (selecionadoId ? modulos.find((m) => m.id === selecionadoId) : undefined) ?? modulos[0];
  const aumento = useMemo(() => aumentoSugeridoParaTrilhos(projeto, componente, trilhos), [projeto, componente, trilhos]);
  const naoCabe = problemas.some((x) => x.codigo === 'quadro-trilho-fora-caixa' || x.codigo === 'quadro-barramento-fora-caixa' || x.codigo === 'quadro-trilhos-proximos');

  const mostrarErro = (msg: string): void => {
    setErro(msg);
    useUi.setState({ status: msg });
  };
  const limparErro = (): void => setErro(null);

  const executar = <T,>(r: { ok: true; valor?: T } | { ok: false; erro?: string; mensagem?: string }): T | null => {
    if (!r.ok) {
      mostrarErro(r.erro ?? r.mensagem ?? t('qx_falhou'));
      return null;
    }
    limparErro();
    return r.valor ?? null;
  };

  const editarTrilho = (id: string, patch: Parameters<typeof atualizarTrilhoDoQuadro>[3]): void => {
    executar(atualizarTrilhoDoQuadro(editor.store, componente.id, id, patch));
  };

  const editarBarramento = (id: string, patch: Partial<Omit<BarramentoQuadro, 'id'>>): void => {
    executar(atualizarBarramentoDoQuadro(editor.store, componente.id, id, patch));
  };

  const moverModuloAte = (modulo: ModuloQuadro, trilho: number, slot: number, empurrar: boolean): void => {
    if (empurrar) executar(moverModuloEmpurrandoDoQuadro(editor.store, componente.id, modulo.id, trilho, slot));
    else executar(moverModuloDoQuadro(editor.store, componente.id, modulo.id, trilho, slot));
  };

  const trilhoDoModulo = selecionado ? (selecionado.trilho ?? 1) : 1;
  const slotDoModulo = selecionado?.slot ?? 0;

  return (
    <Secao titulo={t('qtr_trilhos')} recolhivel aberta estadoId="quadro.trilhos">
      {trilhos.length === 0 ? (
        <Vazio>{t('qtr_sem_trilhos')}</Vazio>
      ) : (
        <ul className="qp-lista qtr-lista">
          {trilhos.map((tr, i) => {
            const numero = i + 1;
            const nome = tr.rotulo.trim() || t('qtr_trilho', { n: numero });
            const pente = pentes.find((p) => p.trilho === numero) ?? { trilho: numero, inicio: 0, comprimento: tr.comprimentoModulos };
            const modulosNoTrilho = modulos.filter((m) => (m.trilho ?? 1) === numero);
            const outros = trilhos.map((o, j) => ({ id: o.id, numero: j + 1 })).filter((o) => o.numero !== numero);
            const destino = destinoRemocao[tr.id] ?? '';
            return (
              <li className="qp-item qtr-item" key={tr.id} data-trilho-id={tr.id}>
                <div className="qp-item-txt">
                  <span className="qp-item-nome">{nome}</span>
                  <span className="qp-item-meta">{tr.id} · {rotuloTipoTrilho(t, tr.tipo)} · {tr.comprimentoModulos} {t('qtr_slot').toLowerCase()}</span>
                </div>
                <div className="qp-item-acoes">
                  <Botao variante="small" onClick={() => executar(moverTrilhoDoQuadro(editor.store, componente.id, tr.id, Math.min(dimensoes.A - 4, tr.z + 5)))}>{t('qtr_subir_trilho')}</Botao>
                  <Botao variante="small" onClick={() => executar(moverTrilhoDoQuadro(editor.store, componente.id, tr.id, Math.max(4, tr.z - 5)))}>{t('qtr_descer_trilho')}</Botao>
                  <Botao variante="small" onClick={() => executar(duplicarTrilhoDoQuadro(editor.store, componente.id, tr.id))}>{t('qtr_duplicar')}</Botao>
                </div>
                <div className="qtr-campos">
                  <LinhaCampo rotulo={t('qtr_z')}>
                    {(id) => (
                      <CampoNumero id={id} value={tr.z} decimals={0} min={0} max={dimensoes.A} onCommit={(v) => executar(moverTrilhoDoQuadro(editor.store, componente.id, tr.id, v))} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_recuo_esq')}>
                    {(id) => (
                      <CampoNumero id={id} value={tr.recuoEsquerdo} decimals={0} min={0} max={dimensoes.L} onCommit={(v) => editarTrilho(tr.id, { recuoEsquerdo: v })} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_recuo_dir')}>
                    {(id) => (
                      <CampoNumero id={id} value={tr.recuoDireito} decimals={0} min={0} max={dimensoes.L} onCommit={(v) => editarTrilho(tr.id, { recuoDireito: v })} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_comprimento')}>
                    {(id) => (
                      <CampoNumero id={id} value={tr.comprimentoModulos} decimals={0} min={1} max={54} onCommit={(v) => editarTrilho(tr.id, { comprimentoModulos: v })} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_tipo')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={tr.tipo}
                        opcoes={TIPOS_TRILHO_QUADRO.map((tp) => ({ valor: tp, rotulo: rotuloTipoTrilho(t, tp) }))}
                        onChange={(v) => editarTrilho(tr.id, { tipo: (TIPOS_TRILHO_QUADRO as readonly string[]).includes(v) ? (v as TipoTrilhoQuadro) : 'din35' })}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_rotulo')}>
                    {(id) => (
                      <CampoTexto id={id} value={tr.rotulo} onCommit={(v) => editarTrilho(tr.id, { rotulo: v })} placeholder={t('qtr_trilho', { n: numero })} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_pente_inicio')}>
                    {(id) => (
                      <CampoNumero id={id} value={pente.inicio} decimals={0} min={0} max={tr.comprimentoModulos} onCommit={(v) => executar(atualizarPenteDoQuadro(editor.store, componente.id, numero, { inicio: v }))} />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('qtr_pente_comprimento')}>
                    {(id) => (
                      <CampoNumero id={id} value={pente.comprimento} decimals={0} min={0} max={tr.comprimentoModulos} onCommit={(v) => executar(atualizarPenteDoQuadro(editor.store, componente.id, numero, { comprimento: v }))} />
                    )}
                  </LinhaCampo>
                </div>
                <div className="qp-item-acoes">
                  {outros.length > 0 && (
                    <LinhaCampo rotulo={t('qtr_mover_para')}>
                      {(id) => (
                        <Lista
                          id={id}
                          value={destino}
                          opcoes={[
                            { valor: '', rotulo: '—' },
                            ...outros.map((o) => ({ valor: String(o.numero), rotulo: o.numero === 0 ? '' : t('qtr_trilho', { n: o.numero }) })),
                          ]}
                          onChange={(v) => setDestinoRemocao((prev) => ({ ...prev, [tr.id]: v }))}
                        />
                      )}
                    </LinhaCampo>
                  )}
                  <Botao
                    variante="small"
                    onClick={() => {
                      const r = removerTrilhoDoQuadro(editor.store, componente.id, tr.id, destino !== '' ? Number(destino) : undefined);
                      if (!r.ok) mostrarErro(r.erro);
                      else {
                        limparErro();
                        if (r.valor.aviso) useUi.setState({ status: r.valor.aviso });
                      }
                    }}
                  >
                    {t('qtr_remover')}
                  </Botao>
                </div>
                {modulosNoTrilho.length > 0 && <span className="qp-item-meta">{t('qtr_posicao')}: {modulosNoTrilho.length}</span>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="qp-acoes">
        <Botao variante="primary" onClick={() => executar(adicionarTrilhoDoQuadro(editor.store, componente.id))}>{t('qtr_adicionar_trilho')}</Botao>
      </div>
      {naoCabe && <Aviso nivel="aviso">{t('qtr_nao_comporta')}</Aviso>}
      {aumento && naoCabe && (
        <div className="qp-acoes">
          <Botao variante="secondary" onClick={() => executar(aumentarQuadroParaProximoDoQuadro(editor.store, componente.id))}>{t('qtr_aumentar_quadro')}</Botao>
        </div>
      )}

      {selecionado && (
        <div className="qp-edit qtr-edit">
          <div className="qp-resumo">{t('qtr_posicao')} · {selecionado.id}</div>
          <LinhaCampo rotulo={t('qx_trilho', { n: trilhoDoModulo })}>
            {(id) => (
              <Lista
                id={id}
                value={String(trilhoDoModulo)}
                opcoes={trilhos.map((_tr, i) => ({ valor: String(i + 1), rotulo: t('qtr_trilho', { n: i + 1 }) }))}
                onChange={(v) => {
                  const n = Number(v);
                  if (Number.isInteger(n) && n >= 1) executar(moverModuloParaTrilhoDoQuadro(editor.store, componente.id, selecionado.id, n));
                }}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qtr_slot')}>
            {(id) => (
              <CampoNumero id={id} value={slotDoModulo} decimals={0} min={0} max={Math.max(0, (trilhos[trilhoDoModulo - 1]?.comprimentoModulos ?? 1) - 1)} onCommit={(v) => moverModuloAte(selecionado, trilhoDoModulo, v, false)} />
            )}
          </LinhaCampo>
          <div className="qp-item-acoes">
            <Botao variante="small" onClick={() => moverModuloAte(selecionado, trilhoDoModulo, Math.max(0, slotDoModulo - 1), false)}>←</Botao>
            <Botao variante="small" onClick={() => moverModuloAte(selecionado, trilhoDoModulo, slotDoModulo + 1, false)}>→</Botao>
            <Botao variante="small" onClick={() => moverModuloAte(selecionado, trilhoDoModulo, slotDoModulo, true)}>{t('qtr_empurrar')}</Botao>
            <Botao variante="small" onClick={() => executar(compactarTrilhoDoQuadro(editor.store, componente.id, trilhoDoModulo))}>{t('qtr_compactar')}</Botao>
            <Botao variante="small" onClick={() => onSelecionarModulo?.(selecionado.id)}>{t('qtr_mover_trilho')}</Botao>
          </div>
          <Dica>{t('qtr_teclado_dica')}</Dica>
        </div>
      )}

      <div className="qp-resumo">{t('qtr_barramentos')}</div>
      {barramentos.length === 0 ? (
        <Dica>{t('qtr_sem_barramentos')}</Dica>
      ) : (
        <ul className="qp-lista qtr-lista">
          {barramentos.map((b) => {
            const terminais = resumoDosTerminaisDoBarramento(projeto, componente, b, trilhos);
            const aberto = barSelecionado === null || barSelecionado === b.id;
            const nome = b.rotulo?.trim() || b.id;
            return (
              <li className="qp-item qtr-item" key={b.id} data-barramento-id={b.id}>
                <div className="qp-item-txt">
                  <span className="qp-item-nome">{nome} · {rotuloFuncao(t, b.funcao)} · {b.terminais}</span>
                  <span className="qp-item-meta">{rotuloMontagem(t, b.montagem)}</span>
                </div>
                <div className="qp-item-acoes">
                  <Botao variante="small" onClick={() => setBarSelecionado(aberto && barSelecionado === b.id ? null : b.id)}>{aberto ? '−' : '+'}</Botao>
                  <Botao variante="small" onClick={() => executar(removerBarramentoDoQuadro(editor.store, componente.id, b.id))}>{t('qtr_remover_barramento')}</Botao>
                </div>
                {aberto && (
                  <>
                    <div className="qtr-campos">
                      <LinhaCampo rotulo={t('qtr_funcao')}>
                        {(id) => (
                          <Lista
                            id={id}
                            value={b.funcao}
                            opcoes={FUNCOES.map((f) => ({ valor: f, rotulo: rotuloFuncao(t, f) }))}
                            onChange={(v) => editarBarramento(b.id, { funcao: (FUNCOES as readonly string[]).includes(v) ? (v as FuncaoBarramentoQuadro) : 'neutro' })}
                          />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_terminais')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.terminais} decimals={0} min={4} max={24} onCommit={(v) => editarBarramento(b.id, { terminais: Math.round(v) })} />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_montagem')}>
                        {(id) => (
                          <Lista
                            id={id}
                            value={b.montagem}
                            opcoes={MONTAGENS.map((m) => ({ valor: m, rotulo: rotuloMontagem(t, m) }))}
                            onChange={(v) => editarBarramento(b.id, { montagem: (MONTAGENS as readonly string[]).includes(v) ? (v as MontagemBarramentoQuadro) : 'fundo' })}
                          />
                        )}
                      </LinhaCampo>
                      {b.montagem === 'trilho' ? (
                        <>
                          <LinhaCampo rotulo={t('qtr_barramento_trilho')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={String(b.trilho ?? 1)}
                                opcoes={trilhos.map((_, i) => ({ valor: String(i + 1), rotulo: t('qtr_trilho', { n: i + 1 }) }))}
                                onChange={(v) => editarBarramento(b.id, { trilho: Number(v), montagem: 'trilho' })}
                              />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_barramento_slot')}>
                            {(id) => (
                              <CampoNumero id={id} value={b.slot ?? 0} decimals={0} min={0} max={54} onCommit={(v) => editarBarramento(b.id, { slot: Math.round(v) })} />
                            )}
                          </LinhaCampo>
                        </>
                      ) : b.montagem === 'fundo' ? (
                        <>
                          <LinhaCampo rotulo={t('qtr_x')}>
                            {(id) => (
                              <CampoNumero id={id} value={b.xMm ?? dimensoes.L / 2} decimals={0} min={0} max={dimensoes.L} onCommit={(v) => editarBarramento(b.id, { xMm: v })} />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_z')}>
                            {(id) => (
                              <CampoNumero id={id} value={b.zMm ?? 24} decimals={0} min={0} max={dimensoes.A} onCommit={(v) => editarBarramento(b.id, { zMm: v })} />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_rotacao')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={String(b.rotacao ?? 0)}
                                opcoes={[{ valor: '0', rotulo: '0°' }, { valor: '90', rotulo: '90°' }]}
                                onChange={(v) => editarBarramento(b.id, { rotacao: v === '90' ? 90 : 0 })}
                              />
                            )}
                          </LinhaCampo>
                        </>
                      ) : (
                        <>
                          <LinhaCampo rotulo={t('qtr_lado')}>
                            {(id) => (
                              <Lista
                                id={id}
                                value={b.lado ?? 'esquerda'}
                                opcoes={[{ valor: 'esquerda', rotulo: t('qtr_esquerda') }, { valor: 'direita', rotulo: t('qtr_direita') }]}
                                onChange={(v) => editarBarramento(b.id, { lado: v === 'direita' ? 'direita' : 'esquerda' })}
                              />
                            )}
                          </LinhaCampo>
                          <LinhaCampo rotulo={t('qtr_z')}>
                            {(id) => (
                              <CampoNumero id={id} value={b.zMm ?? dimensoes.A / 2} decimals={0} min={0} max={dimensoes.A} onCommit={(v) => editarBarramento(b.id, { zMm: v })} />
                            )}
                          </LinhaCampo>
                        </>
                      )}
                      <LinhaCampo rotulo={t('qtr_altura')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.alturaMm ?? 14} decimals={0} min={1} max={60} onCommit={(v) => editarBarramento(b.id, { alturaMm: v })} />
                        )}
                      </LinhaCampo>
                      <LinhaCampo rotulo={t('qtr_profundidade')}>
                        {(id) => (
                          <CampoNumero id={id} value={b.profundidadeMm ?? 10} decimals={0} min={1} max={60} onCommit={(v) => editarBarramento(b.id, { profundidadeMm: v })} />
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
                              onChange={(v) => editarBarramento(b.id, { origemDrId: v === '' ? undefined : v })}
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
      <div className="qp-acoes">
        <Botao variante="secondary" onClick={() => executar(adicionarBarramentoDoQuadro(editor.store, componente.id, 'neutro'))}>{t('qtr_adicionar_barramento')} N</Botao>
        <Botao variante="secondary" onClick={() => executar(adicionarBarramentoDoQuadro(editor.store, componente.id, 'terra'))}>{t('qtr_adicionar_barramento')} PE</Botao>
        <Botao variante="secondary" onClick={() => executar(adicionarBarramentoDoQuadro(editor.store, componente.id, 'fase'))}>{t('qtr_adicionar_barramento')} F</Botao>
      </div>
      <div className="qp-resumo">{t('qtr_materiais_interior')}</div>
      {materiais.barramentos.length === 0 && materiais.isoladores === 0 ? (
        <Dica>{t('qtr_sem_barramentos')}</Dica>
      ) : (
        <ul className="qp-lista">
          {materiais.barramentos.map((m) => (
            <li className="qp-item" key={`${m.funcao}-${m.terminais}`}>
              <span className="qp-item-nome">{t('qtr_material_barramento', { quantidade: m.quantidade, funcao: rotuloFuncao(t, m.funcao), terminais: m.terminais })}</span>
            </li>
          ))}
          {materiais.isoladores > 0 && (
            <li className="qp-item">
              <span className="qp-item-nome">{t('qtr_material_isoladores', { quantidade: materiais.isoladores })}</span>
            </li>
          )}
        </ul>
      )}
      <Dica>{t('qtr_arrasto_dica')}</Dica>
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
      {naoCabe && <Aviso nivel="aviso">{t('qtr_nao_comporta')}</Aviso>}
    </Secao>
  );
}
