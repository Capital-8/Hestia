/**
 * Grade de capturas da galeria (W10c). Cada cartão é um botão que seleciona a captura (até duas,
 * para comparar); o detalhe com "Abrir"/"Excluir" fica no painel abaixo da grade (`UI §8.3`).
 *
 * `role="list"`/`listitem` e `aria-pressed` na seleção; nada só por cor. A miniatura usa `<img>`
 * com Blob URL (`Miniatura.tsx`).
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { extensaoDaCaptura, formatarData, formatarTamanho, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { Miniatura } from './Miniatura.tsx';

const ALTURA_LINHA_PADRAO = 228;
const VIEWPORT_PADRAO = 640;
const LARGURA_GRADE_PADRAO = 1200;
const OVERSCAN_LINHAS = 2;

export function colunasParaLargura(larguraPx: number): number {
  if (larguraPx >= 1200) return 4;
  if (larguraPx >= 900) return 3;
  if (larguraPx >= 600) return 2;
  return 1;
}

export interface JanelaGaleria {
  totalLinhas: number;
  linhaInicio: number;
  linhaFim: number;
  inicioItem: number;
  fimItem: number;
  topoPx: number;
  fimPx: number;
}

/** Janela virtual de linhas visíveis da galeria (com overscan), evitando montar 100+ cards no DOM. */
export function calcularJanelaGaleria(
  totalItens: number,
  colunas: number,
  alturaLinha: number,
  scrollTop: number,
  alturaViewport: number,
  overscan = OVERSCAN_LINHAS,
): JanelaGaleria {
  const cols = Math.max(1, colunas);
  const rowH = Math.max(1, alturaLinha);
  const totalLinhas = Math.ceil(totalItens / cols);
  if (totalLinhas === 0) {
    return { totalLinhas: 0, linhaInicio: 0, linhaFim: 0, inicioItem: 0, fimItem: 0, topoPx: 0, fimPx: 0 };
  }
  const primeiraVisivel = Math.floor(Math.max(0, scrollTop) / rowH);
  const visiveis = Math.max(1, Math.ceil(Math.max(rowH, alturaViewport) / rowH));
  const linhaInicio = Math.max(0, primeiraVisivel - overscan);
  const linhaFim = Math.min(totalLinhas, primeiraVisivel + visiveis + overscan);
  const inicioItem = linhaInicio * cols;
  const fimItem = Math.min(totalItens, linhaFim * cols);
  return {
    totalLinhas,
    linhaInicio,
    linhaFim,
    inicioItem,
    fimItem,
    topoPx: linhaInicio * rowH,
    fimPx: Math.max(0, (totalLinhas - linhaFim) * rowH),
  };
}

export interface GaleriaGradeProps {
  capturas: readonly Captura[];
  selecionadas: readonly string[];
  host: GaleriaHost;
  onSelecionar: (nome: string) => void;
  onAbrir: (nome: string) => void;
}

export function GaleriaGrade({ capturas, selecionadas, host, onSelecionar, onAbrir }: GaleriaGradeProps): ReactElement {
  const { t, lang } = useT();
  const raizRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(VIEWPORT_PADRAO);
  const [largura, setLargura] = useState(LARGURA_GRADE_PADRAO);

  useEffect(() => {
    const el = raizRef.current;
    if (!el || typeof window === 'undefined') return;
    const rolagem = el.closest('.rv-gal-rolagem');
    const atualizar = (): void => {
      if (rolagem) {
        setScrollTop(rolagem.scrollTop);
        if (rolagem.clientHeight > 0) setViewportH(rolagem.clientHeight);
        if (rolagem.clientWidth > 0) setLargura(rolagem.clientWidth);
      } else {
        setLargura(el.clientWidth > 0 ? el.clientWidth : window.innerWidth || LARGURA_GRADE_PADRAO);
        setViewportH(window.innerHeight || VIEWPORT_PADRAO);
      }
    };
    atualizar();
    const alvoScroll: EventTarget = rolagem ?? window;
    alvoScroll.addEventListener('scroll', atualizar, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(atualizar);
      observer.observe(rolagem ?? el);
    }
    return () => {
      alvoScroll.removeEventListener('scroll', atualizar);
      observer?.disconnect();
    };
  }, []);

  const colunas = colunasParaLargura(largura);
  const janela = useMemo(
    () => calcularJanelaGaleria(capturas.length, colunas, ALTURA_LINHA_PADRAO, scrollTop, viewportH, OVERSCAN_LINHAS),
    [capturas.length, colunas, scrollTop, viewportH],
  );
  const fatia = useMemo(() => capturas.slice(janela.inicioItem, janela.fimItem), [capturas, janela.inicioItem, janela.fimItem]);

  return (
    <div ref={raizRef} className="rv-gal-virtual" data-total={capturas.length}>
      {janela.topoPx > 0 ? <div className="rv-gal-spacer" aria-hidden="true" style={{ height: `${janela.topoPx}px` }} /> : null}
      <ul className="rv-gal-grade" role="list" aria-label={t('rv_gallery_aria_grid')}>
        {fatia.map((captura) => {
          const exr = extensaoDaCaptura(captura.nome) === 'exr';
          const selecionada = selecionadas.includes(captura.nome);
          const data = formatarData(captura.modificadoEpochMs, lang);
          const tamanho = formatarTamanho(captura.tamanhoBytes, lang);
          return (
            <li key={captura.nome} className="rv-gal-cartao" role="listitem">
              <div className="rv-gal-cartao-corpo">
                <button
                  type="button"
                  className="rv-gal-cartao-btn"
                  aria-pressed={selecionada}
                  aria-label={`${captura.nome} — ${data} — ${tamanho}`}
                  onClick={() => onSelecionar(captura.nome)}
                  onDoubleClick={() => {
                    if (!exr) onAbrir(captura.nome);
                  }}
                >
                  <Miniatura captura={captura} host={host} />
                  <span className="rv-gal-cartao-nome">{captura.nome}</span>
                  <span className="rv-gal-cartao-meta">
                    {data} · {tamanho}
                  </span>
                </button>
                <span className="rv-gal-cartao-formato" aria-hidden="true">
                  {(extensaoDaCaptura(captura.nome) ?? '?').toUpperCase()}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {janela.fimPx > 0 ? <div className="rv-gal-spacer" aria-hidden="true" style={{ height: `${janela.fimPx}px` }} /> : null}
    </div>
  );
}
