/**
 * Mídia do visualizador (W35c): bytes/nome → URL exibível, metadados do `.json` ao lado e o player
 * de vídeo HTML5 com tocar/pausar e avanço de quadro.
 *
 * Imagem: quando o item não traz `url`, o host lê os bytes por nome (PNG; EXR não abre em `<img>`).
 * Nada de canvas nem pixel: a resolução sai do IHDR e o Blob URL morre ao trocar de item.
 */

import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { useT } from '../../../../editor/i18n.ts';
import { extensaoDaCaptura, lerIhdrPng, type MedidaCaptura } from '../capturas.ts';
import type { GaleriaHost } from '../host.ts';
import { decodificarImagemForaDaThreadPrincipal } from '../imagens.ts';
import { QUADROS_POR_SEGUNDO, type InfoVisualizador, type ItemVisualizador } from './nucleo.ts';

/** Resultado do carregamento de um item (imagem ou vídeo). */
export interface MidiaCarregada {
  url: string | null;
  medida: MedidaCaptura | null;
  carregando: boolean;
  falhou: boolean;
}

const VAZIA: MidiaCarregada = { url: null, medida: null, carregando: false, falhou: false };

function medidaDoItem(item: ItemVisualizador): MedidaCaptura | null {
  return item.largura && item.altura && item.largura > 0 && item.altura > 0
    ? { largura: item.largura, altura: item.altura }
    : null;
}

/**
 * URL exibível do item: usa `item.url` quando a galeria já a preparou; senão lê os bytes no host.
 * Vídeo sem `url` não é lido por nome (o host da galeria devolve capturas, não streams).
 */
export function useMidia(host: GaleriaHost | null, item: ItemVisualizador | null, ativa: boolean): MidiaCarregada {
  const nome = item?.nome ?? '';
  const tipo = item?.tipo ?? 'imagem';
  const urlDoItem = item?.url ?? null;
  const chave = `${nome}|${tipo}|${urlDoItem ?? ''}`;
  const inicial = (): MidiaCarregada =>
    urlDoItem ? { url: urlDoItem, medida: item ? medidaDoItem(item) : null, carregando: false, falhou: false } : VAZIA;
  const [estado, setEstado] = useState<{ chave: string; midia: MidiaCarregada }>(() => ({ chave, midia: inicial() }));
  const midia = estado.chave === chave ? estado.midia : inicial();

  useEffect(() => {
    if (!item || !ativa || !nome) {
      setEstado({ chave, midia: VAZIA });
      return;
    }
    if (urlDoItem) {
      setEstado({ chave, midia: { url: urlDoItem, medida: medidaDoItem(item), carregando: false, falhou: false } });
      return;
    }
    if (tipo === 'video' || extensaoDaCaptura(nome) !== 'png' || !host) {
      setEstado({ chave, midia: { url: null, medida: medidaDoItem(item), carregando: false, falhou: tipo === 'imagem' } });
      return;
    }
    let vivo = true;
    let url: string | null = null;
    setEstado({ chave, midia: { url: null, medida: medidaDoItem(item), carregando: true, falhou: false } });
    host
      .ler(nome)
      .then(async (bytes) => {
        if (!vivo) return;
        const medida = lerIhdrPng(bytes) ?? medidaDoItem(item);
        if (typeof URL.createObjectURL !== 'function') {
          setEstado({ chave, midia: { url: null, medida, carregando: false, falhou: false } });
          return;
        }
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
        await decodificarImagemForaDaThreadPrincipal(url);
        if (!vivo) {
          if (url) URL.revokeObjectURL(url);
          url = null;
          return;
        }
        setEstado({ chave, midia: { url, medida, carregando: false, falhou: false } });
      })
      .catch(() => {
        if (vivo) setEstado({ chave, midia: { url: null, medida: null, carregando: false, falhou: true } });
      });
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item, host, nome, tipo, urlDoItem, chave, ativa]);

  return midia;
}

/** Informações do `.json` ao lado: usa o que veio no item; senão pede ao host (se ele souber). */
export function useInfoVisualizador(host: GaleriaHost | null, item: ItemVisualizador | null, ativa: boolean): InfoVisualizador | null {
  const [info, setInfo] = useState<InfoVisualizador | null>(item?.info ?? null);
  const nome = item?.nome ?? '';
  const infoDoItem = item?.info ?? null;

  useEffect(() => {
    setInfo(infoDoItem);
    if (!ativa || !item || !nome || infoDoItem || !host?.lerMetadados) return;
    let vivo = true;
    host
      .lerMetadados(nome)
      .then((lido) => {
        if (vivo && lido) setInfo(lido);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [host, item, nome, infoDoItem, ativa]);

  return info;
}

/** Tempo `m:ss` do player (duração desconhecida vira `0:00`). */
export function formatarTempo(segundos: number): string {
  if (!Number.isFinite(segundos) || segundos < 0) return '0:00';
  const total = Math.floor(segundos);
  const minutos = Math.floor(total / 60);
  const resto = total % 60;
  return `${minutos}:${String(resto).padStart(2, '0')}`;
}

export interface PlayerVideoProps {
  url: string;
  nome: string;
  /** Ref do player quando a tela precisa acionar espaço/quadro pelo teclado. */
  videoRef?: RefObject<HTMLVideoElement | null>;
}

/** Player HTML5 básico: controles nativos + botões acessíveis de tocar/pausar e avançar quadro. */
export function PlayerVideo({ url, nome, videoRef }: PlayerVideoProps): ReactElement {
  const { t } = useT();
  const interno = useRef<HTMLVideoElement | null>(null);
  const video = videoRef ?? interno;
  const [tocando, setTocando] = useState(false);
  const [atual, setAtual] = useState(0);
  const [duracao, setDuracao] = useState(0);

  useEffect(() => {
    setTocando(false);
    setAtual(0);
    setDuracao(0);
  }, [url]);

  const alternar = (): void => {
    const elemento = video.current;
    if (!elemento) return;
    if (elemento.paused) void elemento.play().catch(() => undefined);
    else elemento.pause();
  };

  const buscarQuadro = (delta: number): void => {
    const elemento = video.current;
    if (!elemento) return;
    const fim = Number.isFinite(elemento.duration) ? elemento.duration : 0;
    elemento.currentTime = Math.max(0, Math.min(fim, elemento.currentTime + delta / QUADROS_POR_SEGUNDO));
    elemento.pause();
  };

  return (
    <div className="rvv-video" role="group" aria-label={t('rv_viewer_video_aria')}>
      <video
        ref={video}
        className="rvv-video-player"
        src={url}
        controls
        playsInline
        preload="metadata"
        aria-label={`${t('rv_viewer_video_aria')}: ${nome}`}
        onPlay={() => setTocando(true)}
        onPause={() => setTocando(false)}
        onTimeUpdate={(e) => setAtual(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuracao(e.currentTarget.duration)}
      />
      <div className="rvv-video-barra">
        <button
          type="button"
          className="rvv-btn"
          aria-label={tocando ? t('rv_viewer_pause') : t('rv_viewer_play')}
          title={tocando ? t('rv_viewer_pause') : t('rv_viewer_play')}
          onClick={alternar}
        >
          {tocando ? '❚❚' : '▶'}
        </button>
        <button
          type="button"
          className="rvv-btn"
          aria-label={t('rv_viewer_frame_prev')}
          title={t('rv_viewer_frame_prev')}
          onClick={() => buscarQuadro(-1)}
        >
          ◀|
        </button>
        <button
          type="button"
          className="rvv-btn"
          aria-label={t('rv_viewer_frame_next')}
          title={t('rv_viewer_frame_next')}
          onClick={() => buscarQuadro(1)}
        >
          |▶
        </button>
        <span className="rvv-video-tempo">
          {t('rv_viewer_time', { atual: formatarTempo(atual), total: formatarTempo(duracao) })}
        </span>
      </div>
    </div>
  );
}
