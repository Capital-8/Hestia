/* eslint-disable max-lines -- tela única do criador: galeria, recentes, arquivo e confirmação de descarte no mesmo diálogo. */
import { BIBLIOTECA_BASE, GERADORES_CORTINA, GERADORES_MOVEIS, criarFamiliaCaixaria, lerArquivo, modelosDePartida, type Familia } from '@hestia/model';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { MINIATURA_LG, MINIATURA_SM } from '../miniaturas.ts';
import { Aviso, Botao, CampoTexto, Dica, Lista } from '../kit/index.ts';
import { camadasDaFamilia } from './camadas.ts';
import { copiaParaTipo, familiasDeMoveis, GRUPOS, inferirTipo, modelosDoTipo, pontoDePartida, tipoCriador, tiposCriador, familiaDeMalhaImportada, type TipoCriadorId } from './criadorMoveis.ts';
import { lerRecentesDoNavegador, registrarRecenteNoNavegador, removerRecenteDoNavegador, type RecenteCriador } from './criadorRecentes.ts';
import { miniaturaDaFamilia, type RetanguloMiniatura } from './familiaMiniatura.ts';
import { limparMiniatura3d, miniatura3dDaFamilia, miniatura3dEmCache, temMiniatura3d } from './miniatura3d.ts';
import { texturas3d } from '../../editor/texturas3d.ts';
import { LOTE_INICIAL_GALERIA, proximoLimiteGaleria } from './galeriaLotes.ts';
import { adiarSeHouverEdicoes, executarEscolhaDescarte, normalizarTexto, registrarIdAberto, aberturaNoEditor, type EscolhaDescarte } from './familiaNovo.ts';
import { temEdicoesNaoSalvas, useFamilia } from './familiaStore.ts';
import { importarArquivoParaMalha } from './importarMalhaCorpo.ts';
import { armazenamentoDoNavegador, baixarTexto, guardarModeloNoNavegador, lerMeusModelosDoNavegador, removerModeloDoNavegador } from './meusModelos.ts';
import { importarTextoEmMeus, NOME_ARQUIVO_MEUS_MODELOS, textoDeExportacao } from './meusModelosArquivo.ts';
import { novoIdDeCaixaria, usosNoProjeto } from './familiaProjeto.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { FamiliaAvisoDesfazer } from './FamiliaAvisoDesfazer.tsx';
import { FaixaMeusModelos, type AvisoMeusModelos } from './FamiliaNovoMeus.tsx';
import { Janela } from './FamiliaJanela.tsx';
import './familiaNovo.css';

/*
 * Tela inicial do criador de móveis (0.2.9): "Novo componente" em três colunas — começar por tipo, começar de um
 * modelo (galeria filtrada, com miniaturas) e recentes + abrir arquivo. Um clique abre o MESMO editor com o móvel
 * padrão do tipo; os tipos sem modelo na biblioteca abrem com um corpo simples paramétrico. Sem assistente passo a passo.
 */

type TipoFiltro = 'todos' | 'meus' | TipoCriadorId;

const ICONE_TIPO: Readonly<Record<TipoCriadorId, string>> = {
  armario: 'front',
  guarda_roupa: 'door',
  cozinha: 'layers',
  estante: 'layers',
  painel: 'slab',
  sofa: 'style',
  poltrona: 'style',
  puff: 'cube',
  cama: 'front',
  colchao: 'slab',
  travesseiro: 'cube',
  cabeceira: 'wall',
  cadeira: 'column',
  banqueta: 'column',
  banco: 'column',
  mesa: 'slab',
  branco: 'plus',
  importado: 'open',
};

const corDoRetangulo = (r: RetanguloMiniatura): string => {
  if (r.vazio) return 'var(--fam-fundo)';
  if (r.papel === 'porta' || r.papel === 'frente_gaveta') return 'var(--fam-porta)';
  if (r.papel === 'tampo') return 'var(--fam-tampo)';
  if (r.papel === 'fundo' || r.papel === 'generica') return 'var(--fam-fundo)';
  return 'var(--fam-corpo)';
};

/** Miniatura 3D com o material real (geradores): gerada fora da primeira pintura e refeita quando as texturas chegam. */
function Miniatura3d({ familia, largura, altura, fallback }: { familia: Familia; largura: number; altura: number; fallback: ReturnType<typeof miniaturaDaFamilia> }): ReactElement | null {
  const [url, setUrl] = useState<string | null>(() => miniatura3dEmCache(familia));
  useEffect(() => {
    let vivo = true;
    let timer = 0;
    const gerar = (): void => {
      const u = miniatura3dDaFamilia(familia);
      if (vivo && u !== null) setUrl(u);
    };
    if (miniatura3dEmCache(familia) === null) timer = window.setTimeout(gerar, 0);
    let refazer = 0;
    const solta = texturas3d.aoMudar(() => {
      window.clearTimeout(refazer);
      refazer = window.setTimeout(() => { limparMiniatura3d(familia); gerar(); }, 400);
    });
    return () => { vivo = false; window.clearTimeout(timer); window.clearTimeout(refazer); solta(); };
  }, [familia]);
  if (url === null) {
    return (
      <svg viewBox={`0 0 ${fallback.largura} ${fallback.altura}`} width={largura} height={altura} aria-hidden="true">
        {fallback.retangulos.map((r, i) => (
          <rect key={`${r.papel}-${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={corDoRetangulo(r)} fillOpacity={r.vazio ? 0.28 : 0.92} stroke="var(--line-strong)" strokeWidth={0.5} />
        ))}
      </svg>
    );
  }
  return <img src={url} width={largura} height={altura} alt="" className="fam-criador-miniatura" />;
}

function Miniatura({ familia, largura, altura }: { familia: Familia; largura: number; altura: number }): ReactElement {
  const miniatura = useMemo(() => miniaturaDaFamilia(familia, largura, altura), [familia, largura, altura]);
  const tem3d = temMiniatura3d(familia);
  if (tem3d) return <Miniatura3d familia={familia} largura={largura} altura={altura} fallback={miniatura} />;
  return (
    <svg viewBox={`0 0 ${miniatura.largura} ${miniatura.altura}`} width={largura} height={altura} aria-hidden="true">
      {miniatura.retangulos.map((r, i) => (
        <rect key={`${r.papel}-${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={corDoRetangulo(r)} fillOpacity={r.vazio ? 0.28 : 0.92} stroke="var(--line-strong)" strokeWidth={0.5} />
      ))}
    </svg>
  );
}

/** Cartão da galeria: um clique abre o modelo (cópia editável) no mesmo editor. */
function CartaoModelo({ familia, aoAbrir, aoRemover, rotuloRemover }: { familia: Familia; aoAbrir: () => void; aoRemover?: () => void; rotuloRemover?: string }): ReactElement {
  const { t } = useT();
  const cartao = (
    <button type="button" className="fam-criador-card" onClick={aoAbrir} title={t('cr_modelo_de', { nome: familia.nome })}>
      <span className="fam-criador-card-img"><Miniatura familia={familia} largura={MINIATURA_LG.largura} altura={MINIATURA_LG.altura} /></span>
      <b>{familia.nome}</b>
      <small>{familia.descricao ?? ''}</small>
    </button>
  );
  if (aoRemover === undefined) return cartao;
  return (
    <div className="fam-criador-card-wrap">
      {cartao}
      <span className="fam-criador-card-x">
        <Botao variante="icon" icone="close" aria-label={rotuloRemover ?? 'Excluir modelo'} title={rotuloRemover ?? 'Excluir modelo'} onClick={aoRemover} />
      </span>
    </div>
  );
}

function RecenteLinha({ recente, aoAbrir, aoRemover }: { recente: RecenteCriador; aoAbrir: () => void; aoRemover: () => void }): ReactElement {
  const { t } = useT();
  const tipo = tipoCriador(recente.tipo);
  return (
    <li className="fam-criador-recente">
      <button type="button" className="fam-criador-recente-abrir" onClick={aoAbrir} title={t('cr_modelo_de', { nome: recente.familia.nome })}>
        <Miniatura familia={recente.familia} largura={MINIATURA_SM.largura} altura={MINIATURA_SM.altura} />
        <span className="fam-criador-recente-txt">
          <b>{recente.familia.nome}</b>
          {tipo !== undefined && <small>{t(tipo.rotulo)}</small>}
        </span>
      </button>
      <Botao variante="icon" icone="close" aria-label={t('cr_remover_recente')} title={t('cr_remover_recente')} onClick={aoRemover} />
    </li>
  );
}

export interface ConfirmacaoDescarteProps {
  titulo: string;
  pergunta: string;
  rotuloSalvar: string;
  rotuloDescartar: string;
  rotuloCancelar: string;
  aoSalvar: () => void;
  aoDescartar: () => void;
  aoCancelar: () => void;
}

/** Aviso de edições não salvas ao abrir outro móvel: Salvar, Descartar ou Cancelar (só o kit). */
export function ConfirmacaoDescarte({ titulo, pergunta, rotuloSalvar, rotuloDescartar, rotuloCancelar, aoSalvar, aoDescartar, aoCancelar }: ConfirmacaoDescarteProps): ReactElement {
  return (
    <div className="fam-criador-col fam-criador-confirmar" role="alertdialog" aria-label={titulo}>
      <h3>{titulo}</h3>
      <Aviso nivel="aviso">{pergunta}</Aviso>
      <div className="fam-criador-acoes">
        <Botao variante="primary" onClick={aoSalvar}>{rotuloSalvar}</Botao>
        <Botao variante="danger" onClick={aoDescartar}>{rotuloDescartar}</Botao>
        <Botao onClick={aoCancelar}>{rotuloCancelar}</Botao>
      </div>
    </div>
  );
}

/**
 * Abre a família no MESMO editor de famílias, com a aba principal do tipo e a primeira forma/peça selecionada. Caixaria
 * abre sem espaço selecionado (medidas do móvel visíveis na camada Caixa); gerador abre sem peça (painel das Opções).
 */
function abrirNoEditor(familia: Familia, tipo: TipoCriadorId | null): void {
  if (tipo !== null) familia.criadorTipo = tipo;
  registrarIdAberto(familia.id);
  const estado = useFamilia.getState();
  estado.novaFamilia(familia);
  const abertura = aberturaNoEditor(familia);
  const camadas = camadasDaFamilia(familia.categoria, familia.criadorTipo);
  estado.set({ dialogo: null, vista: '3d', modo3d: 'selecionar', vaosMarcados: [], vaoSel: abertura.vaoSel, camadaAtiva: camadas[0]!, alvoSelecao: 'peca' });
  estado.selecionarPeca(abertura.peca);
}

export function FamiliaNovo(): ReactElement {
  const { t } = useT();
  const escolhendoTipo = useFamilia((x) => x.escolhendoTipo);
  const [filtro, setFiltro] = useState<TipoFiltro>('todos');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [recentes, setRecentes] = useState<RecenteCriador[]>(() => lerRecentesDoNavegador());
  const [meus, setMeus] = useState<Familia[]>(() => lerMeusModelosDoNavegador());
  const [pedido, setPedido] = useState<{ id: string; usados: number } | null>(null);
  const [avisoMeus, setAvisoMeus] = useState<AvisoMeusModelos | null>(null);
  const [pendente, setPendente] = useState<{ acao: () => void } | null>(null);
  const [limite, setLimite] = useState(LOTE_INICIAL_GALERIA);
  const arquivoRef = useRef<HTMLInputElement | null>(null);
  const modelo3dRef = useRef<HTMLInputElement | null>(null);

  const todas = useMemo(() => {
    const mapa = new Map<string, Familia>();
    for (const f of [...meus, ...modelosDePartida(), ...BIBLIOTECA_BASE, ...GERADORES_MOVEIS, ...GERADORES_CORTINA]) {
      if (!mapa.has(f.id) && familiasDeMoveis([f]).length > 0) mapa.set(f.id, f);
    }
    return [...mapa.values()];
  }, [meus]);

  const termos = useMemo(() => normalizarTexto(busca).split(/\s+/).filter((x) => x !== ''), [busca]);
  const lista = useMemo(() => {
    const base = filtro === 'meus' ? meus : filtro === 'todos' ? todas : modelosDoTipo(filtro, todas);
    return base.filter((f) => {
      if (termos.length === 0) return true;
      const texto = normalizarTexto(`${f.nome} ${f.descricao ?? ''}`);
      return termos.every((x) => texto.includes(x));
    });
  }, [filtro, meus, todas, termos]);

  // A galeria abre com poucos cartões e completa em tempo ocioso: a primeira pintura não resolve centenas de miniaturas.
  useEffect(() => {
    setLimite(LOTE_INICIAL_GALERIA);
  }, [filtro, busca]);
  useEffect(() => {
    if (limite >= lista.length) return undefined;
    let cancelado = false;
    let timer = 0;
    const agendar = (): void => {
      if (cancelado) return;
      setLimite((atual) => proximoLimiteGaleria(atual, lista.length));
    };
    const janela = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
    if (typeof janela.requestIdleCallback === 'function') janela.requestIdleCallback(agendar, { timeout: 500 });
    else timer = window.setTimeout(agendar, 16);
    return () => {
      cancelado = true;
      if (timer !== 0) window.clearTimeout(timer);
    };
  }, [limite, lista.length]);
  const visiveis = lista.slice(0, limite);

  const opcoesFiltro = useMemo(() => [
    { valor: 'todos', rotulo: t('cr_modelo_todos') },
    { valor: 'meus', rotulo: t('cr_modelo_meus') },
    ...tiposCriador().filter((tipo) => tipo.grupo !== 'livre').map((tipo) => ({ valor: tipo.id, rotulo: t(tipo.rotulo) })),
  ], [t]);

  /** Se o móvel atual tem edições não salvas, pergunta antes de descartar; senão executa a ação na hora. */
  const comDescarte = (acao: () => void): void => {
    const adiada = adiarSeHouverEdicoes(temEdicoesNaoSalvas(), acao);
    if (adiada !== null) setPendente({ acao: adiada });
  };

  const abrir = (familia: Familia, tipo: TipoCriadorId | null): void => {
    comDescarte(() => {
      setErro(null);
      abrirNoEditor(familia, tipo);
      setRecentes(registrarRecenteNoNavegador(familia, tipo));
    });
  };

  const salvarAntesDeAbrir = (): void => {
    const atual = useFamilia.getState().familia();
    setMeus(guardarModeloNoNavegador(atual));
    setRecentes(registrarRecenteNoNavegador(atual, atual.criadorTipo ?? null));
  };

  const descartarPendente = (): void => {
    const pedidoAberto = pendente;
    setPendente(null);
    if (pedidoAberto === null) return;
    setErro(null);
    pedidoAberto.acao();
  };

  const escolherDescarte = (escolha: EscolhaDescarte): void => {
    executarEscolhaDescarte(escolha, salvarAntesDeAbrir, descartarPendente, () => setPendente(null));
  };

  const abrirTipo = (id: TipoCriadorId): void => {
    const info = tipoCriador(id);
    if (info === undefined) return;
    if (id === 'importado') {
      modelo3dRef.current?.click();
      return;
    }
    abrir(pontoDePartida(id, { nome: t(info.rotulo) }), id);
  };

  const abrirModelo = (familia: Familia): void => {
    const doFiltro = filtro !== 'todos' && filtro !== 'meus' ? filtro : null;
    abrir(copiaParaTipo(familia, doFiltro ?? inferirTipo(familia)), doFiltro ?? inferirTipo(familia));
  };

  const abrirRecente = (recente: RecenteCriador): void => {
    const tipo = tipoCriador(recente.tipo)?.id ?? inferirTipo(recente.familia);
    abrir(structuredClone(recente.familia), tipo);
  };

  const removerRecente = (id: string): void => {
    setRecentes(removerRecenteDoNavegador(id));
  };

  const abrirArquivo = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    try {
      const resultado = lerArquivo(await arquivo.text());
      const familia = resultado.familias[0];
      if (familia === undefined) {
        setErro(t('cr_arquivo_vazio'));
        return;
      }
      abrir(familia, inferirTipo(familia));
    } catch (falha) {
      setErro(t('cr_arquivo_erro', { motivo: falha instanceof Error ? falha.message : t('cr_arquivo_vazio') }));
    }
  };

  const importar3d = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    const forma = await importarArquivoParaMalha(arquivo);
    if (typeof forma === 'string') {
      setErro(t('cr_importar_3d_erro', { motivo: forma }));
      return;
    }
    const nome = arquivo.name.replace(/\.[^.]+$/, '') || t('cr_tipo_importado');
    abrir(familiaDeMalhaImportada(forma, nome), 'importado');
  };

  const criarCaixariaDoZero = (): void => {
    comDescarte(() => {
      setErro(null);
      const nova = criarFamiliaCaixaria({ nome: 'Móvel modulado', id: novoIdDeCaixaria() });
      const estado = useFamilia.getState();
      estado.novaFamilia(nova);
      estado.selecionarPeca(null);
      estado.set({ dialogo: null, modo3d: 'prateleira', vista: '3d', vaoSel: nova.caixaria?.raiz.id ?? null });
    });
  };

  /** Baixa "Meus modelos" inteiro no arquivo `hestia-familia` (mesmo formato de Abrir e salvar). */
  const exportarMeus = (): void => {
    const texto = textoDeExportacao(meus);
    if (texto === null) {
      setAvisoMeus({ texto: t('fam_meus_nada_exportar'), erro: true });
      return;
    }
    baixarTexto(NOME_ARQUIVO_MEUS_MODELOS, texto);
    setAvisoMeus({ texto: t('fam_meus_exportado', { n: meus.length, nome: NOME_ARQUIVO_MEUS_MODELOS }), erro: false });
  };

  /** Importa um arquivo `hestia-familia` em "Meus modelos": valida, mescla por id (nunca duplica) e relata o que entrou. */
  const importarMeus = async (arquivo: File): Promise<void> => {
    setAvisoMeus(null);
    const storage = armazenamentoDoNavegador();
    if (storage === null) {
      setAvisoMeus({ texto: t('fam_meus_sem_armazenamento'), erro: true });
      return;
    }
    const resultado = importarTextoEmMeus(storage, await arquivo.text());
    if (!resultado.ok) {
      const motivo = resultado.motivo === 'invalido' ? (resultado.detalhe ?? t('fam_meus_nenhum')) : t('fam_meus_nenhum');
      setAvisoMeus({ texto: resultado.motivo === 'armazenamento' ? t('fam_meus_sem_armazenamento') : t('fam_meus_erro_importar', { motivo }), erro: true });
      return;
    }
    setMeus(resultado.lista);
    const partes = [t('fam_meus_importado', { n: resultado.guardadas })];
    if (resultado.ignoradas.length > 0) {
      const motivos = resultado.ignoradas.map((i) => `${i.nome} (${i.motivo})`).join('; ');
      partes.push(t('fam_meus_ignorados', { n: resultado.ignoradas.length, motivos }));
    }
    setAvisoMeus({ texto: partes.join(' '), erro: false });
  };

  /** Remove direto de "Meus modelos"; a faixa oferece Desfazer por 8 s (a cópia volta ao fim da lista). */
  const remover = (familia: Familia): void => {
    const copia = structuredClone(familia);
    setMeus(removerModeloDoNavegador(copia.id));
    setPedido(null);
    useAvisoDesfazer.getState().mostrar(`Modelo “${copia.nome}” removido.`, () => setMeus(guardarModeloNoNavegador(copia)), 8000);
  };

  /** × de "Meus modelos": sem uso no projeto remove na hora; em uso, o primeiro clique pede o segundo no próprio botão. */
  const pedirRemocao = (familia: Familia): void => {
    const usados = usosNoProjeto(familia.id);
    if (usados >= 1 && pedido?.id !== familia.id) {
      setPedido({ id: familia.id, usados });
      return;
    }
    remover(familia);
  };

  return (
    <Janela
      titulo={t('cr_titulo')}
      larga
      aoFechar={escolhendoTipo ? () => useFamilia.getState().ocultar() : undefined}
      rodape={pendente === null ? <Botao onClick={criarCaixariaDoZero}>{t('cr_caixaria_zero')}</Botao> : undefined}
    >
      {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
      {pendente !== null ? (
        <ConfirmacaoDescarte
          titulo={t('cr_descartar_titulo')}
          pergunta={t('cr_descartar_pergunta', { nome: useFamilia.getState().familia().nome })}
          rotuloSalvar={t('cr_descartar_salvar')}
          rotuloDescartar={t('cr_descartar_descartar')}
          rotuloCancelar={t('cr_descartar_cancelar')}
          aoSalvar={() => escolherDescarte('salvar')}
          aoDescartar={() => escolherDescarte('descartar')}
          aoCancelar={() => escolherDescarte('cancelar')}
        />
      ) : (
      <div className="fam-criador-grid">
        <section className="fam-criador-col" aria-label={t('cr_col_tipo')}>
          <h3>{t('cr_col_tipo')}</h3>
          <div className="fam-criador-scroll">
            {GRUPOS.map((grupo) => (
              <div key={grupo.id} className="fam-criador-grupo">
                <div className="fam-criador-grupo-t">{t(grupo.rotulo)}</div>
                <div className="fam-criador-tipos">
                  {grupo.tipos.map((id) => {
                    const tipo = tipoCriador(id);
                    if (tipo === undefined) return null;
                    return (
                      <button key={id} type="button" className="fam-criador-tipo" onClick={() => abrirTipo(id)} title={t(tipo.rotulo)}>
                        <Icon name={ICONE_TIPO[id]} size={18} />
                        <span>{t(tipo.rotulo)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <input ref={arquivoRef} type="file" accept=".json,application/json" hidden aria-label={t('cr_abrir_arquivo')} onChange={(e) => { void abrirArquivo(e); }} />
          <input ref={modelo3dRef} type="file" accept=".glb,.gltf,.obj,.skp" hidden aria-label={t('cr_importar_3d')} onChange={(e) => { void importar3d(e); }} />
        </section>

        <section className="fam-criador-col" aria-label={t('cr_col_modelo')}>
          <h3>{t('cr_col_modelo')}</h3>
          <div className="fam-criador-filtro">
            <Lista value={filtro} opcoes={opcoesFiltro} ariaLabel={t('cr_tipo_filtro')} onChange={(v) => setFiltro(v as TipoFiltro)} />
            <CampoTexto value={busca} onCommit={setBusca} onChange={setBusca} placeholder={t('cr_modelo_busca')} ariaLabel={t('cr_modelo_busca')} />
          </div>
          {filtro === 'meus' && <FaixaMeusModelos aviso={avisoMeus} aoExportar={exportarMeus} aoImportar={(arquivo) => { void importarMeus(arquivo); }} />}
          <div className="fam-criador-contagem">{t('cr_modelo_contagem', { n: lista.length })}</div>
          <FamiliaAvisoDesfazer />
          <div className="fam-criador-scroll">
            {lista.length === 0 ? (
              <Dica>{t('cr_modelo_vazio')}</Dica>
            ) : (
              <div className="fam-criador-galeria">
                {visiveis.map((f) => (
                  <CartaoModelo
                    key={f.id}
                    familia={f}
                    aoAbrir={() => abrirModelo(f)}
                    aoRemover={filtro === 'meus' ? () => pedirRemocao(f) : undefined}
                    rotuloRemover={filtro === 'meus' && pedido?.id === f.id ? `Excluir (${pedido.usados} em uso)` : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="fam-criador-col" aria-label={t('cr_col_recentes')}>
          <h3>{t('cr_col_recentes')}</h3>
          <div className="fam-criador-acoes">
            <Botao onClick={() => arquivoRef.current?.click()} title={t('cr_abrir_arquivo_dica')}>{t('cr_abrir_arquivo')}</Botao>
            <Botao onClick={() => modelo3dRef.current?.click()} title={t('cr_importar_3d_dica')}>{t('cr_importar_3d')}</Botao>
          </div>
          {recentes[0] !== undefined && (
            <Botao onClick={() => abrirRecente(recentes[0]!)} title={t('cr_continuar_dica', { nome: recentes[0].familia.nome })}>
              {t('cr_continuar_ultimo', { nome: recentes[0].familia.nome })}
            </Botao>
          )}
          <Dica>{t('cr_recentes_dica')}</Dica>
          <div className="fam-criador-scroll">
            {recentes.length === 0 ? (
              <Dica>{t('cr_recentes_vazio')}</Dica>
            ) : (
              <ul className="fam-criador-recentes">
                {recentes.map((r) => (
                  <RecenteLinha
                    key={r.familia.id}
                    recente={r}
                    aoAbrir={() => abrirRecente(r)}
                    aoRemover={() => removerRecente(r.familia.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
      )}
    </Janela>
  );
}
