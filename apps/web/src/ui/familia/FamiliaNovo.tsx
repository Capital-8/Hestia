import { criarFamiliaCaixaria, temOpcoesDeMovel, exportarFamilias, modelosDePartida, lerArquivo, serializar, type Familia, type ResultadoImportacao } from '@hestia/model';
import { useEffect, useMemo, useState, type ChangeEvent, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { FamiliaAvisoDesfazer } from './FamiliaAvisoDesfazer.tsx';
import { FamiliaNovoCartao } from './FamiliaNovoCartao.tsx';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { agruparPorDisciplina, CATEGORIAS, criarCopiaDeFamilia, DISCIPLINAS_GALERIA, disciplinaDaFamilia, ehModeloDeCaixaria, FAMILIAS_GALERIA, filtrarFamilias, fonteDaGaleria, type CategoriaGaleria, type DisciplinaGaleria } from './familiaNovo.ts';
import { novoIdDeCaixaria, usosNoProjeto } from './familiaProjeto.ts';
import { modelosBase, type ChaveModelo } from './modelosBase.ts';
import { LOTE_INICIAL_GALERIA, proximoLimiteGaleria } from './galeriaLotes.ts';
import { useFamilia } from './familiaStore.ts';
import { Janela } from './FamiliaJanela.tsx';
import { armazenamentoDoNavegador, baixarTexto, guardarModeloNoNavegador, lerMeusModelos, lerMeusModelosDoNavegador, mesclarMeusModelos, removerModeloDoNavegador } from './meusModelos.ts';
import './familiaNovo.css';

/** Diálogo "Novo módulo": árvore de categorias, busca e galeria da biblioteca base (mais "Meus modelos"). */

function contarPorCategoria(familias: readonly Familia[]): Record<CategoriaGaleria, number> {
  const contagem: Partial<Record<CategoriaGaleria, number>> = { todas: familias.length, meus: 0 };
  for (const f of familias) contagem[f.categoria] = (contagem[f.categoria] ?? 0) + 1;
  return contagem as Record<CategoriaGaleria, number>;
}

/** Chave de rótulo de cada disciplina do filtro (o `t` precisa de uma chave literal). */
const ROTULO_DISCIPLINA: Record<string, ChaveModelo> = {
  arquitetura: 'galeria_disc_arquitetura',
  hidrossanitario: 'galeria_disc_hidrossanitario',
  eletrico: 'galeria_disc_eletrico',
  hvac: 'galeria_disc_hvac',
  estrutura: 'galeria_disc_estrutura',
};

function contarPorDisciplina(familias: readonly Familia[]): Record<string, number> {
  const contagem: Record<string, number> = {};
  for (const f of familias) contagem[disciplinaDaFamilia(f)] = (contagem[disciplinaDaFamilia(f)] ?? 0) + 1;
  return contagem;
}

export function FamiliaNovo(): ReactElement {
  const [categoria, setCategoria] = useState<CategoriaGaleria>('todas');
  const [disciplina, setDisciplina] = useState<DisciplinaGaleria>('todas');
  const [busca, setBusca] = useState('');
  const [meus, setMeus] = useState<Familia[]>(() => lerMeusModelosDoNavegador());
  const [sel, setSel] = useState<string | null>(null);
  /** Remoção de família em uso no projeto: o primeiro clique no × só troca o rótulo; o segundo apaga. */
  const [pedido, setPedido] = useState<{ id: string; usados: number } | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const { t } = useT();

  const partidas = useMemo(() => modelosDePartida(), []);
  /** Modelos-base primeiro, depois a biblioteca; a ordem final agrupa por disciplina. */
  const galeria = useMemo(() => agruparPorDisciplina([...modelosBase(t), ...FAMILIAS_GALERIA]), [t]);
  const contagem = useMemo(() => {
    const c = contarPorCategoria(galeria);
    return { ...c, todas: (c.todas ?? 0) + partidas.length, marcenaria: (c.marcenaria ?? 0) + partidas.length, partida: partidas.length, meus: meus.length };
  }, [galeria, meus.length, partidas.length]);
  const contagemDisciplina = useMemo(() => contarPorDisciplina([...partidas, ...galeria]), [partidas, galeria]);
  const fonte = useMemo(() => fonteDaGaleria(categoria, galeria, partidas, meus), [categoria, galeria, partidas, meus]);
  const lista = useMemo(() => filtrarFamilias(fonte, categoria, busca, disciplina), [fonte, categoria, busca, disciplina]);
  // A galeria abre com poucos cartões e completa em tempo ocioso: a primeira pintura não resolve centenas de miniaturas.
  const chaveFiltro = `${categoria}|${disciplina}|${busca}`;
  const [limite, setLimite] = useState(LOTE_INICIAL_GALERIA);
  useEffect(() => {
    setLimite(LOTE_INICIAL_GALERIA);
  }, [chaveFiltro]);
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
  const selecionada = lista.find((f) => f.id === sel) ?? null;

  const escolherCategoria = (id: CategoriaGaleria): void => {
    setCategoria(id);
    setSel(null);
    setPedido(null);
    setAviso(null);
  };

  /** Baixa "Meus modelos" inteiro num arquivo `hestia-familia` (o mesmo formato de Abrir e salvar). */
  const exportar = (): void => {
    if (meus.length === 0) {
      setAviso({ texto: t('fam_meus_nada_exportar'), erro: true });
      return;
    }
    const nome = 'meus-modelos.hestia-familia.json';
    baixarTexto(nome, serializar(exportarFamilias(meus)));
    setAviso({ texto: t('fam_meus_exportado', { n: meus.length, nome }), erro: false });
  };

  /** Lê um arquivo `hestia-familia` e guarda as famílias válidas em "Meus modelos"; só lê dados, nunca executa nada. */
  const importar = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;
    let resultado: ResultadoImportacao;
    try {
      resultado = lerArquivo(await arquivo.text());
    } catch (falha) {
      setAviso({ texto: t('fam_meus_erro_importar', { motivo: falha instanceof Error ? falha.message : t('fam_meus_nenhum') }), erro: true });
      return;
    }
    if (resultado.familias.length === 0) {
      setAviso({ texto: t('fam_meus_erro_importar', { motivo: t('fam_meus_nenhum') }), erro: true });
      return;
    }
    const storage = armazenamentoDoNavegador();
    if (storage === null) {
      setAviso({ texto: t('fam_meus_sem_armazenamento'), erro: true });
      return;
    }
    mesclarMeusModelos(storage, resultado.familias);
    const salvos = lerMeusModelos(storage);
    setMeus(salvos);
    if (salvos.length === 0) {
      setAviso({ texto: t('fam_meus_sem_armazenamento'), erro: true });
      return;
    }
    const guardadas = resultado.familias.filter((f) => salvos.some((x) => x.id === f.id)).length;
    const partes = [t('fam_meus_importado', { n: guardadas })];
    if (resultado.ignoradas.length > 0) {
      const motivos = resultado.ignoradas.map((i) => `${i.nome} (${i.motivo})`).join('; ');
      partes.push(t('fam_meus_ignorados', { n: resultado.ignoradas.length, motivos }));
    }
    setAviso({ texto: partes.join(' '), erro: false });
  };

  const criarFamilia = (familia: Familia | null): void => {
    if (familia === null) return;
    const nova = criarCopiaDeFamilia(familia);
    const estado = useFamilia.getState();
    estado.novaFamilia(nova);
    if (ehModeloDeCaixaria(nova)) {
      estado.selecionarPeca(null);
      estado.set({ dialogo: null, modo3d: 'selecionar', vista: '3d', vaoSel: nova.caixaria?.raiz.id ?? null });
      return;
    }
    // Gerador de móvel abre sem peça selecionada: o painel mostra as Opções do móvel logo de cara.
    estado.selecionarPeca(temOpcoesDeMovel(nova) ? null : (nova.pecas[0]?.id ?? null));
    estado.set({ dialogo: null });
  };

  const criar = (): void => criarFamilia(selecionada);

  const criarCaixariaDoZero = (): void => {
    const nova = criarFamiliaCaixaria({ nome: 'Móvel modulado', id: novoIdDeCaixaria() });
    const estado = useFamilia.getState();
    estado.novaFamilia(nova);
    estado.selecionarPeca(null);
    estado.set({ dialogo: null, modo3d: 'prateleira', vista: '3d', vaoSel: nova.caixaria?.raiz.id ?? null });
  };

  /** Remove direto de "Meus modelos"; a faixa oferece Desfazer por 8 s (a cópia volta ao fim da lista). */
  const remover = (familia: Familia): void => {
    const copia = structuredClone(familia);
    setMeus(removerModeloDoNavegador(copia.id));
    setPedido(null);
    if (sel === copia.id) setSel(null);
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
      titulo="Novo ▸ Família ▸ Escolha o modelo"
      larga
      aoOk={criar}
      rotuloOk={t('mov_criar')}
      okDesabilitado={selecionada === null}
      rodape={
        <>
          <button type="button" className="fam-bt" onClick={criarCaixariaDoZero}>Criar caixaria do zero</button>
          <span className="fam-mut">{selecionada === null ? 'Escolha um modelo da galeria' : (selecionada.id.startsWith('fam_partida_') ? t('famf_partida_dica') : `Cópia de “${selecionada.nome}”`)}</span>
        </>
      }
    >
      <div className="fam-novo-grid">
        <ul className="fam-tree fam-novo-categorias">
          <li className="h">Biblioteca</li>
          <li className={categoria === 'todas' ? 'sel' : ''}>
            <button type="button" onClick={() => escolherCategoria('todas')}>Todas <span className="fam-novo-cont">{contagem.todas}</span></button>
          </li>
          {CATEGORIAS.map((c) => (
            <li key={c.id} className={categoria === c.id ? 'sel' : ''}>
              <button type="button" onClick={() => escolherCategoria(c.id)}>{c.id === 'partida' ? t('famf_cat_partida') : c.rotulo} <span className="fam-novo-cont">{contagem[c.id] ?? 0}</span></button>
            </li>
          ))}
        </ul>
        <div className="fam-novo-main">
          <div className="fam-novo-busca" role="group" aria-label={t('galeria_disc_titulo')}>
            <button type="button" className={`fam-bt${disciplina === 'todas' ? ' pri' : ''}`} aria-pressed={disciplina === 'todas'} onClick={() => setDisciplina('todas')}>
              {t('galeria_disc_todas')} <span className="fam-novo-cont">{galeria.length}</span>
            </button>
            {DISCIPLINAS_GALERIA.map((d) => (
              <button key={d} type="button" className={`fam-bt${disciplina === d ? ' pri' : ''}`} aria-pressed={disciplina === d} onClick={() => setDisciplina(d)}>
                {t(ROTULO_DISCIPLINA[d] ?? 'galeria_disc_todas')} <span className="fam-novo-cont">{contagemDisciplina[d] ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="fam-novo-busca">
            <input
              className="fam-f"
              type="search"
              value={busca}
              placeholder="Buscar por nome ou descrição"
              aria-label="Buscar modelos"
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          {categoria === 'meus' && (
            <div className="fam-meus-acoes">
              <button type="button" className="fam-bt" title={t('fam_meus_exportar_dica')} onClick={exportar}>{t('fam_meus_exportar')}</button>
              <label className="fam-bt" title={t('fam_meus_importar_dica')}>
                {t('fam_meus_importar')}
                <input type="file" accept=".json,application/json" hidden aria-label={t('fam_meus_importar')} onChange={(e) => { void importar(e); }} />
              </label>
              {aviso !== null && (
                <span className={`fam-msg${aviso.erro ? ' erro' : ''}`} role={aviso.erro ? 'alert' : 'status'}>{aviso.texto}</span>
              )}
            </div>
          )}
          <FamiliaAvisoDesfazer />
          <div className="fam-gal-scroll">
            {lista.length === 0 ? (
              <div className="fam-hint">
                {categoria === 'meus'
                  ? 'Nenhum modelo guardado ainda. Use “Guardar em Meus modelos” em Abrir e salvar.'
                  : 'Nenhum modelo encontrado com essa busca.'}
              </div>
            ) : (
              <div className="fam-gal">
                {visiveis.map((f) => (
                  <FamiliaNovoCartao
                    key={f.id}
                    familia={f}
                    selecionada={f.id === sel}
                    onSelecionar={() => setSel(f.id)}
                    onCriar={() => criarFamilia(f)}
                    onRemover={categoria === 'meus' ? () => pedirRemocao(f) : undefined}
                    rotuloRemover={categoria === 'meus' && pedido?.id === f.id ? `Excluir (${pedido.usados} em uso)` : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Janela>
  );
}
