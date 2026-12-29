/* eslint-disable max-lines -- paleta de móveis com grade virtual, miniaturas e busca no mesmo componente. */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactElement, type RefObject } from 'react';
import type { Familia } from '@hestia/model';
import { create } from 'zustand';
import { useProject } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useFamilia } from './familia/familiaStore.ts';
import { FAMILIAS_GALERIA } from './familia/familiaNovo.ts';
import { usuarioEmGesto } from '../editor/atividadeUsuario.ts';
import { aquecerBibliotecaEmLotes, desenharMiniatura } from './familia/preaquecerGaleria.ts';
import { criarFilaMiniaturas, type AgendadorMiniaturas } from './familia/filaMiniaturas.ts';
import { ALTURA_CARTAO, ESPACO_CARTAO, calcularJanelaGrade, colunasDaGrade, posicaoDoItem } from './familia/gradeVirtual.ts';
import { tm } from './moveisTextos.ts';
import { Icon } from './Icon.tsx';
import { miniatura3dDaFamilia, miniatura3dEmCache, temMiniatura3d } from './familia/miniatura3d.ts';
import { miniaturaDaFamilia, miniaturaDaFamiliaEmCache, type RetanguloMiniatura } from './familia/familiaMiniatura.ts';
import { informacoesDaFamilia } from './informacoesTipo.ts';
import { MINIATURA_LG } from './miniaturas.ts';
import { ehFamiliaMep, inscreverSilhuetasMep, silhuetaMep, silhuetaMepEmCache, versaoSilhuetasMep } from './miniaturaMep.ts';
import { ABAS_PALETA, filtrarItensDaPaleta, montarItensDaPaleta, type CategoriaPaleta, type FiltroPaleta, type ItemPaleta } from './paletaMoveis.ts';
import {
  cancelarInsercaoBloco,
  confirmarInsercaoBloco,
  iniciarInsercaoBloco,
  useInsercaoBloco,
} from './viewport/inserirBloco.ts';
import './paletaMoveis.css';

/** Atraso da busca: a caixa de texto responde na hora e o filtro só corre quando a pessoa para de digitar (ficha h-busca). */
const ATRASO_BUSCA_MS = 40;

/** Tempo de quietude antes de desenhar a miniatura de um cartão: digitar/rolar nunca espera uma família pesada. */
const QUIETUDE_MINIATURA_MS = 600;

let ultimaInteracaoBiblioteca = 0;

/** Marca interação na Biblioteca (abrir, digitar, rolar): os desenhos em segundo plano esperam a pessoa parar. */
function marcarInteracaoBiblioteca(): void {
  ultimaInteracaoBiblioteca = performance.now();
}

const agendadorMiniaturas: AgendadorMiniaturas = {
  adiar(ms, tarefa) {
    const id = setTimeout(tarefa, ms);
    return () => clearTimeout(id);
  },
  ocioso(tarefa) {
    const w = typeof window === 'undefined'
      ? null
      : (window as Window & {
          requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number;
          cancelIdleCallback?: (n: number) => void;
        });
    if (w && typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => tarefa(), { timeout: 800 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = setTimeout(tarefa, 16);
    return () => clearTimeout(id);
  },
};

/** Fila única da Biblioteca: no máximo uma miniatura por tempo ocioso, depois da quietude (ver `filaMiniaturas.ts`). */
const filaMiniaturas = criarFilaMiniaturas({
  agendador: agendadorMiniaturas,
  agora: () => performance.now(),
  ultimaInteracao: () => ultimaInteracaoBiblioteca,
  quietudeMs: QUIETUDE_MINIATURA_MS,
});

/** Agenda o desenho de uma miniatura para o tempo ocioso, depois da quietude; devolve o cancelamento. */
function agendarMiniatura(tarefa: () => void): () => void {
  return filaMiniaturas.enfileirar(tarefa);
}

/** Quietude (ms sem clique, tecla ou roda) que o pré-aquecimento da galeria espera antes de cada família. */
const QUIETUDE_PREAQUECIMENTO_MS = 1500;

/**
 * Agenda ocioso do pré-aquecimento da galeria (fora do tempo de uso da Biblioteca). Cada família pode custar até ~180 ms numa
 * tarefa só, então ele nunca roda no meio do trabalho da pessoa (ferramenta, seleção, abrir um painel): se houve gesto há menos
 * de `QUIETUDE_PREAQUECIMENTO_MS`, a tarefa é adiada. O `timeout` do `requestIdleCallback` deixava o aquecimento rodar mesmo
 * com a pessoa ocupada, e era uma fonte de travadas aleatórias.
 */
function agendarOciosoGaleria(tarefa: () => void): void {
  const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number };
  const rodar = (): void => {
    if (usuarioEmGesto(QUIETUDE_PREAQUECIMENTO_MS)) {
      window.setTimeout(agendar, QUIETUDE_PREAQUECIMENTO_MS / 3);
      return;
    }
    tarefa();
  };
  const agendar = (): void => {
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(rodar, { timeout: 5000 });
    else window.setTimeout(rodar, 300);
  };
  agendar();
}

/** Valor que só acompanha `valor` depois de `atrasoMs` sem mudanças (debounce da busca). */
function useValorComAtraso<T>(valor: T, atrasoMs: number): T {
  const [adiado, setAdiado] = useState(valor);
  useEffect(() => {
    if (adiado === valor) return undefined;
    const tempo = setTimeout(() => setAdiado(valor), atrasoMs);
    return () => clearTimeout(tempo);
  }, [valor, adiado, atrasoMs]);
  return adiado;
}

/** Emblema de cada grupo de sistema na aba da paleta (16 px, à esquerda do rótulo). */
const ICONE_GRUPO_ABA: Partial<Record<string, string>> = {
  'grupo:hidraulica': 'mepAguaFria',
  'grupo:eletrico': 'mepEletrico',
  'grupo:hvac': 'mepHvac',
  'grupo:estrutura': 'mepEstrutura',
};

/*
 * Paleta de móveis (F3-biblioteca): janela flutuante aberta pelo botão "Biblioteca" da faixa.
 * Ao clicar ou arrastar um cartão para a planta ou 3D, o módulo real entra em inserção ao vivo
 * com encaixe magnético em paredes e vizinhos (R gira 90°, Alt solta encaixe, Esc cancela).
 */

interface PaletaState {
  aberta: boolean;
  /** Aba a mostrar ao abrir pela faixa (ex.: o grupo Hidráulica); `null` mantém a que a pessoa deixou. */
  abaPedida: { aba: CategoriaPaleta; filtro?: FiltroPaleta | null; n: number } | null;
  /** Abre a paleta já na aba pedida (botões das abas Sistemas, Aço e Estrutura), opcionalmente filtrada por família. */
  abrirEm: (aba: CategoriaPaleta, filtro?: FiltroPaleta) => void;
  abrir: () => void;
  fechar: () => void;
  alternar: () => void;
}

export const usePaletaMoveis = create<PaletaState>((set) => ({
  aberta: false,
  abaPedida: null,
  abrirEm: (aba, filtro) => set((s) => ({ aberta: true, abaPedida: { aba, ...(filtro ? { filtro } : {}), n: (s.abaPedida?.n ?? 0) + 1 } })),
  abrir: () => set({ aberta: true }),
  fechar: () => set({ aberta: false }),
  alternar: () => set((s) => ({ aberta: !s.aberta })),
}));

/** Janela flutuante com posição inicial à esquerda do canvas. */
const POSICAO_INICIAL = { x: 24, y: 116 };

const CHAVE_ABA: Record<string, keyof Dict> = {
  todas: 'mov_cat_todas',
  marcenaria: 'mov_cat_marcenaria',
  mobiliario: 'mov_cat_mobiliario',
  decoracao: 'mov_cat_decoracao',
  loucas: 'mov_cat_loucas',
  equipamento: 'mov_cat_equipamento',
  generico: 'mov_cat_generico',
  iluminacao: 'mov_cat_iluminacao',
};

/** Rótulo da aba no idioma ativo; a categoria sem chave cai no rótulo PT da lista. */
const rotuloDaAba = (id: string, rotulo: string): string => {
  const chave = CHAVE_ABA[id];
  return chave ? tm(chave) : rotulo;
};

function corDoRetangulo(r: RetanguloMiniatura): string {
  if (r.vazio) return 'var(--fam-fundo)';
  if (r.papel === 'porta' || r.papel === 'frente_gaveta') return 'var(--fam-porta)';
  if (r.papel === 'tampo') return 'var(--fam-tampo)';
  if (r.papel === 'fundo' || r.papel === 'generica') return 'var(--fam-fundo)';
  return 'var(--fam-corpo)';
}

function RetangulosMiniatura({ familia, miniatura }: { familia: Familia; miniatura: ReturnType<typeof miniaturaDaFamilia> }): ReactElement {
  return (
    <svg className="rv-thumb-svg" viewBox={`0 0 ${miniatura.largura} ${miniatura.altura}`} role="img" aria-label={tm('mov_miniatura_de', { nome: familia.nome })}>
      {miniatura.retangulos.map((r, i) => (
        <rect key={`${r.papel}-${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={corDoRetangulo(r)} fillOpacity={r.vazio ? 0.28 : 0.92} stroke="var(--line-strong)" strokeWidth={0.5} />
      ))}
    </svg>
  );
}

export const Miniatura = memo(function Miniatura({ familia, imediata = false }: { familia: Familia; imediata?: boolean }): ReactElement {
  // Desenho fora do caminho do clique: se a miniatura ainda não está no cache, o cartão pinta um retângulo neutro e o
  // desenho real entra no tempo ocioso (o pré-aquecimento quase sempre já o deixou pronto). Na paleta curta de aparelhos,
  // `imediata` pinta a elevação de peças na hora e troca pela silhueta assim que o pré-aquecimento a guarda no cache.
  const usaSilhueta = ehFamiliaMep(familia);
  useSyncExternalStore(inscreverSilhuetasMep, versaoSilhuetasMep, () => 0);
  const emCache = useCallback((): boolean => (usaSilhueta ? silhuetaMepEmCache(familia, MINIATURA_LG.largura, MINIATURA_LG.altura) : miniaturaDaFamiliaEmCache(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)), [familia, usaSilhueta]);
  const [pronta, setPronta] = useState(emCache);
  const [url3d, setUrl3d] = useState<string | null>(() => miniatura3dEmCache(familia));
  const cacheAgora = emCache() || pronta;
  useEffect(() => {
    if (url3d !== null || !temMiniatura3d(familia)) return undefined;
    return agendarMiniatura(() => setUrl3d(miniatura3dDaFamilia(familia)));
  }, [familia, url3d]);
  useEffect(() => {
    if (pronta) return undefined;
    return agendarMiniatura(() => {
      if (!emCache()) desenharMiniatura(familia);
      setPronta(true);
    });
  }, [emCache, familia, pronta]);
  if (url3d !== null) {
    return <img className="rv-thumb-svg" src={url3d} alt={tm('mov_miniatura_de', { nome: familia.nome })} style={{ objectFit: 'contain' }} />;
  }
  if (!cacheAgora) {
    if (imediata) return <RetangulosMiniatura familia={familia} miniatura={miniaturaDaFamilia(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)} />;
    return (
      <svg viewBox={`0 0 ${MINIATURA_LG.largura} ${MINIATURA_LG.altura}`} role="img" aria-label={tm('mov_miniatura_de', { nome: familia.nome })} className="pal-mini-espera">
        <rect x="8" y="8" width={MINIATURA_LG.largura - 16} height={MINIATURA_LG.altura - 16} rx="3" fill="var(--fam-fundo)" fillOpacity="0.25" />
      </svg>
    );
  }
  // Famílias MEP guardam a geometria em corpos: a silhueta real (ficha B7) substitui o retângulo de peças.
  const silhueta = usaSilhueta && silhuetaMepEmCache(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)
    ? silhuetaMep(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)
    : null;
  if (silhueta !== null) {
    return (
      <svg className="rv-thumb-svg" viewBox={`0 0 ${silhueta.largura} ${silhueta.altura}`} role="img" aria-label={tm('mov_miniatura_de', { nome: familia.nome })}>
        {silhueta.triangulos.map((t, i) => (
          <path key={i} d={t.d} fill={t.cor} stroke={t.cor} strokeWidth={0.35} strokeLinejoin="round" />
        ))}
        <path d={silhueta.arestas} fill="none" stroke="var(--line-strong)" strokeWidth={0.6} strokeLinecap="round" />
      </svg>
    );
  }
  return <RetangulosMiniatura familia={familia} miniatura={miniaturaDaFamilia(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)} />;
});

interface CartaoProps {
  item: ItemPaleta;
  ativa: boolean;
}

function CartaoMovelBase({ item, ativa }: CartaoProps): ReactElement {
  const { familia, doProjeto } = item;
  const { lang } = useT();
  const linhas = informacoesDaFamilia(familia, lang);

  const iniciarGestoCartao = (e: RPointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const inicioX = e.clientX;
    const inicioY = e.clientY;
    let arrastando = false;

    const aoMover = (ev: PointerEvent): void => {
      if (!arrastando && Math.hypot(ev.clientX - inicioX, ev.clientY - inicioY) > 6) {
        arrastando = true;
        iniciarInsercaoBloco(familia.id, 'arrasto');
      }
    };

    const encerrar = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', aoMover, true);
      window.removeEventListener('pointerup', encerrar, true);
      window.removeEventListener('pointercancel', cancelarGesto, true);
      if (!arrastando) {
        iniciarInsercaoBloco(familia.id, 'clique');
        return;
      }
      const alvo = document.elementFromPoint(ev.clientX, ev.clientY);
      const sobreCanvas = Boolean(alvo?.closest('.canvas-wrap'));
      if (sobreCanvas && useInsercaoBloco.getState().ativo?.ultimoPonto) {
        confirmarInsercaoBloco(ev.shiftKey);
      } else {
        cancelarInsercaoBloco();
      }
    };

    const cancelarGesto = (): void => {
      window.removeEventListener('pointermove', aoMover, true);
      window.removeEventListener('pointerup', encerrar, true);
      window.removeEventListener('pointercancel', cancelarGesto, true);
      if (arrastando) cancelarInsercaoBloco();
    };

    window.addEventListener('pointermove', aoMover, true);
    window.addEventListener('pointerup', encerrar, true);
    window.addEventListener('pointercancel', cancelarGesto, true);
  };

  return (
    <button
      type="button"
      className={`pal-movel${doProjeto ? ' do-projeto' : ''}${ativa ? ' ativa' : ''}`}
      onPointerDown={iniciarGestoCartao}
      title={tm('mov_cartao_dica', { nome: familia.nome })}
    >
      {doProjeto && <span className="pal-selo">{tm('mov_no_projeto')}</span>}
      <Miniatura familia={familia} />
      <span className="pal-nome">{familia.nome}</span>
      {linhas.length > 0 && (
        <span className="pal-info">
          {linhas.map((linha) => <span key={linha.rotulo}>{linha.rotulo}: {linha.valor}</span>)}
        </span>
      )}
    </button>
  );
}

/** Cartão com memo: digitar na busca só refaz os cartões cuja presença ou destaque mudou. */
const CartaoMovel = memo(CartaoMovelBase);

interface MedidaGrade {
  largura: number;
  altura: number;
  rolagem: number;
}

const MEDIDA_INICIAL: MedidaGrade = { largura: 0, altura: 0, rolagem: 0 };

/**
 * Mede a área visível da grade e devolve a janela de cartões a montar. O filtro (mesma `chave`) volta a rolagem ao topo;
 * a rolagem só remede no próximo quadro (um evento por quadro, não por pixel).
 */
function useGradeVirtual(aberta: boolean, total: number, chave: string): {
  gradeRef: RefObject<HTMLDivElement | null>;
  medida: MedidaGrade;
  aoRolar: () => void;
} {
  const gradeRef = useRef<HTMLDivElement | null>(null);
  const [medida, setMedida] = useState<MedidaGrade>(MEDIDA_INICIAL);
  const quadro = useRef<number | null>(null);

  const medir = useCallback((): void => {
    const el = gradeRef.current;
    if (!el) return;
    const largura = el.clientWidth;
    const altura = el.clientHeight;
    const rolagem = el.scrollTop;
    setMedida((m) => (m.largura === largura && m.altura === altura && m.rolagem === rolagem ? m : { largura, altura, rolagem }));
  }, []);

  const aoRolar = useCallback((): void => {
    if (quadro.current !== null) return;
    quadro.current = requestAnimationFrame(() => {
      quadro.current = null;
      medir();
    });
  }, [medir]);

  useLayoutEffect(() => {
    if (!aberta) return undefined;
    const el = gradeRef.current;
    if (!el) return undefined;
    // Lista/filtro novos: a rolagem volta ao topo e a janela é medida de novo.
    el.scrollTop = 0;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    el.addEventListener('scroll', aoRolar, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', aoRolar);
      if (quadro.current !== null) {
        cancelAnimationFrame(quadro.current);
        quadro.current = null;
      }
    };
  }, [aberta, total, chave, medir, aoRolar]);

  return { gradeRef, medida, aoRolar };
}

/** Paleta fechada: não assina o projeto nem monta a lista de itens. */
export function PaletaMoveis(): ReactElement | null {
  const aberta = usePaletaMoveis((s) => s.aberta);
  return aberta ? <PaletaMoveisAberta /> : null;
}

function PaletaMoveisAberta(): ReactElement | null {
  const aberta = usePaletaMoveis((s) => s.aberta);
  const fechar = usePaletaMoveis((s) => s.fechar);
  const ativoId = useInsercaoBloco((s) => s.ativo?.familiaId ?? null);
  const p = useProject();
  const abaPedida = usePaletaMoveis((s) => s.abaPedida);
  const [categoria, setCategoria] = useState<CategoriaPaleta>(abaPedida?.aba ?? 'todas');
  const [filtro, setFiltro] = useState<FiltroPaleta | null>(abaPedida?.filtro ?? null);
  // Cada pedido da faixa (mesmo repetido) leva a paleta à aba (e ao filtro) pedidos; escolher uma aba à mão volta a mandar.
  useEffect(() => {
    if (abaPedida !== null) {
      setCategoria(abaPedida.aba);
      setFiltro(abaPedida.filtro ?? null);
    }
  }, [abaPedida]);
  // Pré-aquecimento só com a Biblioteca fechada; aberta, ele competiria com a digitação (ver `agendarMiniatura`).
  useEffect(() => {
    if (aberta) {
      marcarInteracaoBiblioteca();
      return undefined;
    }
    let cancelar: (() => void) | null = null;
    const timer = setTimeout(() => {
      cancelar = aquecerBibliotecaEmLotes(FAMILIAS_GALERIA, agendarOciosoGaleria);
    }, 1500);
    return () => {
      clearTimeout(timer);
      cancelar?.();
    };
  }, [aberta]);
  const [busca, setBusca] = useState('');
  const [posicao, setPosicao] = useState(POSICAO_INICIAL);
  const arrasteJanela = useRef<{ dx: number; dy: number } | null>(null);
  const { t } = useT();

  const itens = useMemo(() => montarItensDaPaleta(p), [p]);
  // A caixa de texto responde na hora; o filtro (índice já preparado) só corre depois da última tecla.
  const buscaComAtraso = useValorComAtraso(busca, ATRASO_BUSCA_MS);
  const filtrados = useMemo(() => filtrarItensDaPaleta(itens, categoria, buscaComAtraso, filtro), [itens, categoria, buscaComAtraso, filtro]);
  const { gradeRef, medida, aoRolar } = useGradeVirtual(aberta, filtrados.length, `${categoria}|${filtro ?? ''}|${buscaComAtraso}`);
  const colunas = colunasDaGrade(medida.largura);
  const janela = calcularJanelaGrade(filtrados.length, { largura: medida.largura, altura: medida.altura, rolagem: medida.rolagem, colunas, alturaLinha: ALTURA_CARTAO, espaco: ESPACO_CARTAO });
  const visiveis = filtrados.slice(janela.inicio, janela.fim);

  const iniciarJanela = (e: RPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    // Botões da barra de título (fechar) recebem o clique: sem isto a captura do ponteiro para arrastar a janela o engole.
    if ((e.target as HTMLElement).closest('button')) return;
    arrasteJanela.current = { dx: e.clientX - posicao.x, dy: e.clientY - posicao.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moverJanela = (e: RPointerEvent<HTMLDivElement>): void => {
    const inicio = arrasteJanela.current;
    if (!inicio) return;
    setPosicao({ x: Math.max(0, e.clientX - inicio.dx), y: Math.max(0, e.clientY - inicio.dy) });
  };
  const soltarJanela = (e: RPointerEvent<HTMLDivElement>): void => {
    arrasteJanela.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  if (!aberta) return null;

  return (
    <div className="pal-janela" role="dialog" aria-label={tm('mov_biblioteca_titulo')} style={{ left: posicao.x, top: posicao.y }}>
      <div className="pal-titulo" onPointerDown={iniciarJanela} onPointerMove={moverJanela} onPointerUp={soltarJanela} onPointerCancel={soltarJanela}>
        <span>{tm('mov_biblioteca')}</span>
        <button type="button" className="pal-fechar" aria-label={tm('mov_fechar_biblioteca')} onClick={fechar}>×</button>
      </div>
      <div className="pal-corpo">
        <input
          className="pal-busca"
          type="search"
          value={busca}
          placeholder={tm('mov_busca_dica')}
          aria-label={tm('mov_busca_movel')}
          onChange={(e) => { marcarInteracaoBiblioteca(); setBusca(e.target.value); }}
        />
        <button type="button" className="pal-importar" data-testid="pal-importar" title={t('fur_import_sub')} onClick={() => useUi.setState({ dialog: 'importFurniture', dialogArg: null })}>
          {t('fur_import_title')}
        </button>
        <button type="button" className="pal-importar pal-criar" data-testid="pal-criar-modelo" title={t('fam_criar_modelo_dica')} onClick={() => useFamilia.getState().abrir()}>
          {t('fam_criar_modelo')}
        </button>
        <div className="pal-abas" role="tablist" aria-label={tm('mov_categorias')}>
          {ABAS_PALETA.map((aba) => (
            <button
              key={aba.id}
              type="button"
              role="tab"
              aria-selected={categoria === aba.id}
              className={categoria === aba.id ? 'sel' : ''}
              onClick={() => { setCategoria(aba.id); setFiltro(null); }}
            >
              {ICONE_GRUPO_ABA[aba.id] && (
                <span style={{ display: 'inline-flex', verticalAlign: 'middle', marginRight: 4 }} aria-hidden="true">
                  <Icon name={ICONE_GRUPO_ABA[aba.id] ?? ''} size={16} />
                </span>
              )}
              {aba.id === 'meus' ? tm('mov_no_projeto') : rotuloDaAba(aba.id, aba.rotulo)}
            </button>
          ))}
        </div>
        <div
          className="pal-grade"
          ref={gradeRef}
          onScroll={() => { marcarInteracaoBiblioteca(); aoRolar(); }}
          data-busca={buscaComAtraso}
        >
          {filtrados.length === 0 ? (
            <div className="pal-vazio">{tm('mov_movel_nao_encontrado')}</div>
          ) : (
            <div className="pal-grade-conteudo" style={{ height: janela.alturaTotal }}>
              {visiveis.map((item, i) => {
                const pos = posicaoDoItem(janela.inicio + i, janela, ALTURA_CARTAO, ESPACO_CARTAO);
                return (
                  <div
                    key={item.familia.id}
                    className="pal-celula"
                    style={{ width: pos.largura, height: pos.altura, transform: `translate(${pos.esquerda}px, ${pos.topo}px)` }}
                  >
                    <CartaoMovel item={item} ativa={ativoId === item.familia.id} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
