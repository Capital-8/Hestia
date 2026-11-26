/**
 * Visualizador de mídia em tela cheia (W35c): sobrepõe o app inteiro, com zoom centrado no cursor
 * (roda/pinça/botões), arrasto, ajustar à tela (`F`) e 100% (`1`), anterior/próximo (setas e botões),
 * informações (`I`), comparação lado a lado (`C`), abrir pasta, excluir com confirmação e `Esc`.
 *
 * Imagem é `<img>` com Blob URL do host; vídeo é o player HTML5 básico (`midia.tsx`). O estado de
 * sessão vem da loja (`loja.ts`, API `abrirVisualizador`); zoom/pan/divisor são locais porque
 * dependem da medida do palco. O foco fica preso no diálogo e volta ao elemento anterior ao fechar.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../../../editor/i18n.ts';
import { type MedidaCaptura } from '../capturas.ts';
import type { GaleriaHost } from '../host.ts';
import { ComparacaoVisualizador } from './ComparacaoVisualizador.tsx';
import { CabecaVisualizador, RodapeVisualizador } from './ControlesVisualizador.tsx';
import {
  definirErroVisualizador,
  despacharVisualizador,
  fecharVisualizador,
  obterSessaoVisualizador,
  removerItemVisualizador,
  useSessaoVisualizador,
} from './loja.ts';
import { PlayerVideo, useInfoVisualizador, useMidia } from './midia.tsx';
import {
  acaoDaTecla,
  aplicarPassoZoom,
  DIVISOR_PADRAO,
  deslocamentoNoZoom,
  escalaDeAjuste,
  indiceDeComparacao,
  limitarZoom,
  percentualDeZoom,
  ZOOM_PADRAO,
  ZOOM_PASSO,
  type AcaoVisualizador,
  type ItemVisualizador,
  type Ponto,
  type SessaoVisualizador,
} from './nucleo.ts';
import { PainelInformacoes } from './PainelInformacoes.tsx';
import './visualizador.css';

/** Medida do palco em pixels CSS (zero antes da primeira medida). */
interface TamanhoPalco {
  largura: number;
  altura: number;
}

type ModoZoom = 'ajustar' | 'real' | 'livre';

export interface VisualizadorTelaCheiaProps {
  /** Sessão; por padrão lê a loja (o host montado no app já passa uma reativa). */
  sessao?: SessaoVisualizador;
  /** Porta do host; por padrão a da sessão. */
  host?: GaleriaHost | null;
  /** Confirmação destrutiva; por padrão a da sessão ou o `confirm` da webview. */
  confirmar?: (mensagem: string) => boolean;
  /** Destino das ações de sessão (teste); por padrão a loja. */
  despachar?: (acao: AcaoVisualizador) => void;
  /** Fecho injetável (teste); por padrão fecha a loja. */
  onFechar?: () => void;
  /** Remoção injetável (teste); por padrão remove da loja. */
  onRemover?: (indice: number) => void;
  /** Erro injetável (teste); por padrão grava na loja. */
  onErro?: (mensagem: string | null) => void;
}

function confirmarNativo(mensagem: string): boolean {
  return typeof globalThis.confirm === 'function' ? globalThis.confirm(mensagem) : true;
}

function medidaDoItem(item: ItemVisualizador | null, carregada: MedidaCaptura | null): MedidaCaptura | null {
  if (item?.largura && item.altura && item.largura > 0 && item.altura > 0) return { largura: item.largura, altura: item.altura };
  return carregada;
}

function elementosFocaveis(raiz: HTMLElement): HTMLElement[] {
  const seletor =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';
  return [...raiz.querySelectorAll<HTMLElement>(seletor)].filter(
    (elemento) => elemento.getClientRects().length > 0 || elemento === document.activeElement,
  );
}

export function VisualizadorTelaCheia({
  sessao: sessaoProp,
  host: hostProp,
  confirmar: confirmarProp,
  despachar,
  onFechar,
  onRemover,
  onErro,
}: VisualizadorTelaCheiaProps): ReactElement | null {
  const { t } = useT();
  const sessao = sessaoProp ?? obterSessaoVisualizador();
  const host = hostProp ?? sessao.host;
  const confirmar = confirmarProp ?? sessao.confirmar ?? confirmarNativo;
  const raiz = useRef<HTMLDivElement | null>(null);
  const palco = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const arrasto = useRef<{ x: number; y: number; pan: Ponto } | null>(null);
  const [tamanhoPalco, setTamanhoPalco] = useState<TamanhoPalco>({ largura: 0, altura: 0 });
  const [medidaCarregada, setMedidaCarregada] = useState<MedidaCaptura | null>(null);
  const [zoom, setZoom] = useState(ZOOM_PADRAO);
  const [modoZoom, setModoZoom] = useState<ModoZoom>('ajustar');
  const [deslocamento, setDeslocamento] = useState<Ponto>({ x: 0, y: 0 });
  const [divisor, setDivisor] = useState(DIVISOR_PADRAO);
  const [arrastando, setArrastando] = useState(false);

  const item = sessao.itens[sessao.indice] ?? null;
  const indicePar = sessao.comparando ? indiceDeComparacao(sessao.itens, sessao.indice) : null;
  const par = indicePar === null ? null : (sessao.itens[indicePar] ?? null);
  const carregada = useMidia(host, item, sessao.aberto);
  const carregadaPar = useMidia(host, par, sessao.aberto && sessao.comparando);
  const info = useInfoVisualizador(host, item, sessao.aberto && sessao.informacoes);
  const medida = useMemo(() => medidaDoItem(item, medidaCarregada ?? carregada.medida), [item, medidaCarregada, carregada.medida]);
  const escalaAjuste = escalaDeAjuste(medida?.largura ?? 0, medida?.altura ?? 0, tamanhoPalco.largura, tamanhoPalco.altura);
  const escalaEfetiva = modoZoom === 'ajustar' ? escalaAjuste : modoZoom === 'real' ? 1 : zoom * escalaAjuste;
  const percentual = percentualDeZoom(escalaEfetiva);
  const podeArrastar = item?.tipo === 'imagem' && capsulaAmpliada(escalaEfetiva, escalaAjuste);

  const executarFechar = useCallback(() => {
    if (onFechar) onFechar();
    else fecharVisualizador();
  }, [onFechar]);

  const executarSessao = (acao: AcaoVisualizador): void => {
    if (acao === 'fechar') {
      executarFechar();
      return;
    }
    (despachar ?? despacharVisualizador)(acao);
  };

  const medirPalco = useCallback(() => {
    const elemento = palco.current;
    if (!elemento) return;
    setTamanhoPalco({ largura: elemento.clientWidth, altura: elemento.clientHeight });
  }, []);

  useEffect(() => {
    medirPalco();
    const elemento = palco.current;
    if (!elemento) return;
    if (typeof ResizeObserver === 'undefined') {
      globalThis.addEventListener('resize', medirPalco);
      return () => globalThis.removeEventListener('resize', medirPalco);
    }
    const observador = new ResizeObserver(medirPalco);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [medirPalco]);

  // Trocar de mídia (ou entrar/sair da comparação) volta ao "ajustar à tela".
  const nomeDoItem = item?.nome ?? '';
  useEffect(() => {
    setZoom(ZOOM_PADRAO);
    setModoZoom('ajustar');
    setDeslocamento({ x: 0, y: 0 });
    setMedidaCarregada(null);
  }, [nomeDoItem, sessao.comparando]);

  // Foco preso: entra no diálogo ao abrir e devolve ao elemento anterior ao fechar.
  useEffect(() => {
    const anterior = typeof document !== 'undefined' ? document.activeElement : null;
    raiz.current?.focus();
    return () => {
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, []);

  // Roda/pinça (o navegador manda a pinça como `wheel` com `ctrlKey`) centrada no cursor.
  useEffect(() => {
    const elemento = palco.current;
    if (!elemento || !item || item.tipo === 'video' || sessao.comparando) return;
    const aoRolar = (evento: WheelEvent): void => {
      evento.preventDefault();
      const caixa = elemento.getBoundingClientRect();
      const cursor = {
        x: evento.clientX - (caixa.left + caixa.width / 2),
        y: evento.clientY - (caixa.top + caixa.height / 2),
      };
      const atual = escalaEfetiva > 0 ? escalaEfetiva : escalaAjuste;
      const relativo = atual / (escalaAjuste || 1);
      const fator = evento.deltaY < 0 ? ZOOM_PASSO : 1 / ZOOM_PASSO;
      const novoRelativo = limitarZoom(relativo * fator);
      const novo = novoRelativo * (escalaAjuste || 1);
      setDeslocamento(deslocamentoNoZoom(deslocamento, cursor, atual, novo));
      setZoom(novoRelativo);
      setModoZoom('livre');
    };
    elemento.addEventListener('wheel', aoRolar, { passive: false });
    return () => elemento.removeEventListener('wheel', aoRolar);
  }, [item, sessao.comparando, escalaEfetiva, escalaAjuste, deslocamento]);

  const alterarZoom = (fator: number): void => {
    const base = escalaAjuste || 1;
    const atual = escalaEfetiva > 0 ? escalaEfetiva : base;
    setZoom(limitarZoom(aplicarPassoZoom(atual / base, fator)));
    setModoZoom('livre');
    setDeslocamento({ x: 0, y: 0 });
  };

  const aoApontar = (evento: PointerEvent<HTMLDivElement>): void => {
    if (!podeArrastar || evento.button !== 0) return;
    evento.currentTarget.setPointerCapture(evento.pointerId);
    arrasto.current = { x: evento.clientX, y: evento.clientY, pan: deslocamento };
    setArrastando(true);
  };

  const aoMover = (evento: PointerEvent<HTMLDivElement>): void => {
    const inicio = arrasto.current;
    if (!inicio) return;
    setDeslocamento({ x: inicio.pan.x + evento.clientX - inicio.x, y: inicio.pan.y + evento.clientY - inicio.y });
  };

  const aoSoltar = (evento: PointerEvent<HTMLDivElement>): void => {
    if (!arrasto.current) return;
    arrasto.current = null;
    setArrastando(false);
    if (evento.currentTarget.hasPointerCapture(evento.pointerId)) evento.currentTarget.releasePointerCapture(evento.pointerId);
  };

  const excluir = async (): Promise<void> => {
    if (!item || !host?.excluir) return;
    if (!confirmar(t('rv_viewer_delete_confirm', { nome: item.nome }))) return;
    try {
      await host.excluir(item.nome);
      if (onRemover) onRemover(sessao.indice);
      else removerItemVisualizador(sessao.indice);
    } catch {
      const mensagem = t('rv_viewer_delete_error');
      if (onErro) onErro(mensagem);
      else definirErroVisualizador(mensagem);
    }
  };

  const abrirPasta = async (): Promise<void> => {
    if (!host?.abrirPasta) return;
    try {
      await host.abrirPasta();
      if (!onErro) definirErroVisualizador(null);
    } catch {
      const mensagem = t('rv_viewer_folder_error');
      if (onErro) onErro(mensagem);
      else definirErroVisualizador(mensagem);
    }
  };

  const aoTeclar = (evento: KeyboardEvent<HTMLDivElement>): void => {
    if (evento.key === 'Tab') {
      const elemento = raiz.current;
      if (!elemento) return;
      const focaveis = elementosFocaveis(elemento);
      if (focaveis.length === 0) return;
      const atual = document.activeElement as HTMLElement | null;
      const posicao = atual ? focaveis.indexOf(atual) : -1;
      const alvo = evento.shiftKey
        ? focaveis[(posicao <= 0 ? focaveis.length : posicao) - 1]
        : focaveis[(posicao + 1) % focaveis.length];
      evento.preventDefault();
      evento.stopPropagation();
      alvo?.focus();
      return;
    }
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
    const acao = acaoDaTecla(evento.key);
    if (!acao) {
      evento.stopPropagation();
      return;
    }
    evento.preventDefault();
    evento.stopPropagation();
    if (acao === 'zoom-mais') alterarZoom(ZOOM_PASSO);
    else if (acao === 'zoom-menos') alterarZoom(1 / ZOOM_PASSO);
    else if (acao === 'ajustar') {
      setZoom(ZOOM_PADRAO);
      setModoZoom('ajustar');
      setDeslocamento({ x: 0, y: 0 });
    } else if (acao === 'real') {
      setModoZoom('real');
      setDeslocamento({ x: 0, y: 0 });
    } else if (acao === 'reproduzir' && video.current) {
      if (video.current.paused) void video.current.play().catch(() => undefined);
      else video.current.pause();
    } else if (acao === 'quadro-anterior' || acao === 'quadro-proximo') {
      const elemento = video.current;
      if (!elemento) return;
      const delta = (acao === 'quadro-proximo' ? 1 : -1) / 30;
      elemento.currentTime = Math.max(0, Math.min(elemento.duration || 0, elemento.currentTime + delta));
    } else {
      executarSessao(acao);
    }
  };

  if (!sessao.aberto || !item) return null;

  const comparacaoPossivel = indiceDeComparacao(sessao.itens, sessao.indice) !== null;
  const estiloFigura = {
    transform: `translate(${deslocamento.x}px, ${deslocamento.y}px) scale(${escalaEfetiva})`,
  };
  const contador = t('rv_viewer_position', { atual: sessao.indice + 1, total: sessao.itens.length });

  return (
    <div
      ref={raiz}
      className={`rvv-raiz${arrastando ? ' rvv-arrastando' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('rv_viewer_aria')}
      aria-describedby="rvv-atalhos"
      tabIndex={-1}
      onKeyDown={aoTeclar}
      onBlur={(evento) => {
        const destino = evento.relatedTarget;
        if (!(destino instanceof Node) || !evento.currentTarget.contains(destino)) evento.currentTarget.focus();
      }}
    >
      <CabecaVisualizador
        item={item}
        posicao={contador}
        informacoes={sessao.informacoes}
        comparando={sessao.comparando}
        comparacaoPossivel={comparacaoPossivel}
        podePasta={Boolean(host?.abrirPasta)}
        podeExcluir={Boolean(host?.excluir)}
        onInformacoes={() => executarSessao('informacoes')}
        onComparar={() => executarSessao('comparar')}
        onPasta={() => void abrirPasta()}
        onExcluir={() => void excluir()}
        onFechar={executarFechar}
      />

      <div className="rvv-corpo">
        <div
          ref={palco}
          className="rvv-palco"
          role="group"
          aria-label={t('rv_viewer_stage_aria')}
          onPointerDown={aoApontar}
          onPointerMove={aoMover}
          onPointerUp={aoSoltar}
          onPointerCancel={aoSoltar}
          onDoubleClick={() => {
            if (item.tipo !== 'imagem' || sessao.comparando) return;
            setModoZoom((atual) => (atual === 'real' ? 'ajustar' : 'real'));
            setZoom(ZOOM_PADRAO);
            setDeslocamento({ x: 0, y: 0 });
          }}
        >
          {sessao.comparando && par ? (
            <ComparacaoVisualizador
              a={item}
              b={par}
              carregadaA={carregada}
              carregadaB={carregadaPar}
              divisor={divisor}
              onDivisor={setDivisor}
            />
          ) : item.tipo === 'video' ? (
            carregada.url ? (
              <PlayerVideo url={carregada.url} nome={item.nome} videoRef={video} />
            ) : (
              <p className="rvv-estado" role="status">
                {carregada.falhou ? t('rv_viewer_missing') : t('rv_viewer_loading')}
              </p>
            )
          ) : carregada.url ? (
            <div className="rvv-figura" style={estiloFigura}>
              <img
                className="rvv-imagem"
                src={carregada.url}
                alt={item.nome}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setMedidaCarregada({ largura: img.naturalWidth, altura: img.naturalHeight });
                  }
                }}
              />
            </div>
          ) : (
            <p className="rvv-estado" role="status">
              {carregada.falhou ? t('rv_viewer_missing') : t('rv_viewer_loading')}
            </p>
          )}
        </div>
        {sessao.informacoes ? <PainelInformacoes item={item} medida={medida} info={info} pasta={sessao.pasta} /> : null}
      </div>

      <RodapeVisualizador
        medida={medida}
        percentual={percentual}
        ajustado={modoZoom === 'ajustar'}
        real={modoZoom === 'real'}
        erro={sessao.erro}
        contador={contador}
        onAnterior={() => executarSessao('anterior')}
        onProximo={() => executarSessao('proximo')}
        onZoomMais={() => alterarZoom(ZOOM_PASSO)}
        onZoomMenos={() => alterarZoom(1 / ZOOM_PASSO)}
        onAjustar={() => {
          setZoom(ZOOM_PADRAO);
          setModoZoom('ajustar');
          setDeslocamento({ x: 0, y: 0 });
        }}
        onReal={() => {
          setModoZoom('real');
          setDeslocamento({ x: 0, y: 0 });
        }}
      />
    </div>
  );
}

/** O arrasto só é liberado quando a imagem está maior que o "ajustar à tela". */
function capsulaAmpliada(escala: number, ajuste: number): boolean {
  return ajuste > 0 && escala / ajuste > 1.0001;
}

/** Host que a casca do app monta: assina a loja e projeta o visualizador no `body`. */
export function VisualizadorTelaCheiaHost(): ReactElement | null {
  const sessao = useSessaoVisualizador();
  if (!sessao.aberto || typeof document === 'undefined') return null;
  return createPortal(<VisualizadorTelaCheia sessao={sessao} />, document.body);
}
