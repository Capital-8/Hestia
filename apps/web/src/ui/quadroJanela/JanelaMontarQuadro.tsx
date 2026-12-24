import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  barramentosDoQuadro,
  chegadaDoQuadro,
  borneCompleto,
  compatibilidadeDePontos,
  contextoDeCapacidade,
  MOTIVOS_QUE_IMPEDEM,
  conferirQuadro,
  listarQuadros,
  necessidadesDoQuadro,
  parametrosDeMontagemDoQuadro,
  pontosDeConexaoDoQuadro,
  trilhosDoQuadro,
  type Component,
  type ItemConferenciaQuadro,
  type ModuloQuadro,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Aviso, Botao, Janela } from '../kit/index.ts';
import { moverModuloDoQuadro } from '../quadroMontagemAcoes.ts';
import { moverModuloEmpurrandoDoQuadro, removerLigacaoDoQuadro } from '../quadroInteriorAcoes.ts';
import {
  arrumarTrilhos,
  colocarCircuito,
  colocarPeca,
  dimensionamentoDoQuadro,
  ligarBornes,
  ligarFaltantes,
  removerPeca,
} from './acoes.ts';
import { caminhoDoModulo } from './caminho.ts';
import { ColunaEsquerda, type Etapa, type SituacaoEtapa } from './ColunaEsquerda.tsx';
import { Conferencia, PASSO_DO_QUE_FALTA } from './Conferencia.tsx';
import { DocumentosQuadro } from './DocumentosQuadro.tsx';
import { montarEsquema } from './esquema.ts';
import { nomearTerminais, nomesDasPecas } from './nomes.ts';
import { EsquemaVista, type SelecaoQuadro } from './EsquemaVista.tsx';
import { PainelEtapa } from './PainelEtapa.tsx';
import { PainelSelecionado } from './PainelSelecionado.tsx';
import '../quadroPropriedades.css';
import './quadroJanela.css';

/*
 * Janela "Montar quadro": passos e peças à esquerda, vista de frente ao centro, o selecionado e a conferência à direita.
 * Tudo passa pelo histórico do projeto; fechar a janela não descarta nada.
 */

export interface JanelaMontarQuadroProps {
  quadroId: string;
  onFechar: () => void;
  etapaInicial?: Etapa;
}

// O 3D só carrega quando pedido.
const Vista3dQuadro = lazy(() => import('./Vista3dQuadro.tsx'));

type Mensagem = { nivel: 'info' | 'aviso' | 'erro'; texto: string } | null;

const DISJUNTORES = new Set(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO']);

/** Teclado próprio da janela. Fica num filho para ouvir antes da moldura (Esc solta o fio em vez de fechar). */
function Teclado({ tratar }: { tratar: (e: KeyboardEvent) => boolean }): null {
  const ref = useRef(tratar);
  ref.current = tratar;
  useEffect(() => {
    const ouvir = (e: KeyboardEvent): void => {
      if (!ref.current(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', ouvir, true);
    return () => window.removeEventListener('keydown', ouvir, true);
  }, []);
  return null;
}

export function JanelaMontarQuadro({ quadroId, onFechar, etapaInicial = 'caixa' }: JanelaMontarQuadroProps): ReactElement | null {
  const projeto = useProject();
  const elemento = projeto.elements[quadroId];
  if (!elemento || elemento.kind !== 'component') return null;
  return <Montagem componente={elemento} onFechar={onFechar} etapaInicial={etapaInicial} />;
}

function Montagem({ componente, onFechar, etapaInicial }: { componente: Component; onFechar: () => void; etapaInicial: Etapa }): ReactElement {
  const projeto = useProject();
  const { t } = useT();
  const store = editor.store;
  const qid = componente.id;
  const [etapa, setEtapa] = useState<Etapa>(etapaInicial);
  const [selecao, setSelecao] = useState<SelecaoQuadro>(null);
  const [fioNaMao, setFioNaMao] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<Mensagem>(null);
  const [tela, setTela] = useState<'montagem' | 'etiquetas' | 'documento'>('montagem');
  const [em3d, setEm3d] = useState(false);
  const fioRef = useRef<string | null>(null);
  const insistencia = useRef<string | null>(null);
  const apertado = useRef<string | null>(null);

  const dimensionamento = useMemo(() => dimensionamentoDoQuadro(projeto), [projeto]);
  const [todosOsFios, setTodosOsFios] = useState(false);
  const [amplo3d, setAmplo3d] = useState(false);
  const esquema = useMemo(() => nomearTerminais(montarEsquema(projeto, componente, { todosOsFios }), projeto, componente, t), [projeto, componente, t, todosOsFios]);
  const pontos = useMemo(() => new Map(pontosDeConexaoDoQuadro(projeto, componente).map((x) => [x.id, x])), [projeto, componente]);
  const capacidade = useMemo(() => contextoDeCapacidade(projeto, componente, [...pontos.values()]), [projeto, componente, pontos]);
  const necessidades = useMemo(() => necessidadesDoQuadro(projeto, componente), [projeto, componente]);
  const itens = useMemo(() => conferirQuadro(projeto, componente, dimensionamento), [projeto, componente, dimensionamento]);
  const nomes = useMemo(() => nomesDasPecas(projeto, componente, esquema, t), [projeto, componente, esquema, t]);

  const compatibilidade = useMemo(() => {
    const origem = fioNaMao ? pontos.get(fioNaMao) : undefined;
    if (!origem) return null;
    const mapa = new Map<string, 'ok' | 'aviso' | 'nao'>();
    for (const id of esquema.terminais.keys()) {
      const alvo = pontos.get(id);
      if (alvo && id !== origem.id) mapa.set(id, compatibilidadeDePontos(componente, origem, alvo, capacidade).nivel);
    }
    return mapa;
  }, [fioNaMao, pontos, esquema, componente, capacidade]);

  const destaque = useMemo(() => (selecao?.tipo === 'modulo' ? caminhoDoModulo(esquema, selecao.id) : new Set<string>()), [esquema, selecao]);
  const alertas = useMemo(() => new Set(itens.flatMap((i) => (i.severidade === 'erro' && i.moduloId && (etapa === 'conferir' || !PASSO_DO_QUE_FALTA[i.codigo]) ? [i.moduloId] : []))), [itens, etapa]);

  const situacao = useMemo((): Record<Etapa, SituacaoEtapa> => {
    const modulos = componente.modulos ?? [];
    const circuitos = Object.values(projeto.circuitosEletricos ?? {}).filter((c) => c.quadroId === qid);
    const colocados = circuitos.filter((c) => modulos.some((m) => m.circuitoId === c.id && m.tipo !== 'DR2P' && m.tipo !== 'DR4P')).length;
    const atendidas = necessidades.filter((n) => n.atendida).length;
    const barras = barramentosDoQuadro(componente);
    return {
      caixa: { feita: trilhosDoQuadro(projeto, componente).length > 0 && barras.some((b) => b.funcao === 'neutro') && barras.some((b) => b.funcao === 'terra') },
      // Informar os dados não basta: o passo fecha com as pontas da chegada (fases, neutro e terra) ligadas.
      chegada: { feita: componente.chegadaQuadro !== undefined && new Set((componente.ligacoesQuadro ?? []).flatMap((l) => [l.origem, l.destino]).filter((id) => id.startsWith('entrada_geral'))).size >= componente.chegadaQuadro.fases + 2 },
      // Como na chegada: colocar não basta, o passo fecha com as proteções ligadas.
      protecoes: { feita: modulos.some((m) => m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA') && modulos.some((m) => m.tipo === 'DPS') && !itens.some((i) => i.codigo === 'falta_fio' && modulos.some((m) => m.id === i.moduloId && ['GERAL', 'CAIXA_MOLDADA', 'DPS', 'DR2P', 'DR4P'].includes(m.tipo))) },
      circuitos: { feita: circuitos.length > 0 && colocados === circuitos.length, ...(circuitos.length > 0 ? { contador: t('qmj_contador', { n: colocados, total: circuitos.length }) } : {}) },
      ligacoes: { feita: necessidades.length > 0 && atendidas === necessidades.length, ...(necessidades.length > 0 ? { contador: t('qmj_contador', { n: atendidas, total: necessidades.length }) } : {}) },
      // Só fecha sem nada a resolver; havendo pendência ou aviso, o passo mostra quantos são.
      conferir: { feita: modulos.length > 0 && itens.length === 0, ...(modulos.length > 0 && itens.length > 0 ? { contador: String(itens.length) } : {}) },
    };
  }, [projeto, componente, qid, necessidades, itens, t]);

  const erro = (texto: string | null): void => setMensagem(texto ? { nivel: 'erro', texto } : null);
  const info = (texto: string): void => setMensagem({ nivel: 'info', texto });
  const pegarFio = (id: string | null): void => {
    fioRef.current = id;
    insistencia.current = null;
    setFioNaMao(id);
  };
  const selecionar = (s: SelecaoQuadro): void => {
    if (s === null) pegarFio(null);
    setSelecao(s);
  };

  const conectar = (a: string, b: string): void => {
    const pa = pontos.get(a);
    const pb = pontos.get(b);
    if (!pa || !pb) return;
    const comp = compatibilidadeDePontos(componente, pa, pb, capacidade);
    const motivo = comp.nivel === 'ok' ? '' : t(`qmj_motivo_${comp.motivo}` as keyof Dict);
    // O borne não comporta: não há segunda tentativa; o fio continua na mão.
    if (comp.nivel !== 'ok' && MOTIVOS_QUE_IMPEDEM.has(comp.motivo)) {
      setMensagem({ nivel: 'aviso', texto: t('qmj_nao_cabe', { motivo }) });
      return;
    }
    // Combinação errada pede uma segunda tentativa: avisa, mas não impede quem sabe o que está fazendo.
    if (comp.nivel === 'nao' && insistencia.current !== `${a}|${b}`) {
      insistencia.current = `${a}|${b}`;
      setMensagem({ nivel: 'aviso', texto: t('qmj_nao_combina', { motivo }) });
      return;
    }
    const r = ligarBornes(store, qid, a, b);
    pegarFio(null);
    if (!r.ok) erro(r.erro);
    else setMensagem(comp.nivel === 'ok' ? null : { nivel: 'aviso', texto: t('qmj_ligado_com_aviso', { motivo }) });
  };

  const onBorne = (id: string, gesto: 'apertar' | 'soltar'): void => {
    const atual = fioRef.current;
    if (gesto === 'soltar') {
      // Só quem arrastou de outro borne liga ao soltar; um clique não pode valer como segunda tentativa.
      const inicio = apertado.current;
      apertado.current = null;
      if (atual && inicio !== null && inicio !== id && atual !== id) conectar(atual, id);
      return;
    }
    apertado.current = id;
    if (!atual) {
      pegarFio(id);
      setSelecao(null);
      const pt = pontos.get(id);
      const cheio = pt ? borneCompleto(componente, capacidade, pt) : null;
      setMensagem(cheio ? { nivel: 'aviso', texto: t('qmj_origem_cheia', { motivo: t(`qmj_motivo_${cheio}` as keyof Dict) }) } : null);
    } else if (atual === id) pegarFio(null);
    else conectar(atual, id);
  };

  const colocou = (r: { ok: boolean; valor?: ModuloQuadro; erro?: string }): void => {
    if (!r.ok) erro(r.erro ?? null);
    else {
      setMensagem(null);
      if (r.valor) setSelecao({ tipo: 'modulo', id: r.valor.id });
    }
  };
  const onCircuito = (circuitoId: string): void => {
    const existente = (componente.modulos ?? []).find((m) => m.circuitoId === circuitoId && m.tipo !== 'DR2P' && m.tipo !== 'DR4P');
    if (existente) setSelecao({ tipo: 'modulo', id: existente.id });
    else colocou(colocarCircuito(store, qid, circuitoId));
  };
  const ligar = (soDisjuntores: boolean): void => {
    pegarFio(null);
    const r = ligarFaltantes(store, qid, soDisjuntores ? (m) => DISJUNTORES.has(m.tipo) : undefined);
    if (!r.ok) erro(r.erro);
    else if (r.valor.semSolucao > 0) setMensagem({ nivel: 'aviso', texto: t('qmj_ligou_parcial', { n: r.valor.novas, s: r.valor.semSolucao }) });
    else info(t('qmj_ligou', { n: r.valor.novas }));
  };
  const arrumar = (): void => {
    const r = arrumarTrilhos(store, qid);
    if (!r.ok) erro(r.erro);
    else if (r.valor.sobraram > 0) setMensagem({ nivel: 'aviso', texto: t('qmj_nao_coube', { n: r.valor.sobraram }) });
    else info(t('qmj_arrumou'));
  };
  const apagarSelecao = (): void => {
    if (!selecao) return;
    const r = selecao.tipo === 'fio' ? removerLigacaoDoQuadro(store, qid, selecao.id) : removerPeca(store, qid, selecao.id);
    if (!r.ok) erro(r.erro);
    else setSelecao(null);
  };
  const moverSelecionado = (dTrilho: number, dSlot: number): void => {
    const item = selecao?.tipo === 'modulo' ? esquema.modulos.find((m) => m.id === selecao.id) : undefined;
    if (!item || item.foraDoTrilho) return;
    const destino = esquema.trilhos.find((q) => q.numero === item.trilho + dTrilho);
    if (!destino) return;
    const slot = Math.max(0, Math.min(destino.comprimento - 1, item.slot + dSlot));
    const r = moverModuloDoQuadro(store, qid, item.id, destino.numero, slot);
    erro(r.ok ? null : r.mensagem);
  };
  const desfazer = (): void => { pegarFio(null); if (store.canUndo) store.undo(); };
  const refazer = (): void => { pegarFio(null); if (store.canRedo) store.redo(); };

  const tecla = (e: KeyboardEvent): boolean => {
    const alvo = e.target instanceof HTMLElement ? e.target : null;
    const escrevendo = !!alvo?.closest('input, textarea, select, [role="listbox"], [role="combobox"]');
    if (e.key === 'Escape') {
      // Esc solta o fio ou a seleção; fechar a janela é pelo botão. Numa lista aberta, ela mesma trata.
      if (!fioRef.current && alvo?.closest('select, [role="listbox"], [role="combobox"]')) return false;
      pegarFio(null);
      setMensagem(null);
      setSelecao(null);
      return true;
    }
    if (escrevendo) return false;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') { if (e.shiftKey) refazer(); else desfazer(); return true; }
    if (mod && k === 'y') { refazer(); return true; }
    if (mod) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { apagarSelecao(); return true; }
    if (selecao?.tipo === 'modulo' && e.key.startsWith('Arrow')) {
      moverSelecionado(e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0);
      return true;
    }
    return false;
  };

  const mostrar = (item: ItemConferenciaQuadro): void => {
    pegarFio(null);
    const ligacaoId = item.dados?.ligacaoId;
    if (typeof ligacaoId === 'string') setSelecao({ tipo: 'fio', id: ligacaoId });
    else if (item.moduloId) setSelecao({ tipo: 'modulo', id: item.moduloId });
    else {
      setSelecao(null);
      setEtapa(item.codigo === 'circuito_sem_disjuntor' ? 'circuitos' : item.codigo === 'sem_geral' || item.codigo === 'sem_dps' || item.codigo === 'sem_dr' ? 'protecoes' : 'ligacoes');
    }
    setMensagem(item.pontoId ? { nivel: 'info', texto: `${esquema.terminais.get(item.pontoId)?.nome ?? ''}` } : null);
  };

  const parametros = parametrosDeMontagemDoQuadro(projeto, componente);
  const chegada = chegadaDoQuadro(projeto, componente);
  const nome = listarQuadros(projeto).find((q) => q.id === qid)?.nome ?? componente.mark;
  const sub = [
    t('qmj_n_modulos', { n: parametros.modulosDIN }),
    t(parametros.montagem === 'sobrepor' ? 'qmj_sobrepor' : 'qmj_embutir'),
    chegada.tensaoFaseNeutro === 220 ? '220/380 V' : '127/220 V',
  ].join(' · ');

  return (
    <Janela id="montar-quadro" titulo={t('qmj_titulo', { nome })} sub={sub} tamanho="XG" min={{ w: 900, h: 520 }} max={{ w: 4000, h: 3000 }} onFechar={onFechar} fecharAoClicarFora={false} className="qmj-montar">
      <Teclado tratar={tecla} />
      <div className="qmj-barra" role="toolbar">
        <Botao variante="small" disabled={!store.canUndo} onClick={desfazer}>{t('qmj_desfazer')}</Botao>
        <Botao variante="small" disabled={!store.canRedo} onClick={refazer}>{t('qmj_refazer')}</Botao>
        <Botao variante="small" onClick={() => ligar(false)}>{t('qmj_ligar_falta')}</Botao>
        <Botao variante="small" onClick={arrumar}>{t('qmj_arrumar')}</Botao>
        <span className="qmj-barra-aviso">{mensagem && <Aviso nivel={mensagem.nivel}>{mensagem.texto}</Aviso>}{!mensagem && fioNaMao && <Aviso>{t('qmj_fio_na_mao', { nome: esquema.terminais.get(fioNaMao)?.nome ?? '' })}</Aviso>}</span>
        <Botao variante="small" aria-pressed={em3d} onClick={() => setEm3d((v) => !v)}>{t(em3d ? 'qmj_fechar_3d' : 'qmj_ver_3d')}</Botao>
        <Botao variante="primary" onClick={onFechar}>{t('qmj_concluir')}</Botao>
      </div>
      <div className="qmj-corpo">
        <ColunaEsquerda
          projeto={projeto}
          componente={componente}
          etapa={etapa}
          situacao={situacao}
          dimensionamento={dimensionamento}
          onEtapa={(e) => { setEtapa(e); setTela('montagem'); selecionar(null); setMensagem(null); }}
          onCircuito={onCircuito}
          onPeca={(id) => colocou(colocarPeca(store, qid, id))}
          onAlimentar={() => ligar(true)}
        />
        <div className={`qmj-centro${em3d ? ' com-3d' : ''}${em3d && amplo3d ? ' amplo-3d' : ''}`}>
          {tela !== 'montagem' ? (
            <DocumentosQuadro tipo={tela} projeto={projeto} componente={componente} dimensionamento={dimensionamento} onVoltar={() => setTela('montagem')} />
          ) : (
          <EsquemaVista
            esquema={esquema}
            projeto={projeto}
            componente={componente}
            selecao={selecao}
            fioNaMao={fioNaMao}
            compatibilidade={compatibilidade}
            destaque={destaque}
            onTodosOsFios={() => setTodosOsFios((v) => !v)}
            alertas={alertas}
            onBorne={onBorne}
            onSelecionar={selecionar}
            onMoverPeca={(id, trilho, slot) => {
              const r = moverModuloEmpurrandoDoQuadro(store, qid, id, trilho, slot);
              erro(r.ok ? null : r.erro);
              setSelecao({ tipo: 'modulo', id });
            }}
            onSoltarNovo={(dados, trilho, slot) => colocou(dados.catalogoId ? colocarPeca(store, qid, dados.catalogoId, { trilho, slot }) : colocarCircuito(store, qid, dados.circuitoId!, { trilho, slot }))}
          />
          )}
          {em3d && (
            <Suspense fallback={<div className="qmj-3d" />}>
              <Vista3dQuadro projeto={projeto} componente={componente} amplo={amplo3d} onAmplo={() => setAmplo3d((v) => !v)} />
            </Suspense>
          )}
        </div>
        <aside className="qmj-coluna qmj-direita">
          <div className="qmj-rolagem">
          {selecao ? (
            <PainelSelecionado store={store} projeto={projeto} componente={componente} esquema={esquema} selecao={selecao} dimensionamento={dimensionamento} onSelecionar={selecionar} onErro={erro} />
          ) : (
            <PainelEtapa store={store} projeto={projeto} componente={componente} etapa={etapa} esquema={esquema} selecao={selecao} onSelecionar={selecionar} onErro={erro} />
          )}
          <Conferencia itens={itens} nomes={nomes} etapa={etapa} onMostrar={(i) => { setTela('montagem'); mostrar(i); }} />
          </div>
          <div className="qmj-docs">
            <Botao variante="small" aria-pressed={tela === 'etiquetas'} onClick={() => setTela('etiquetas')}>{t('qmj_etiquetas')}</Botao>
            <Botao variante="small" aria-pressed={tela === 'documento'} onClick={() => setTela('documento')}>{t('qmj_diagrama_material')}</Botao>
          </div>
        </aside>
      </div>
    </Janela>
  );
}
